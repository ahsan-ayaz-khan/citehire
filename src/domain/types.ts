import type { CriterionKey } from "../config/rules.js";

export type Rating = "Yes" | "Maybe" | "No";
export type GateStatus = "Met" | "Unverified" | "Documented mismatch";
export type ClaimStatus = "Documented" | "Uncertain" | "Not found in reviewed documents";

// ---------------------------------------------------------------------------
// Ingest
// ---------------------------------------------------------------------------

/** One line of resume text, numbered so every claim can point back to it. */
export interface Line {
  /** Stable id such as "L12". */
  id: string;
  page: number;
  text: string;
  /** Section heading exactly as written in the resume (e.g. "PROFESSIONAL EXPERIENCE"), or "Header". */
  section: string;
}

export interface ReadableResume {
  kind: "readable";
  /** sha256 of the file bytes. Also the cache key. */
  fileId: string;
  fileName: string;
  pageCount: number;
  lines: Line[];
  /** Headings in document order. */
  sections: string[];
  contact: { emails: string[]; phones: string[] };
}

export interface UnreadableResume {
  kind: "unreadable";
  fileId: string;
  fileName: string;
  reason: string;
}

export type IngestResult = ReadableResume | UnreadableResume;

// ---------------------------------------------------------------------------
// Citations
// ---------------------------------------------------------------------------

/** A pointer into one resume, resolved and verified by code (never trusted from the AI as-is). */
export interface Citation {
  fileName: string;
  /** Section heading as written in the resume. */
  section: string;
  lineIds: string[];
  page: number;
  /** Supporting excerpt, verified to appear in the cited lines. */
  excerpt: string;
}

export interface VerificationIssue {
  what: string;
  quote: string;
  problem: string;
}

// ---------------------------------------------------------------------------
// Scoring output
// ---------------------------------------------------------------------------

export interface MonthDate {
  year: number;
  month: number; // 1-12
}

export interface TenureResult {
  /** Resume-reported dates, exactly as written. */
  startText: string;
  endText: string;
  /** Calculated by code. null when it cannot be determined. */
  months: number | null;
  /** For year-only or seasonal dates: the possible range. */
  minMonths: number | null;
  maxMonths: number | null;
  status: "qualifies" | "excluded by tenure" | "uncertain" | "unknown";
  note: string;
}

export interface EvidenceItem {
  criterion: CriterionKey | "vendorAp";
  rating: Rating;
  /** The AI's factual tag, e.g. invoice subject "physical_goods". Shown for transparency. */
  tag: string;
  reason: string;
  missingFact?: string;
  citation: Citation;
}

export interface JobAssessment {
  index: number;
  employer: string;
  title: string;
  tenure: TenureResult;
  citation: Citation | null;
  /** Ratings this job supports before tenure is applied. */
  evidence: EvidenceItem[];
  /** True when the job's duties count toward scoring. */
  eligible: boolean;
}

export interface CriterionResult {
  rating: Rating;
  cents: number;
  /** Where the winning rating came from. */
  bestJobIndex: number | null;
  explanation: string;
  missingFact?: string;
  evidence: EvidenceItem[];
  /** Evidence that existed but did not count (short job, unattributed summary claim...). */
  excluded: { reason: string; item: EvidenceItem }[];
  corrected?: Correction;
}

export interface GateResult {
  status: GateStatus;
  explanation: string;
  citations: Citation[];
  corrected?: Correction;
}

export interface CandidateScore {
  fileId: string;
  fileName: string;
  /** Exactly as written in the resume. */
  displayName: string;
  lastName: string;
  criteria: Record<CriterionKey, CriterionResult>;
  vendorAp: CriterionResult;
  arCents: number;
  totalCents: number;
  gates: { accountingDegree: GateResult; advancedExcel: GateResult };
  bothGatesMet: boolean;
  jobs: JobAssessment[];
  verificationIssues: VerificationIssue[];
  safetyFlags: { lineIds: string[]; excerpt: string; source: "pattern" | "model" }[];
  reviewNotes: string[];
}

export interface RankedRow {
  rank: number;
  group: "Both gates met" | "Other candidates";
  score: CandidateScore;
}

// ---------------------------------------------------------------------------
// Reviewer corrections
// ---------------------------------------------------------------------------

export type CorrectionTarget = CriterionKey | "vendorAp" | "accountingDegree" | "advancedExcel";

export interface Correction {
  id: string;
  fileId: string;
  target: CorrectionTarget;
  /** Rating for criteria, gate status for gates. */
  from: string;
  to: string;
  reason: string;
  reviewer: string;
  at: string;
}
