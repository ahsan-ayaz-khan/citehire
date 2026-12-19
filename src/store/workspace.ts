import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { config } from "../config/env.js";
import type { CandidateScore, Correction, CorrectionTarget, RankedRow, ReadableResume } from "../domain/types.js";
import { describeExtractionError, extractResume } from "../extraction/extract.js";
import type { ResumeExtraction } from "../extraction/schema.js";
import { readResumeFile } from "../ingest/readFile.js";
import { rankCandidates } from "../scoring/rank.js";
import { scoreResume } from "../scoring/score.js";
import { pool } from "../util/pool.js";

export type FileStatus = "unreadable" | "queued" | "extracting" | "scored" | "failed";

export interface FileEntry {
  fileId: string;
  fileName: string;
  uploadedAt: string;
  status: FileStatus;
  /** Why it could not be read or assessed. */
  reason?: string;
  pageCount?: number;
}

export interface DuplicateUpload {
  fileName: string;
  duplicateOf: string;
  at: string;
}

export interface PossibleDuplicate {
  fileIds: string[];
  fileNames: string[];
  matchedOn: string;
}

interface Persisted {
  entries: FileEntry[];
  duplicateUploads: DuplicateUpload[];
  corrections: Correction[];
}

/**
 * The current review batch. Single-user and file-backed: enough for a review
 * session, with everything recomputable from the cached extractions.
 */
export class Workspace {
  private entries = new Map<string, FileEntry>();
  private docs = new Map<string, ReadableResume>();
  private extractions = new Map<string, ResumeExtraction>();
  duplicateUploads: DuplicateUpload[] = [];
  corrections: Correction[] = [];
  private queue: string[] = [];
  private running = false;

  private get file() {
    return path.join(config.dataDir, "workspace.json");
  }
  private docFile(id: string) {
    return path.join(config.dataDir, "docs", `${id}.json`);
  }

  async load(): Promise<void> {
    try {
      const p = JSON.parse(await readFile(this.file, "utf8")) as Persisted;
      this.duplicateUploads = p.duplicateUploads ?? [];
      this.corrections = p.corrections ?? [];
      for (const e of p.entries ?? []) {
        this.entries.set(e.fileId, e);
        if (e.status === "unreadable") continue;
        try {
          this.docs.set(e.fileId, JSON.parse(await readFile(this.docFile(e.fileId), "utf8")));
        } catch {
          this.entries.set(e.fileId, { ...e, status: "failed", reason: "Stored text missing; please re-upload." });
          continue;
        }
        // Re-queue anything that was mid-flight; cached extractions make this free.
        if (e.status !== "failed") {
          e.status = "queued";
          this.queue.push(e.fileId);
        }
      }
      this.pump();
    } catch {
      /* fresh workspace */
    }
  }

  private async save(): Promise<void> {
    await mkdir(config.dataDir, { recursive: true });
    const p: Persisted = { entries: [...this.entries.values()], duplicateUploads: this.duplicateUploads, corrections: this.corrections };
    await writeFile(`${this.file}.tmp`, JSON.stringify(p, null, 1));
    await rename(`${this.file}.tmp`, this.file);
  }

  /** Read uploaded files; readable ones are queued for extraction. */
  async addFiles(files: { name: string; bytes: Uint8Array }[]): Promise<{ added: FileEntry[]; duplicates: DuplicateUpload[] }> {
    const added: FileEntry[] = [];
    const duplicates: DuplicateUpload[] = [];
    await mkdir(path.join(config.dataDir, "docs"), { recursive: true });

    for (const f of files) {
      const r = await readResumeFile(f.name, f.bytes);
      const existing = this.entries.get(r.fileId);
      if (existing) {
        const d = { fileName: f.name, duplicateOf: existing.fileName, at: new Date().toISOString() };
        duplicates.push(d);
        this.duplicateUploads.push(d);
        continue;
      }
      const entry: FileEntry = { fileId: r.fileId, fileName: f.name, uploadedAt: new Date().toISOString(), status: r.kind === "unreadable" ? "unreadable" : "queued" };
      if (r.kind === "unreadable") {
        entry.reason = r.reason;
      } else {
        entry.pageCount = r.pageCount;
        this.docs.set(r.fileId, r);
        await writeFile(this.docFile(r.fileId), JSON.stringify(r));
        this.queue.push(r.fileId);
      }
      this.entries.set(r.fileId, entry);
      added.push(entry);
    }
    await this.save();
    this.pump();
    return { added, duplicates };
  }

