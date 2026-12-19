import ExcelJS from "exceljs";
import { CRITERIA, CRITERION_ORDER, RULES_TEXT } from "../config/rules.js";
import type { CandidateScore, Citation, Correction, RankedRow } from "../domain/types.js";
import { formatPoints } from "../scoring/rank.js";

const cite = (c: Citation) => `${c.fileName} › ${c.section} › ${c.lineIds.join(", ")}`;

/** Excel export with three tabs: Ranking, Evidence, Scoring Rules (plus the corrections log and unreadable files). */
export async function buildWorkbook(
  rows: RankedRow[],
  unreadable: { fileName: string; reason: string }[],
  corrections: Correction[],
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "CiteHire";
  wb.created = new Date();

  // --- Ranking
  const r = wb.addWorksheet("Ranking", { views: [{ state: "frozen", ySplit: 1 }] });
  r.columns = [
    { header: "Rank", key: "rank", width: 6 },
    { header: "Group", key: "group", width: 16 },
    { header: "Candidate", key: "name", width: 28 },
    { header: "File", key: "file", width: 32 },
    { header: "Materials invoicing", key: "inv", width: 12 },
    { header: "Materials pts", key: "invPts", width: 10 },
    { header: "AR follow-through", key: "ar", width: 12 },
    { header: "AR pts", key: "arPts", width: 8 },
    { header: "AR score (of 75)", key: "arScore", width: 10 },
    { header: "Payroll", key: "pay", width: 10 },
    { header: "Payroll pts", key: "payPts", width: 9 },
    { header: "Vendor AP (0 pts)", key: "ap", width: 10 },
    { header: "Accounting degree", key: "deg", width: 18 },
    { header: "Advanced Excel", key: "xl", width: 18 },
    { header: "Total", key: "total", width: 8 },
    { header: "Corrected", key: "corr", width: 10 },
    { header: "Review notes", key: "notes", width: 60 },
  ];
  for (const row of rows) {
    const s = row.score;
    r.addRow({
      rank: row.rank,
      group: row.group,
      name: s.displayName,
      file: s.fileName,
      inv: s.criteria.materialsInvoicing.rating,
      invPts: formatPoints(s.criteria.materialsInvoicing.cents),
      ar: s.criteria.arFollowThrough.rating,
      arPts: formatPoints(s.criteria.arFollowThrough.cents),
      arScore: formatPoints(s.arCents),
      pay: s.criteria.payroll.rating,
      payPts: formatPoints(s.criteria.payroll.cents),
      ap: s.vendorAp.rating,
      deg: s.gates.accountingDegree.status,
      xl: s.gates.advancedExcel.status,
      total: formatPoints(s.totalCents),
      corr: hasCorrection(s) ? "Yes" : "",
      notes: s.reviewNotes.join(" "),
    });
  }
  if (unreadable.length) {
    r.addRow({});
    r.addRow({ name: "Not assessed (never scored as zero)" }).font = { bold: true };
    for (const u of unreadable) r.addRow({ name: "—", file: u.fileName, notes: u.reason });
  }
  styleHeader(r);

  // --- Evidence
  const e = wb.addWorksheet("Evidence", { views: [{ state: "frozen", ySplit: 1 }] });
  e.columns = [
    { header: "Candidate", key: "name", width: 26 },
    { header: "File", key: "file", width: 30 },
    { header: "Item", key: "item", width: 22 },
    { header: "Result", key: "result", width: 16 },
    { header: "Points", key: "pts", width: 8 },
    { header: "Job", key: "job", width: 36 },
    { header: "Resume dates (as written)", key: "dates", width: 26 },
    { header: "Calculated tenure", key: "tenure", width: 16 },
    { header: "Counted?", key: "counted", width: 26 },
    { header: "Explanation / missing fact", key: "why", width: 60 },
    { header: "Citation (file › section › lines)", key: "cite", width: 44 },
    { header: "Excerpt", key: "excerpt", width: 80 },
  ];
  for (const row of rows) {
    const s = row.score;
    const base = { name: s.displayName, file: s.fileName };
    for (const key of [...CRITERION_ORDER, "vendorAp"] as const) {
      const res = key === "vendorAp" ? s.vendorAp : s.criteria[key];
      const label = key === "vendorAp" ? "Vendor AP" : CRITERIA[key].label;
      e.addRow({ ...base, item: label, result: res.rating + (res.corrected ? " (corrected)" : ""), pts: key === "vendorAp" ? "0.00" : formatPoints(res.cents), why: res.corrected ? `Reviewer: ${res.corrected.reason}` : res.explanation }).font = { bold: true };
      for (const ev of res.evidence) {
        const job = s.jobs.find((j) => j.evidence.includes(ev));
        e.addRow({
          ...base,
          item: label,
          result: ev.rating,
          job: job ? `${job.title} — ${job.employer}` : "",
          dates: job ? `${job.tenure.startText} – ${job.tenure.endText}` : "",
          tenure: job?.tenure.months != null ? `${job.tenure.months} months` : job ? job.tenure.status : "",
          counted: job ? (job.eligible ? (job.tenure.status === "uncertain" ? "Yes (capped at Maybe)" : "Yes") : job.tenure.status) : "",
          why: ev.missingFact ? `${ev.reason} Missing: ${ev.missingFact}` : ev.reason,
          cite: cite(ev.citation),
          excerpt: ev.citation.excerpt,
        });
      }
      for (const x of res.excluded.filter((x) => !res.evidence.includes(x.item))) {
        e.addRow({ ...base, item: label, result: "not counted", counted: "No", why: x.reason, cite: cite(x.item.citation), excerpt: x.item.citation.excerpt });
      }
    }
    for (const g of ["accountingDegree", "advancedExcel"] as const) {
      const gate = s.gates[g];
      const label = g === "accountingDegree" ? "Gate: Accounting degree" : "Gate: Advanced Excel";
      e.addRow({ ...base, item: label, result: gate.status + (gate.corrected ? " (corrected)" : ""), why: gate.corrected ? `Reviewer: ${gate.corrected.reason}` : gate.explanation, cite: gate.citations.map(cite).join("\n"), excerpt: gate.citations.map((c) => c.excerpt).join("\n") });
    }
  }
  styleHeader(e);

  // --- Scoring Rules
  const sr = wb.addWorksheet("Scoring Rules");
  sr.columns = [
    { header: "Section", key: "section", width: 34 },
    { header: "Rule", key: "rule", width: 120 },
  ];
  for (const rule of RULES_TEXT) sr.addRow(rule).alignment = { wrapText: true, vertical: "top" };
  styleHeader(sr);

  // --- Corrections log
  if (corrections.length) {
    const c = wb.addWorksheet("Corrections log");
    c.columns = [
      { header: "When", key: "at", width: 22 },
      { header: "Reviewer", key: "reviewer", width: 16 },
      { header: "File", key: "file", width: 30 },
      { header: "Item", key: "target", width: 18 },
      { header: "From", key: "from", width: 18 },
      { header: "To", key: "to", width: 18 },
      { header: "Reason", key: "reason", width: 60 },
    ];
    const names = new Map(rows.map((x) => [x.score.fileId, x.score.fileName]));
    for (const x of corrections) c.addRow({ ...x, file: names.get(x.fileId) ?? x.fileId });
    styleHeader(c);
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}

function hasCorrection(s: CandidateScore): boolean {
  return [...Object.values(s.criteria), s.vendorAp].some((c) => c.corrected) || !!s.gates.accountingDegree.corrected || !!s.gates.advancedExcel.corrected;
}

function styleHeader(ws: ExcelJS.Worksheet): void {
  const h = ws.getRow(1);
  h.font = { bold: true, color: { argb: "FFFFFFFF" } };
  h.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F3A5F" } };
  h.alignment = { vertical: "middle", wrapText: true };
  ws.eachRow((row, i) => {
    if (i > 1) row.alignment = { vertical: "top", wrapText: true };
  });
}
