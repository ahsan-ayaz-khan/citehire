import type { Citation, GateResult, ReadableResume } from "../domain/types.js";
import { citedLineText, findLines, normalizeText } from "../extraction/verify.js";

/**
 * The two gates. They never change points; they decide the ranking group.
 * An Unverified gate means "a human should look", never "rejected".
 */

export interface VerifiedEducation {
  citation: Citation;
  degreeText: string;
  level: "associate" | "bachelor" | "master" | "doctorate" | "certificate_or_diploma" | "unclear";
  fields: string[];
  accountingClaimed: boolean;
  status: "completed" | "in_progress" | "unclear";
}

const ACCOUNTING = /\baccount(ing|ancy)\b/i;
const ACCOUNTING_MINOR_ONLY = /\bminor\s*(in|:)?\s*(accounting|accountancy)\b/i;

/** Accounting major/concentration, checked in the resume text, not just the AI's boolean. */
function hasAccountingMajor(e: VerifiedEducation, lineText: string): boolean {
  if (!e.accountingClaimed) return false;
  const text = `${e.degreeText} ${e.fields.join(" ")} ${lineText}`;
  if (!ACCOUNTING.test(text)) return false;
  // "Minor in Accounting" alone is not a major or concentration.
  const withoutMinor = text.replace(new RegExp(ACCOUNTING_MINOR_ONLY.source, "gi"), "");
  return ACCOUNTING.test(withoutMinor);
}