  /** Run queued extractions with bounded concurrency. */
  private pump(): void {
    if (this.running || !this.queue.length) return;
    this.running = true;
    const ids = this.queue.splice(0);
    void pool(ids, config.concurrency, async (id) => {
      const entry = this.entries.get(id);
      const doc = this.docs.get(id);
      if (!entry || !doc) return;
      entry.status = "extracting";
      try {
        this.extractions.set(id, await extractResume(doc));
        entry.status = "scored";
        delete entry.reason;
      } catch (err) {
        entry.status = "failed";
        entry.reason = describeExtractionError(err);
      }
    }).finally(async () => {
      this.running = false;
      await this.save();
      this.pump();
    });
  }

  retryFailed(): number {
    const failed = [...this.entries.values()].filter((e) => e.status === "failed" && this.docs.has(e.fileId));
    for (const e of failed) {
      e.status = "queued";
      this.queue.push(e.fileId);
    }
    this.pump();
    return failed.length;
  }

  entriesList(): FileEntry[] {
    return [...this.entries.values()];
  }
  doc(id: string): ReadableResume | undefined {
    return this.docs.get(id);
  }
  readableDocs(): ReadableResume[] {
    return [...this.docs.values()].filter((d) => this.entries.get(d.fileId)?.status !== "unreadable");
  }

  score(id: string): CandidateScore | undefined {
    const doc = this.docs.get(id);
    const ex = this.extractions.get(id);
    return doc && ex ? scoreResume(doc, ex, this.corrections) : undefined;
  }

  ranking(): RankedRow[] {
    const scores = [...this.extractions.keys()].map((id) => this.score(id)).filter((s): s is CandidateScore => !!s);
    return rankCandidates(scores);
  }

  /** Same person in two files: shared email or phone, or the same name as written. */
  possibleDuplicates(): PossibleDuplicate[] {
    const groups = new Map<string, Set<string>>();
    const add = (k: string, id: string) => {
      if (!groups.has(k)) groups.set(k, new Set());
      groups.get(k)!.add(id);
    };
    for (const d of this.readableDocs()) {
      d.contact.emails.forEach((e) => add(`email ${e}`, d.fileId));
      d.contact.phones.filter((p) => p.length === 10).forEach((p) => add(`phone ${p}`, d.fileId));
      const ex = this.extractions.get(d.fileId);
      const name = ex?.candidate_name.text.toLowerCase().replace(/[^a-z]/g, "");
      if (name && name.length > 4) add(`name ${ex!.candidate_name.text.trim()}`, d.fileId);
    }
    const out: PossibleDuplicate[] = [];
    const seen = new Set<string>();
    for (const [k, ids] of groups) {
      if (ids.size < 2) continue;
      const list = [...ids].sort();
      const sig = list.join("|");
      if (seen.has(sig)) continue;
      seen.add(sig);
      out.push({ fileIds: list, fileNames: list.map((id) => this.entries.get(id)?.fileName ?? id), matchedOn: k.replace(/^(\w+) /, "$1: ") });
    }
    return out;
  }

  async addCorrection(input: { fileId: string; target: CorrectionTarget; to: string; reason: string; reviewer: string }): Promise<Correction> {
    const current = this.score(input.fileId);
    if (!current) throw new Error("Candidate not found or not scored yet.");
    const from =
      input.target === "accountingDegree" || input.target === "advancedExcel"
        ? current.gates[input.target].status
        : input.target === "vendorAp"
          ? current.vendorAp.rating
          : current.criteria[input.target].rating;
    const c: Correction = { id: randomUUID(), ...input, from, at: new Date().toISOString() };
    this.corrections.push(c);
    await this.save();
    return c;
  }

  async undoCorrection(id: string): Promise<void> {
    this.corrections = this.corrections.filter((c) => c.id !== id);
    await this.save();
  }

  async reset(): Promise<void> {
    this.entries.clear();
    this.docs.clear();
    this.extractions.clear();
    this.duplicateUploads = [];
    this.corrections = [];
    this.queue = [];
    await rm(path.join(config.dataDir, "docs"), { recursive: true, force: true });
    await this.save();
  }

  progress() {
    const counts: Record<FileStatus, number> = { unreadable: 0, queued: 0, extracting: 0, scored: 0, failed: 0 };
    for (const e of this.entries.values()) counts[e.status]++;
    return { total: this.entries.size, ...counts, busy: counts.queued + counts.extracting > 0 };
  }
}
