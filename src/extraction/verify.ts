import type { Citation, Line, ReadableResume } from "../domain/types.js";
import type { Cite } from "./schema.js";

/**
 * Citation verification: the guard that keeps fabricated facts out.
 *
 * The AI says "this quote comes from lines L14-L15". We don't take its word for
 * it. We look for the quote in the resume text, first around the cited lines,
 * then anywhere in the document (and repair the line ids if it was misplaced).
 * If the text is not in the resume, the claim is rejected.
 */

/** Make PDF-extracted text and model output comparable without changing meaning. */
export function normalizeText(s: string): string {
  return s
    .normalize("NFKC") // ligatures (ﬁ → fi), full-width forms
    .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u2022\u25AA\u25CF\u25E6\u25A0\u25A1\u2023\u2043\u00B7\u2219\uF0B7\uF0A7\uF076\u27A2\u2713\u2714]/g, " ")
    .replace(/[\u00A0\u2000-\u200B\u202F\u205F\u3000]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

interface IndexedDoc {
  joined: string;
  lower: string;
  spans: { line: Line; start: number; end: number }[];
  byId: Map<string, number>;
}

const indexCache = new WeakMap<ReadableResume, IndexedDoc>();

function indexDoc(doc: ReadableResume): IndexedDoc {
  const cached = indexCache.get(doc);
  if (cached) return cached;
  let joined = "";
  const spans: IndexedDoc["spans"] = [];
  const byId = new Map<string, number>();
  doc.lines.forEach((line, i) => {
    const t = normalizeText(line.text);
    if (joined.length) joined += " ";
    const start = joined.length;
    joined += t;
    spans.push({ line, start, end: joined.length });
    byId.set(line.id, i);
  });
  const idx = { joined, lower: joined.toLowerCase(), spans, byId };
  indexCache.set(doc, idx);
  return idx;
}

export type VerifyOutcome =
  | { ok: true; citation: Citation; relocated: boolean }
  | { ok: false; problem: string };

function citationFor(doc: ReadableResume, idx: IndexedDoc, at: number, len: number): Citation {
  const hit = idx.spans.filter((s) => s.end > at && s.start < at + len);
  const first = hit[0]!.line;
  return {
    fileName: doc.fileName,
    section: first.section,
    lineIds: hit.map((s) => s.line.id),
    page: first.page,
    excerpt: idx.joined.slice(at, at + len),
  };
}

/** Find every occurrence of needle in hay, starting at or after from. */
function findAll(hay: string, needle: string): number[] {
  const out: number[] = [];
  let i = hay.indexOf(needle);
  while (i !== -1) {
    out.push(i);
    i = hay.indexOf(needle, i + 1);
  }
  return out;
}

export function verifyCite(doc: ReadableResume, cite: Cite): VerifyOutcome {
  const idx = indexDoc(doc);
  const quote = normalizeText(cite.quote).replace(/^[-–•*\s]+/, "");
  if (quote.length < 3) return { ok: false, problem: "empty or too-short quote" };

  // Window = cited lines, plus one line either side for wrapped sentences.
  const cited = cite.line_ids.map((id) => idx.byId.get(id.trim().toUpperCase())).filter((n): n is number => n !== undefined);
  const lo = cited.length ? Math.max(0, Math.min(...cited) - 1) : -1;
  const hi = cited.length ? Math.min(idx.spans.length - 1, Math.max(...cited) + 1) : -1;
  const winStart = lo >= 0 ? idx.spans[lo]!.start : 0;
  const winEnd = hi >= 0 ? idx.spans[hi]!.end : 0;

  for (const [hay, q] of [
    [idx.joined, quote],
    [idx.lower, quote.toLowerCase()],
  ] as const) {
    const hits = findAll(hay, q);
    if (!hits.length) continue;
    const inWindow = hits.find((h) => h >= winStart && h + q.length <= winEnd);
    if (inWindow !== undefined) return { ok: true, citation: citationFor(doc, idx, inWindow, q.length), relocated: false };
    // Quote is real but the line ids were wrong: repair them (first occurrence).
    return { ok: true, citation: citationFor(doc, idx, hits[0]!, q.length), relocated: true };
  }
  return { ok: false, problem: "quote does not appear in the resume text" };
}

/** True when text appears verbatim (after whitespace/punctuation normalization) in the resume. */
export function appearsInResume(doc: ReadableResume, text: string): boolean {
  const t = normalizeText(text);
  if (!t) return false;
  return indexDoc(doc).joined.includes(t);
}

/** Full text of the lines a citation points to (not just the excerpt). */
export function citedLineText(doc: ReadableResume, c: Citation): string {
  const ids = new Set(c.lineIds);
  return doc.lines.filter((l) => ids.has(l.id)).map((l) => normalizeText(l.text)).join(" ");
}

/** Search the resume for a regex; returns a citation per matching line. */
export function findLines(doc: ReadableResume, re: RegExp): Citation[] {
  return doc.lines
    .filter((l) => re.test(normalizeText(l.text)))
    .map((l) => ({ fileName: doc.fileName, section: l.section, lineIds: [l.id], page: l.page, excerpt: normalizeText(l.text) }));
}
