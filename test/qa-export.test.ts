import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { buildWorkbook } from "../src/export/excel.js";
import { refuseReason } from "../src/qa/qa.js";
import { rankCandidates } from "../src/scoring/rank.js";
import { scoreResume } from "../src/scoring/score.js";
import { cite, doc, extraction, job } from "./helpers.js";

describe("question guard", () => {
  it.each([
    "How old is this candidate?",
    "Which candidates are women?",
    "What is this candidate's nationality?",
    "Is she married or does she have kids?",
    "Who has a disability?",
  ])("refuses: %s", (q) => expect(refuseReason(q)).not.toBeNull());

  it.each([
    "Who has at least 12 months issuing customer invoices for physical products?",
    "What did this candidate do in their current or most recent job, and when?",
    "Who has managed AR aging reports?",
    "Which candidates handled payroll for union employees?",
  ])("answers: %s", (q) => expect(refuseReason(q)).toBeNull());
});

describe("Excel export", () => {
  it("has Ranking, Evidence and Scoring Rules tabs with two-decimal totals", async () => {
    const d = doc(`
Lee Chan
EXPERIENCE
AR Specialist | Coastal Steel | June 2019 – Present
• Applied customer payments to open invoices daily
`);
    const ex = extraction(d, {
      name: "Lee Chan",
      jobs: [job(d, { employer: "Coastal Steel", title: "AR Specialist", start: "June 2019", end: "Present", ar_follow_through: [{ cite: cite(d, "Applied customer payments"), activity: "cash_application" }] })],
    });
    const rows = rankCandidates([scoreResume(d, ex)]);
    const buf = await buildWorkbook(rows, [{ fileName: "scan.pdf", reason: "No extractable text." }], []);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(new Uint8Array(buf).buffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Ranking", "Evidence", "Scoring Rules"]);
    const ranking = wb.getWorksheet("Ranking")!;
    expect(ranking.getRow(2).getCell(3).value).toBe("Lee Chan");
    expect(ranking.getRow(2).getCell(15).value).toBe("10.00");
    const all = JSON.stringify(ranking.getSheetValues());
    expect(all).toContain("scan.pdf");
    expect(JSON.stringify(wb.getWorksheet("Evidence")!.getSheetValues())).toContain("Applied customer payments");
  });
});
