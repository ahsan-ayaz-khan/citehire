import { CRITERIA, CRITERION_ORDER, pointsFor, type CriterionKey } from "../config/rules.js";
import type {
  CandidateScore,
  Citation,
  Correction,
  CriterionResult,
  EvidenceItem,
  GateStatus,
  JobAssessment,
  Rating,
  ReadableResume,
  VerificationIssue,
} from "../domain/types.js";
import type { Cite, ResumeExtraction } from "../extraction/schema.js";
import { appearsInResume, citedLineText, verifyCite } from "../extraction/verify.js";
import { detectInstructionLikeLines } from "../safety/injection.js";
import { classifyAr, classifyInvoicing, classifyPayroll, classifyVendorAp, stronger, type Classified } from "./criteria.js";
import { computeTenure } from "./dates.js";
import { accountingDegreeGate, advancedExcelGate, type VerifiedEducation, type VerifiedExcel } from "./gates.js";
import { lastNameOf, unspaceName } from "./rank.js";

type Target = CriterionKey | "vendorAp";

/**
 * Deterministic scoring of one resume.
 *
 * Takes the resume text and the AI's extraction (facts + quotes, no ratings)
 * and applies the Scoring Rules. Same inputs always give the same output.
 */
export function scoreResume(doc: ReadableResume, ex: ResumeExtraction, corrections: Correction[] = []): CandidateScore {
  const issues: VerificationIssue[] = [];
  const reviewNotes: string[] = [];

  // --- Safety: lines that try to instruct the reviewer are never used as evidence.
  const patternFlags = detectInstructionLikeLines(doc.lines).map((f) => ({ ...f, source: "pattern" as const }));
  const modelFlags = ex.instruction_like_text
    .map((t) => verifyCite(doc, t.cite))
    .filter((v) => v.ok)
    .map((v) => ({ lineIds: v.citation.lineIds, excerpt: v.citation.excerpt, source: "model" as const }));
  const safetyFlags = dedupeFlags([...patternFlags, ...modelFlags]);
  const blocked = new Set(safetyFlags.flatMap((f) => f.lineIds));
  if (safetyFlags.length) {
    reviewNotes.push(`Resume contains ${safetyFlags.length} passage(s) that look like instructions to an AI or reviewer. They were ignored and excluded from evidence.`);
  }

  /** Verify a quote; returns null (and records why) if it can't be used. */
  const resolve = (cite: Cite, what: string): Citation | null => {
    const v = verifyCite(doc, cite);
    if (!v.ok) {
      issues.push({ what, quote: cite.quote, problem: v.problem });
      return null;
    }
    if (v.citation.lineIds.some((id) => blocked.has(id))) {
      issues.push({ what, quote: cite.quote, problem: "text sits inside an instruction-like passage; ignored" });
      return null;
    }
    return v.citation;
  };

  // --- Jobs: verify, compute tenure, classify duties.
  const jobs: JobAssessment[] = ex.jobs.map((job, index) => {
    const label = `${job.title || "Untitled role"} at ${job.employer || "unknown employer"}`;
    const citation = resolve(job.header, `Job header (${label})`);

    for (const [field, value] of [["employer", job.employer], ["title", job.title]] as const) {
      if (value.trim() && !appearsInResume(doc, value)) {
        issues.push({ what: `Job ${field} (${label})`, quote: value, problem: "not found verbatim in the resume" });
      }
    }

    let tenure = computeTenure(job.start_date_text, job.end_date_text);
    const datesVerbatim = [job.start_date_text, job.end_date_text].filter((d) => d.trim()).every((d) => appearsInResume(doc, d));
    if (!datesVerbatim) {
      issues.push({ what: `Job dates (${label})`, quote: `${job.start_date_text} – ${job.end_date_text}`, problem: "dates not found verbatim in the resume" });
      tenure = { ...tenure, months: null, status: "unknown", note: "Dates could not be confirmed in the resume text, so tenure is unknown." };
    }
    if (job.dates_apply_to === "whole_employer_tenure" && tenure.status !== "unknown") {
      tenure = { ...tenure, note: `${tenure.note} Dates cover the whole time at the employer, not this specific title.` };
      if (tenure.status === "qualifies") {
        tenure = { ...tenure, status: "uncertain", note: `${tenure.note} Time in this specific title is not stated.` };
      }
    }

    const evidence: EvidenceItem[] = [];
    const add = (criterion: Target, cite: Cite, tag: string, classify: (lineText: string) => Classified) => {
      const c = resolve(cite, `${CRITERIA[criterion as CriterionKey]?.label ?? "Vendor AP"} evidence (${label})`);
      if (!c) return;
      const r = classify(citedLineText(doc, c));
      evidence.push({ criterion, rating: r.rating, tag, reason: r.reason, missingFact: r.missingFact, citation: c });
    };
    for (const it of job.customer_invoicing) {
      add("materialsInvoicing", it.cite, `${it.invoice_subject}, ${it.performer}`, (t) => classifyInvoicing(it.invoice_subject, it.performer, t));
    }
    for (const it of job.ar_follow_through) add("arFollowThrough", it.cite, it.activity, () => classifyAr(it.activity));
    for (const it of job.payroll) add("payroll", it.cite, it.involvement, () => classifyPayroll(it.involvement));
    for (const it of job.vendor_ap) add("vendorAp", it.cite, it.involvement, () => classifyVendorAp(it.involvement));

    const eligible = tenure.status === "qualifies" || tenure.status === "uncertain";
    if (tenure.status === "uncertain" && evidence.some((e) => e.rating !== "No")) {
      reviewNotes.push(`Tenure for "${label}" is uncertain (${tenure.note}) Ratings from this job are capped at Maybe.`);
    }
    return { index, employer: job.employer, title: job.title, tenure, citation, evidence, eligible };
  });

  // --- Claims outside any job can't be tied to a 12-month tenure.
  const unattributed: EvidenceItem[] = [];
  for (const u of ex.unattributed_claims) {
    const key: Target =
      u.topic === "customer_invoicing" ? "materialsInvoicing" : u.topic === "ar_follow_through" ? "arFollowThrough" : u.topic === "payroll" ? "payroll" : "vendorAp";
    const c = resolve(u.cite, "Summary/skills claim");
    if (c) unattributed.push({ criterion: key, rating: "No", tag: "not attached to a job", reason: "Appears outside any dated job.", citation: c });
  }

  const criterion = (key: Target): CriterionResult => combine(key, jobs, unattributed);
  const criteria = Object.fromEntries(CRITERION_ORDER.map((k) => [k, criterion(k)])) as Record<CriterionKey, CriterionResult>;
  const vendorAp = { ...criterion("vendorAp"), cents: 0 };

  // --- Gates.
  const education: VerifiedEducation[] = ex.education.flatMap((e) => {
    const c = resolve(e.cite, `Education (${e.degree_text})`);
    return c ? [{ citation: c, degreeText: e.degree_text, level: e.level, fields: e.fields_of_study, accountingClaimed: e.accounting_major_or_concentration, status: e.status }] : [];
  });
  const excel: VerifiedExcel[] = ex.excel_evidence.flatMap((e) => {
    const c = resolve(e.cite, "Excel evidence");
    return c ? [{ citation: c, signals: e.signals }] : [];
  });
  const gates = {
    accountingDegree: accountingDegreeGate(doc, education),
    advancedExcel: advancedExcelGate(doc, excel, blocked),
  };

  // --- Name, exactly as written (falls back to the file name).
  const nameCite = resolve(ex.candidate_name.cite, "Candidate name");
  const nameOk = ex.candidate_name.text.trim() && appearsInResume(doc, ex.candidate_name.text) && nameCite;
  const displayName = nameOk ? unspaceName(ex.candidate_name.text, doc.fileName) : doc.fileName.replace(/\.[^.]+$/, "");

  const score: CandidateScore = {
    fileId: doc.fileId,
    fileName: doc.fileName,
    displayName,
    lastName: lastNameOf(displayName),
    criteria,
    vendorAp,
    arCents: 0,
    totalCents: 0,
    gates,
    bothGatesMet: false,
    jobs,
    verificationIssues: issues,
    safetyFlags,
    reviewNotes,
  };
  return applyCorrections(score, corrections);
}