/** Field names that are just the degree's own name, not a major ("Business Administration", "Commerce"). */
const GENERIC_FIELD = /^(?:(?:master|bachelor)'?s?\s+(?:of\s+)?)?(?:business\s+administration|business|administration|commerce|general\s+studies|general\s+business)(?:\s+online)?$/i;

/**
 * Specific fields of study, for the mismatch test. Minors and certificates are not majors, and a
 * generic degree name ("Bachelor of Business Administration", "B.Com") leaves the major unknown.
 */
export function specificFields(e: Pick<VerifiedEducation, "fields">): string[] {
  return e.fields
    .map((f) => f.trim().replace(/^(?:major|concentration)\s*(?:in|:)?\s*/i, ""))
    .filter((f) => f && !/\bminor\b/i.test(f) && !/\bcertificate\b/i.test(f) && !GENERIC_FIELD.test(f));
}

export function accountingDegreeGate(doc: ReadableResume, education: VerifiedEducation[]): GateResult {
  if (!education.length) {
    return { status: "Unverified", explanation: "No degree information found in the resume.", citations: [] };
  }
  const rows = education.map((e) => ({ e, acct: hasAccountingMajor(e, citedLineText(doc, e.citation)) }));
  const cites = (xs: typeof rows) => xs.map((r) => r.e.citation);

  const met = rows.filter((r) => r.e.level === "bachelor" && r.acct && r.e.status !== "in_progress");
  if (met.length) {
    return { status: "Met", explanation: `Bachelor's degree with an Accounting major or concentration: "${met[0]!.e.degreeText}".`, citations: cites(met) };
  }

  const inProgress = rows.filter((r) => r.e.level === "bachelor" && r.acct && r.e.status === "in_progress");
  if (inProgress.length) {
    return { status: "Unverified", explanation: `Accounting bachelor's degree appears to be in progress: "${inProgress[0]!.e.degreeText}".`, citations: cites(inProgress) };
  }

  const otherAccounting = rows.filter((r) => r.acct);
  if (otherAccounting.length) {
    const d = otherAccounting[0]!.e;
    const why = d.level === "unclear" ? "degree level is not stated" : `it is a ${d.level.replace(/_/g, " ")} degree, not a bachelor's`;
    return { status: "Unverified", explanation: `Accounting degree found but ${why}: "${d.degreeText}". Needs human review.`, citations: cites(otherAccounting) };
  }

  const completedHigher = rows.filter((r) => ["bachelor", "master", "doctorate"].includes(r.e.level) && r.e.status !== "in_progress");
  const higher = completedHigher.filter((r) => specificFields(r.e).length > 0);
  if (higher.length) {
    const names = higher.map((r) => `"${r.e.degreeText}" (${specificFields(r.e).join(", ")})`).join(", ");
    return { status: "Documented mismatch", explanation: `Documented degree(s) in another field with no Accounting major or concentration: ${names}.`, citations: cites(higher) };
  }
  if (completedHigher.length) {
    const names = completedHigher.map((r) => `"${r.e.degreeText}"`).join(", ");
    return { status: "Unverified", explanation: `Degree documented but no major is stated, so an Accounting major can't be confirmed or ruled out: ${names}. Needs human review.`, citations: cites(completedHigher) };
  }

  return { status: "Unverified", explanation: "No bachelor's degree is clearly documented.", citations: cites(rows) };
}

export interface VerifiedExcel {
  citation: Citation;
  signals: string[];
}

export const EXCEL_PATTERNS = {
  pivot: /\bpivot\s*-?\s*tables?\b|\bpivottables?\b|\bpivots?\b/i,
  lookup: /\b[vxh]\s*-?\s*lookups?\b|\bindex\s*[-/&+]?\s*(and\s+)?match\b/i,
  powerQuery: /\bpower\s*-?\s*query\b/i,
};

const EXCEL_CONTEXT = /\b(excel|spreadsheets?|workbooks?|vba|macros?)\b/i;

/**
 * "Described Excel work", checked by code (not the AI): the candidate built a report, tracker,
 * model or tool for an accounting purpose, or ran a named analysis in Excel. Just using,
 * entering, maintaining or organizing data in Excel does not count.
 */
const BUILD_ARTIFACT =
  /\b(?:buil[dt]s?|built|creat(?:e|es|ed|ing)|develop(?:s|ed|ing)?|design(?:s|ed|ing)?|automat(?:e|es|ed|ing)|construct(?:s|ed|ing)?)\b(?:\W+[\w'&-]+){0,5}?\W+(?:reports?|trackers?|tracking (?:tools?|sheets?|systems?)|models?|dashboards?|templates?|workbooks?|spreadsheets?|schedules?|tools?|summar(?:y|ies))\b/i;
const ACCOUNTING_PURPOSE =
  /\b(?:aging|variances?|costs?|costing|expenses?|expenditures?|budgets?|forecasts?|forecasting|reconcil\w*|margins?|profitab\w*|inventory|receivables?|payables?|past[- ]due|billing|accruals?|cash flow|financial)\b/i;
const NAMED_ANALYSIS = /\b(?:variance|aging|cost|margin|profitability|trend)\s+analys[ie]s\b/i;
/** "PivotTables and lookups": a named technique pair even when the lookup function isn't named. */
const GENERIC_LOOKUP = /\blookups?\b/i;

export function describedExcelWork(doc: ReadableResume): Citation[] {
  const out: Citation[] = [];
  const L = doc.lines;
  for (let i = 0; i < L.length; i++) {
    const first = normalizeText(L[i]!.text);
    const next = i + 1 < L.length ? normalizeText(L[i + 1]!.text) : "";
    const pair = `${first} ${next}`.trim();
    // The action must start on this line; the purpose may wrap onto the next one.
    const built = BUILD_ARTIFACT.test(first) || BUILD_ARTIFACT.test(pair);
    const analysis = NAMED_ANALYSIS.test(first) || NAMED_ANALYSIS.test(pair);
    if (!EXCEL_CONTEXT.test(pair)) continue;
    if ((built && ACCOUNTING_PURPOSE.test(pair)) || analysis) {
      const useNext = !EXCEL_CONTEXT.test(first) || !(BUILD_ARTIFACT.test(first) || NAMED_ANALYSIS.test(first)) || !ACCOUNTING_PURPOSE.test(first);
      const ids = useNext && next ? [L[i]!.id, L[i + 1]!.id] : [L[i]!.id];
      out.push({ fileName: doc.fileName, section: L[i]!.section, lineIds: ids, page: L[i]!.page, excerpt: useNext && next ? pair : first });
    }
  }
  return out;
}

/**
 * Advanced Excel: deterministic pattern search over the whole resume for the
 * named techniques, plus AI-tagged "substantiated workflow" evidence that is
 * verified and must itself mention Excel.
 */
export function advancedExcelGate(doc: ReadableResume, aiEvidence: VerifiedExcel[], excludedLineIds: Set<string>): GateResult {
  const usable = (cs: Citation[]) => cs.filter((c) => !c.lineIds.some((id) => excludedLineIds.has(id)));
  const pivot = usable(findLines(doc, EXCEL_PATTERNS.pivot));
  const lookup = usable(findLines(doc, EXCEL_PATTERNS.lookup));
  const pq = usable(findLines(doc, EXCEL_PATTERNS.powerQuery));

  const ai = aiEvidence.filter((e) => !e.citation.lineIds.some((id) => excludedLineIds.has(id)));
  const workflow = ai.filter(
    (e) => e.signals.some((s) => s === "substantiated_workflow" || s === "macros_or_vba" || s === "power_pivot") && EXCEL_CONTEXT.test(citedLineText(doc, e.citation)),
  );
  const denies = ai.filter((e) => e.signals.includes("states_does_not_use_excel") && /excel/i.test(citedLineText(doc, e.citation)));
  const generic = ai.filter((e) => e.signals.includes("generic_mention"));

  if (pq.length) {
    return { status: "Met", explanation: "Power Query is documented.", citations: pq.slice(0, 3) };
  }
  if (pivot.length && lookup.length) {
    return { status: "Met", explanation: "PivotTables together with advanced lookups (VLOOKUP / XLOOKUP / INDEX-MATCH) are documented.", citations: [...pivot.slice(0, 2), ...lookup.slice(0, 2)] };
  }
  const pivotWithLookups = pivot.filter((c) => GENERIC_LOOKUP.test(c.excerpt));
  if (pivotWithLookups.length) {
    return { status: "Met", explanation: "PivotTables together with lookups are documented.", citations: pivotWithLookups.slice(0, 3) };
  }
  if (workflow.length) {
    return { status: "Met", explanation: "A substantiated Excel workflow is documented.", citations: workflow.slice(0, 3).map((w) => w.citation) };
  }
  const described = usable(describedExcelWork(doc));
  if (described.length) {
    return { status: "Met", explanation: "A substantiated Excel workflow is documented: an Excel report, tracker, model or analysis built for an accounting purpose.", citations: described.slice(0, 3) };
  }
  if (denies.length) {
    return { status: "Documented mismatch", explanation: "The resume states the candidate does not use Excel.", citations: denies.map((d) => d.citation) };
  }
  if (pivot.length || lookup.length) {
    const has = pivot.length ? "PivotTables" : "advanced lookups";
    const lacks = pivot.length ? "advanced lookups" : "PivotTables";
    return {
      status: "Unverified",
      explanation: `${has} documented without ${lacks}, Power Query or a substantiated Excel workflow. Needs human review.`,
      citations: [...pivot, ...lookup].slice(0, 3),
    };
  }
  if (generic.length) {
    return { status: "Unverified", explanation: "Only a generic Excel mention; no concrete advanced techniques.", citations: generic.slice(0, 2).map((g) => g.citation) };
  }
  return { status: "Unverified", explanation: "No Excel evidence found in the resume.", citations: [] };
}
