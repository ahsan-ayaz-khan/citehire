import { describe, expect, it } from "vitest";
import { describedExcelWork } from "../src/scoring/gates.js";
import { scoreResume } from "../src/scoring/score.js";
import { doc, extraction } from "./helpers.js";

/** Lines taken from the sample resumes. Middle threshold: a built report/tracker/model or named analysis with an accounting purpose counts; using Excel does not. */
const MET = [
  "Developed a spreadsheet to improve visibility into account aging and streamline reporting.",
  "Created weekly accounts receivable report from QuickBooks to Excel and organizing by payer due dates and past due.",
  "Executed bank and credit card reconciliations, using Excel to perform monthly expense variance analyses, flag discrepancies, and correct coding issues.",
  "Created a spreadsheet and executed a plan to accurately track material usage for all\nongoing fireproofing projects to properly monitor expenditures for each individual",
  "Built monthly utility billing summaries in Excel and ACH payments on track.",
  "Develop operating budgets, allocation schedules, reconciliation workpapers, and Excel-based financial tools to improve reporting accuracy",
  "Built an automated Accounts Payable Aging Tracker in Excel to streamline Treasury reporting",
  "Created Excel spreadsheets to track client expenses.",
];
const UNVERIFIED = [
  "Entered employee time in LaSRS and prepared weekly Excel reports.",
  "Developed proficiency in Excel, including data entry, sorting, and organizing information to track student attendance",
  "Utilized Excel to organize accounting information and review cost-management calculations for accuracy",
  "Maintains accurate and current financial spreadsheets to track funding status including funds encumbered, paid out and balances remaining",
  "Maintained accounting and bookkeeping files, reconciling transactions with the general ledger using Excel.",
  "Performed Major Data Cleanup in Oracle and Microsoft Excel for project going back 6 years.",
  "Build Excel and Microsoft 365 tracking systems to manage client requirements, deadlines, projects, follow-up, and next steps",
  "Tracked company expenses and reimbursements and prepared financial reports using Microsoft Excel.",
  "Maintained compliance tracking spreadsheet, validated payroll data, and generated compliance reports using Microsoft Excel.",
  "Record production commissions in Excel Spreadsheets for Payroll WebPay.",
  "Created journal entries and reconciliations in Excel spreadsheets",
  "Microsoft Word, Outlook, PowerPoint, Excel, Leadership",
];

const resume = (line: string) => doc(`Jane Roe\nEXPERIENCE\n${line}\nSKILLS`);

describe("Excel gate: described Excel work (code, not AI)", () => {
  it.each(MET)("counts: %s", (line) => {
    expect(describedExcelWork(resume(line)).length).toBeGreaterThan(0);
  });
  it.each(UNVERIFIED)("does not count: %s", (line) => {
    expect(describedExcelWork(resume(line))).toEqual([]);
  });

  it("Met from described work even when the AI tagged the line generic", () => {
    const d = resume("Developed a spreadsheet to improve visibility into account aging and streamline reporting.");
    expect(scoreResume(d, extraction(d, { name: "Jane Roe" })).gates.advancedExcel.status).toBe("Met");
  });

  it("PivotTables and lookups on one line is Met; PivotTables alone is not", () => {
    const a = resume("Used Excel PivotTables and lookups to analyze billing data and support audit activities.");
    expect(scoreResume(a, extraction(a, { name: "Jane Roe" })).gates.advancedExcel.status).toBe("Met");
    const b = resume("Skilled in Excel PivotTables.");
    expect(scoreResume(b, extraction(b, { name: "Jane Roe" })).gates.advancedExcel.status).toBe("Unverified");
  });
});