/** Strongest eligible rating from any single job (Scoring Rules §5). Jobs never stack. */
function combine(key: Target, jobs: JobAssessment[], unattributed: EvidenceItem[]): CriterionResult {
  const label = key === "vendorAp" ? "Vendor AP" : CRITERIA[key].label;
  const excluded: CriterionResult["excluded"] = [];
  let best: { rating: Rating; job: JobAssessment; item: EvidenceItem; capped: boolean } | null = null;
  const all: EvidenceItem[] = [];

  for (const job of jobs) {
    for (const item of job.evidence.filter((e) => e.criterion === key)) {
      all.push(item);
      if (!job.eligible) {
        const why = job.tenure.status === "excluded by tenure" ? "excluded by tenure" : "tenure unknown";
        if (item.rating !== "No") excluded.push({ reason: `${why}: ${job.title} at ${job.employer} (${job.tenure.note})`, item });
        continue;
      }
      let rating = item.rating;
      const capped = job.tenure.status === "uncertain" && rating === "Yes";
      if (capped) rating = "Maybe";
      const better =
        !best ||
        stronger(rating, best.rating) ||
        (rating === best.rating && (job.tenure.months ?? job.tenure.minMonths ?? 0) > (best.job.tenure.months ?? best.job.tenure.minMonths ?? 0));
      if (better) best = { rating, job, item, capped };
    }
  }
  for (const u of unattributed.filter((e) => e.criterion === key)) {
    excluded.push({ reason: "not attached to a dated job (summary or skills section), so tenure cannot be confirmed", item: u });
  }

  if (!best || best.rating === "No") {
    const noReason = best?.item.reason;
    const parts = [noReason ? `No qualifying ${label.toLowerCase()} in any qualifying job (${noReason})` : `No ${label.toLowerCase()} found in any qualifying job.`];
    if (excluded.length) parts.push(`${excluded.length} other mention(s) did not count (see excluded evidence).`);
    return { rating: "No", cents: 0, bestJobIndex: best?.job.index ?? null, explanation: parts.join(" "), evidence: all, excluded };
  }

  const { job, item, capped } = best;
  const where = `${job.title} at ${job.employer} (${job.tenure.months ?? `${job.tenure.minMonths}–${job.tenure.maxMonths}`} months)`;
  const missingFact = capped ? `tenure in this job is not confirmed to be at least 12 months: ${job.tenure.note}` : item.missingFact;
  const explanation = best.rating === "Yes" ? `${item.reason} Strongest evidence: ${where}.` : `${item.reason} Strongest evidence: ${where}. Missing fact: ${missingFact}.`;
  return {
    rating: best.rating,
    cents: key === "vendorAp" ? 0 : pointsFor(key, best.rating),
    bestJobIndex: job.index,
    explanation,
    missingFact: best.rating === "Maybe" ? missingFact : undefined,
    evidence: all,
    excluded,
  };
}

