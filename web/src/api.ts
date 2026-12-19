import type { CandidateScore, Correction, CorrectionTarget, Line, RankedRow } from "../../src/domain/types";
import type { BatchResult, SingleResult } from "../../src/qa/qa";

export type { BatchResult, SingleResult };

export interface State {
  progress: { total: number; unreadable: number; queued: number; extracting: number; scored: number; failed: number; busy: boolean };
  ranking: RankedRow[];
  unreadable: { fileName: string; reason: string }[];
  failed: { fileName: string; reason: string }[];
  pending: { fileName: string; status: string }[];
  duplicateUploads: { fileName: string; duplicateOf: string; at: string }[];
  possibleDuplicates: { fileIds: string[]; fileNames: string[]; matchedOn: string }[];
  corrections: Correction[];
}

export interface CandidateDetail {
  score?: CandidateScore;
  lines: Line[];
  sections: string[];
  fileName: string;
}

export type AskResponse = SingleResult | { kind: "refused"; question: string; reason: string } | { kind: "job"; jobId: string; total: number };

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `Request failed (${res.status})`);
  return body as T;
}

export const api = {
  state: () => fetch("/api/state").then((r) => json<State>(r)),
  candidate: (id: string) => fetch(`/api/candidates/${id}`).then((r) => json<CandidateDetail>(r)),
  rules: () => fetch("/api/rules").then((r) => json<{ section: string; rule: string }[]>(r)),
  upload: (files: File[]) => {
    const fd = new FormData();
    files.forEach((f) => fd.append("files", f, f.name));
    return fetch("/api/upload", { method: "POST", body: fd }).then((r) => json<{ added: unknown[]; duplicates: unknown[] }>(r));
  },
  ask: (question: string, fileId?: string) =>
    fetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question, fileId }) }).then((r) => json<AskResponse>(r)),
  job: (id: string) => fetch(`/api/jobs/${id}`).then((r) => json<{ status: string; done: number; total: number; result?: BatchResult; error?: string }>(r)),
  correct: (body: { fileId: string; target: CorrectionTarget; to: string; reason: string; reviewer: string }) =>
    fetch("/api/corrections", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => json<Correction>(r)),
  undoCorrection: (id: string) => fetch(`/api/corrections/${id}`, { method: "DELETE" }).then((r) => json(r)),
  retryFailed: () => fetch("/api/retry-failed", { method: "POST" }).then((r) => json(r)),
  reset: () => fetch("/api/batch", { method: "DELETE" }).then((r) => json(r)),
};

export const pts = (cents: number) => (cents / 100).toFixed(2);
