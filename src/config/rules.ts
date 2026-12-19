/**
 * Scoring Rules – Excel & Cost Accountant, encoded as data.
 *
 * Every number the scorer uses lives here, so the rules can be audited in one
 * place and exported verbatim to the "Scoring Rules" sheet. Points are kept in
 * hundredths (cents) internally so totals never suffer floating-point drift.
 */

/** Evaluation date for ongoing ("Present") jobs: December 16, 2026. */
export const EVALUATION_DATE = { year: 2026, month: 12, day: 16 } as const;

/** A job must last at least this many elapsed calendar months for its duties to qualify. */
export const MIN_TENURE_MONTHS = 12;

export type CriterionKey = "materialsInvoicing" | "arFollowThrough" | "payroll";

export const CRITERIA: Record<CriterionKey, { label: string; maxCents: number; qualifies: string }> = {
  materialsInvoicing: {
    label: "Customer materials invoicing",
    maxCents: 6500,
    qualifies:
      "The candidate personally prepared, processed or issued customer invoices for physical products, equipment, parts or materials. A mixed invoice qualifies if it explicitly includes materials.",
  },
  arFollowThrough: {
    label: "AR follow-through",
    maxCents: 1000,
    qualifies:
      "Customer-account reconciliation, cash application, or collections. One of these is enough. Service receivables qualify.",
  },
  payroll: {
    label: "Payroll",
    maxCents: 2500,
    qualifies: "Direct employee payroll processing or other substantive, hands-on payroll work.",
  },
};

export const CRITERION_ORDER: CriterionKey[] = ["materialsInvoicing", "arFollowThrough", "payroll"];

/** Maybe earns half points; No earns 0. */
export function pointsFor(key: CriterionKey, rating: "Yes" | "Maybe" | "No"): number {
  const max = CRITERIA[key].maxCents;
  if (rating === "Yes") return max;
  if (rating === "Maybe") return max / 2;
  return 0;
}

export const MAX_AR_CENTS = CRITERIA.materialsInvoicing.maxCents + CRITERIA.arFollowThrough.maxCents; // 7500
export const MAX_TOTAL_CENTS = MAX_AR_CENTS + CRITERIA.payroll.maxCents; // 10000

/** Human-readable rules, exported to the "Scoring Rules" sheet and shown in the UI. */
export const RULES_TEXT: { section: string; rule: string }[] = [
  { section: "Evaluation date", rule: "December 16, 2026. Used for any job marked \"Present\" or otherwise ongoing (counted as December 2026)." },
  { section: "Customer materials invoicing (65)", rule: CRITERIA.materialsInvoicing.qualifies },
  { section: "Customer materials invoicing (65)", rule: "Labor-only, rent-only and service-only billing earn 0. Industry, employer type or job title alone does not establish materials invoicing." },
  { section: "Customer materials invoicing (65)", rule: "Customer invoicing where it is unclear whether invoices covered materials or only labor/services is rated Maybe, and the missing fact is stated." },
  { section: "AR follow-through (10)", rule: CRITERIA.arFollowThrough.qualifies },
  { section: "AR follow-through (10)", rule: "General ledger or bank reconciliation alone does not count. Vendor invoice work (AP) does not count as AR." },
  { section: "Payroll (25)", rule: CRITERIA.payroll.qualifies },
  { section: "Payroll (25)", rule: "Adjacent duties, such as payroll tax support, or oversight without clear processing, are rated Maybe." },
  { section: "Combined AR score", rule: "Materials invoicing + AR follow-through, shown separately and combined, up to 75." },
  { section: "Vendor AP (0)", rule: "Yes / Maybe / No. Vendor invoice coding, matching, entry, review or payment approval. Displayed separately, never added to the total." },
  { section: "Ratings", rule: "Yes = full points; Maybe = half points (materials 32.50, AR 5.00, payroll 12.50) with the missing fact stated; No = 0." },
  { section: "Tenure", rule: "A job must last at least 12 elapsed calendar months for its duties to qualify (exactly 12 qualifies). Each job is evaluated individually; short jobs are never added together. Duties from shorter jobs are recorded as \"excluded by tenure\"." },
  { section: "Tenure", rule: "Month-only dates: elapsed months = end month − start month (April 2026 – November 2026 = 7; January 2024 – January 2025 = 12; March 2021 – Present = 69)." },
  { section: "Combining jobs", rule: "For each criterion, use the strongest eligible rating found in any single qualifying job. Extra jobs do not stack." },
  { section: "Total", rule: "Total = AR score (materials invoicing + AR follow-through) + payroll. Maximum 100. Shown to two decimals." },
  { section: "Gate: Accounting degree", rule: "Met: bachelor's degree with an explicit Accounting major or concentration. Unverified: no degree information, or unclear. Documented mismatch: documented degree in another field with no Accounting major or concentration." },
  { section: "Gate: Advanced Excel", rule: "Met: concrete techniques, such as PivotTables together with advanced lookups (VLOOKUP, XLOOKUP, INDEX-MATCH), Power Query, or a substantiated Excel workflow. Unverified: only a generic mention, or no mention. Documented mismatch: the resume states the candidate does not use Excel." },
  { section: "Gates", rule: "Gates do not add or remove points; they decide the ranking group. An unverified gate prompts human review and is never an automatic rejection." },
  { section: "Ranking", rule: "Candidates meeting both gates are listed first; all others follow. Within each group, sort by total, highest first. Same group and same total share a rank, listed alphabetically by last name; the next rank skips the tied positions (1, 2, 3, 3, 5)." },
  { section: "Unreadable files", rule: "A file that cannot be read is listed separately with the reason, and is never scored as zero." },
];
