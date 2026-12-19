/**
 * Score a folder of resumes from the command line (no UI).
 *
 *   npm run score -- "./Sample Resumes" [--out ranking.xlsx]
 *
 * Uses the same pipeline and cache as the web app.
 */
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "../config/env.js";
import type { CandidateScore } from "../domain/types.js";
import { buildWorkbook } from "../export/excel.js";
import { describeExtractionError, extractResume } from "../extraction/extract.js";
import { readResumeFile } from "../ingest/readFile.js";
import { formatPoints, rankCandidates } from "../scoring/rank.js";
import { scoreResume } from "../scoring/score.js";
import { pool } from "../util/pool.js";

const args = process.argv.slice(2);
const folder = args.find((a) => !a.startsWith("--"));
const outIdx = args.indexOf("--out");
const out = outIdx >= 0 ? args[outIdx + 1] : undefined;
if (!folder) {
  console.error('Usage: npm run score -- <folder> [--out ranking.xlsx]');
  process.exit(1);
}

const names = (await readdir(folder)).filter((n) => !n.startsWith(".") && !n.endsWith(":Zone.Identifier")).sort(); // skip Windows download metadata
const scores: CandidateScore[] = [];
const notAssessed: { fileName: string; reason: string }[] = [];
let done = 0;

await pool(names, config.concurrency, async (name) => {
  const r = await readResumeFile(name, new Uint8Array(await readFile(path.join(folder, name))));
  if (r.kind === "unreadable") {
    notAssessed.push({ fileName: name, reason: r.reason });
  } else {
    try {
      scores.push(scoreResume(r, await extractResume(r)));
    } catch (err) {
      notAssessed.push({ fileName: name, reason: describeExtractionError(err) });
    }
  }
  process.stderr.write(`\r${++done}/${names.length}`);
});
process.stderr.write("\n");

const rows = rankCandidates(scores);
console.log(["Rank", "Group", "Candidate", "Inv", "AR", "ARscore", "Payroll", "VendorAP", "Degree", "Excel", "Total"].join("\t"));
for (const { rank, group, score: s } of rows) {
  console.log(
    [rank, group, s.displayName, s.criteria.materialsInvoicing.rating, s.criteria.arFollowThrough.rating, formatPoints(s.arCents), s.criteria.payroll.rating, s.vendorAp.rating, s.gates.accountingDegree.status, s.gates.advancedExcel.status, formatPoints(s.totalCents)].join("\t"),
  );
}
console.log(`\nReviewed ${scores.length} of ${names.length}. Not assessed: ${notAssessed.length}`);
for (const n of notAssessed) console.log(`  - ${n.fileName}: ${n.reason}`);
if (out) {
  await writeFile(out, await buildWorkbook(rows, notAssessed, []));
  console.log(`Wrote ${out}`);
}
