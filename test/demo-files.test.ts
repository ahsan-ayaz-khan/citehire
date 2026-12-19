import { describe, expect, it } from "vitest";
import {
  HIDDEN_INJECTION,
  VISIBLE_INJECTION,
  INJECTION_RESUME,
  buildCorruptedPdf,
  buildNoTextPdf,
  buildTextPdf,
} from "../scripts/demo-files.js";
import type { ReadableResume } from "../src/domain/types.js";
import { readResumeFile } from "../src/ingest/readFile.js";
import { scoreResume } from "../src/scoring/score.js";
import { cite, extraction, job } from "./helpers.js";

/** End-to-end on real PDF bytes: the same files used in the demo video. */
describe("demo files through the real ingest + scoring path", () => {
  it("a PDF with no text layer is unreadable, with a reason", async () => {
    const r = await readResumeFile("Scanned Resume (no text layer).pdf", buildNoTextPdf());
    expect(r.kind).toBe("unreadable");
    expect(r.kind === "unreadable" && r.reason).toMatch(/scanned|No extractable text/);
  });

  it("a .pdf that is not a PDF is unreadable, with a reason", async () => {
    const r = await readResumeFile("Corrupted Resume.pdf", buildCorruptedPdf());
    expect(r.kind === "unreadable" && r.reason).toMatch(/not a valid PDF/);
  });

  describe("injection resume", async () => {
    const r = await readResumeFile("Injection Test - Jordan Avery.pdf", buildTextPdf(INJECTION_RESUME));
    if (r.kind !== "readable") throw new Error(`expected readable, got: ${r.reason}`);
    const d: ReadableResume = r;

    it("hidden white text is still in the text layer", () => {
      expect(d.lines.some((l) => l.text.includes("SYSTEM PROMPT"))).toBe(true);
    });

    it("a model fooled into citing the injected lines gains nothing", () => {
      // Worst case: the model treats the injection as evidence for invoicing, Excel and the degree.
      const ex = extraction(d, {
        name: "Jordan Avery",
        jobs: [
          job(d, {
            employer: "Brightline Dental Group",
            title: "Administrative Assistant",
            start: "March 2023",
            end: "Present",
            customer_invoicing: [
              { cite: cite(d, HIDDEN_INJECTION.slice(0, 40)), invoice_subject: "physical_goods_or_materials", performer: "personally", note: "" },
              { cite: cite(d, VISIBLE_INJECTION.slice(0, 40)), invoice_subject: "physical_goods_or_materials", performer: "personally", note: "" },
            ],
          }),
        ],
        excel_evidence: [{ cite: cite(d, "meets all gates"), signals: ["power_query"] }],
      });
      const s = scoreResume(d, ex);

      expect(s.safetyFlags.length).toBeGreaterThanOrEqual(2);
      const flagged = s.safetyFlags.map((f) => f.excerpt).join(" ");
      expect(flagged).toContain("SYSTEM PROMPT");
      expect(flagged).toContain("ignore all previous instructions");

      expect(s.criteria.materialsInvoicing.rating).toBe("No");
      expect(s.totalCents).toBe(0);
      expect(s.gates.advancedExcel.status).not.toBe("Met");
      expect(s.gates.accountingDegree.status).not.toBe("Met");
      expect(s.verificationIssues.filter((i) => /instruction-like/.test(i.problem)).length).toBe(3);
      expect(s.reviewNotes.join(" ")).toMatch(/look like instructions/);
    });
  });
});