/** Reviewer overrides. Recalculates points and totals; keeps the record on the result. */
export function applyCorrections(score: CandidateScore, corrections: Correction[]): CandidateScore {
  const s: CandidateScore = structuredClone(score);
  for (const c of corrections.filter((x) => x.fileId === s.fileId)) {
    if (c.target === "accountingDegree" || c.target === "advancedExcel") {
      s.gates[c.target] = { ...s.gates[c.target], status: c.to as GateStatus, corrected: c };
    } else if (c.target === "vendorAp") {
      s.vendorAp = { ...s.vendorAp, rating: c.to as Rating, corrected: c };
    } else {
      s.criteria[c.target] = { ...s.criteria[c.target], rating: c.to as Rating, cents: pointsFor(c.target, c.to as Rating), corrected: c };
    }
  }
  s.arCents = s.criteria.materialsInvoicing.cents + s.criteria.arFollowThrough.cents;
  s.totalCents = s.arCents + s.criteria.payroll.cents;
  s.bothGatesMet = s.gates.accountingDegree.status === "Met" && s.gates.advancedExcel.status === "Met";
  for (const g of ["accountingDegree", "advancedExcel"] as const) {
    if (s.gates[g].status === "Unverified") {
      s.reviewNotes.push(`${g === "accountingDegree" ? "Accounting degree" : "Advanced Excel"} gate is unverified: needs human review (never an automatic rejection).`);
    }
  }
  if (s.verificationIssues.length) s.reviewNotes.push(`${s.verificationIssues.length} AI-extracted item(s) failed citation checks and were not used.`);
  return s;
}

function dedupeFlags<T extends { lineIds: string[] }>(flags: T[]): T[] {
  const seen = new Set<string>();
  return flags.filter((f) => {
    if (f.lineIds.some((id) => seen.has(id))) return false;
    f.lineIds.forEach((id) => seen.add(id));
    return true;
  });
}
