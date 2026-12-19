import type { ReadableResume } from "../src/domain/types.js";
import type { Job, ResumeExtraction } from "../src/extraction/schema.js";
import { toLines } from "../src/ingest/sections.js";

/** Build a resume from plain text lines (one page). */
export function doc(text: string, fileName = "Test Candidate.pdf"): ReadableResume {
  const { lines, sections } = toLines([text.trim()]);
  return { kind: "readable", fileId: fileName, fileName, pageCount: 1, lines, sections, contact: { emails: [], phones: [] } };
}

/** Line id of the first line containing the given text. */
export function lineOf(d: ReadableResume, needle: string): string {
  const l = d.lines.find((x) => x.text.includes(needle));
  if (!l) throw new Error(`no line contains "${needle}"`);
  return l.id;
}

export const cite = (d: ReadableResume, quote: string) => ({ line_ids: [lineOf(d, quote)], quote });

export function job(d: ReadableResume, p: Partial<Job> & { employer: string; title: string; start: string; end: string }): Job {
  return {
    employer: p.employer,
    title: p.title,
    start_date_text: p.start,
    end_date_text: p.end,
    dates_apply_to: p.dates_apply_to ?? "this_role",
    header: cite(d, p.title),
    customer_invoicing: p.customer_invoicing ?? [],
    ar_follow_through: p.ar_follow_through ?? [],
    payroll: p.payroll ?? [],
    vendor_ap: p.vendor_ap ?? [],
  };
}

export function extraction(d: ReadableResume, p: Partial<ResumeExtraction> & { name: string }): ResumeExtraction {
  return {
    candidate_name: { text: p.name, cite: cite(d, p.name) },
    jobs: p.jobs ?? [],
    education: p.education ?? [],
    excel_evidence: p.excel_evidence ?? [],
    unattributed_claims: p.unattributed_claims ?? [],
    instruction_like_text: p.instruction_like_text ?? [],
  };
}
