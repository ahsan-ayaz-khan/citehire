import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { z } from "zod";
import { config } from "../config/env.js";
import { RULES_TEXT } from "../config/rules.js";
import { buildWorkbook } from "../export/excel.js";
import { describeExtractionError } from "../extraction/extract.js";
import { askBatch, askSingle, refuseReason, type BatchResult } from "../qa/qa.js";
import { Workspace } from "../store/workspace.js";

const ws = new Workspace();
await ws.load();

const app = express();
app.use(express.json({ limit: "1mb" }));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 1000 } });

// Multer decodes multipart file names as latin1; restore UTF-8 so names like "Alelhi Peña.pdf" stay exact.
const fixName = (n: string) => Buffer.from(n, "latin1").toString("utf8");

app.post("/api/upload", upload.array("files"), async (req, res) => {
  const files = ((req.files as Express.Multer.File[]) ?? []).map((f) => ({ name: fixName(f.originalname), bytes: new Uint8Array(f.buffer) }));
  if (!files.length) return res.status(400).json({ error: "No files received." });
  res.json(await ws.addFiles(files));
});

app.get("/api/state", (_req, res) => {
  const entries = ws.entriesList();
  res.json({
    progress: ws.progress(),
    ranking: ws.ranking(),
    unreadable: entries.filter((e) => e.status === "unreadable").map(({ fileName, reason }) => ({ fileName, reason })),
    failed: entries.filter((e) => e.status === "failed").map(({ fileName, reason }) => ({ fileName, reason })),
    pending: entries.filter((e) => e.status === "queued" || e.status === "extracting").map(({ fileName, status }) => ({ fileName, status })),
    duplicateUploads: ws.duplicateUploads,
    possibleDuplicates: ws.possibleDuplicates(),
    corrections: ws.corrections,
  });
});

app.get("/api/candidates/:id", (req, res) => {
  const doc = ws.doc(req.params.id);
  const score = ws.score(req.params.id);
  if (!doc) return res.status(404).json({ error: "Not found" });
  res.json({ score, lines: doc.lines, sections: doc.sections, fileName: doc.fileName });
});

app.get("/api/rules", (_req, res) => res.json(RULES_TEXT));

app.post("/api/retry-failed", (_req, res) => res.json({ retried: ws.retryFailed() }));

app.delete("/api/batch", async (_req, res) => {
  await ws.reset();
  res.json({ ok: true });
});

// --- Corrections ------------------------------------------------------------

const CorrectionBody = z.object({
  fileId: z.string(),
  target: z.enum(["materialsInvoicing", "arFollowThrough", "payroll", "vendorAp", "accountingDegree", "advancedExcel"]),
  to: z.string(),
  reason: z.string().trim().min(3, "Please give a reason."),
  reviewer: z.string().trim().min(1).max(80).default("Reviewer"),
});

app.post("/api/corrections", async (req, res) => {
  const body = CorrectionBody.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: body.error.issues[0]?.message ?? "Invalid correction" });
  const isGate = body.data.target === "accountingDegree" || body.data.target === "advancedExcel";
  const allowed = isGate ? ["Met", "Unverified", "Documented mismatch"] : ["Yes", "Maybe", "No"];
  if (!allowed.includes(body.data.to)) return res.status(400).json({ error: `Value must be one of: ${allowed.join(", ")}` });
  res.json(await ws.addCorrection(body.data));
});

app.delete("/api/corrections/:id", async (req, res) => {
  await ws.undoCorrection(req.params.id);
  res.json({ ok: true });
});

// --- Q&A -------------------------------------------------------------------

interface Job {
  status: "running" | "done" | "error";
  done: number;
  total: number;
  result?: BatchResult;
  error?: string;
}
const jobs = new Map<string, Job>();

const AskBody = z.object({ question: z.string().trim().min(3).max(1000), fileId: z.string().optional() });

app.post("/api/ask", async (req, res) => {
  const body = AskBody.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "Please type a question." });
  const { question, fileId } = body.data;

  const refusal = refuseReason(question);
  if (refusal) return res.json({ kind: "refused", question, reason: refusal });

  if (fileId) {
    const doc = ws.doc(fileId);
    if (!doc) return res.status(404).json({ error: "Candidate not found" });
    try {
      return res.json(await askSingle(question, doc, ws.score(fileId)));
    } catch (err) {
      return res.status(502).json({ error: describeExtractionError(err) });
    }
  }

  // Batch: every readable resume, as a background job the UI polls.
  const entries = ws.entriesList();
  const notAssessed = entries.filter((e) => e.status === "unreadable" || !ws.doc(e.fileId)).map((e) => ({ fileName: e.fileName, reason: e.reason ?? "Not readable" }));
  const docs = ws.readableDocs().map((doc) => {
    const score = ws.score(doc.fileId);
    return { doc, score, displayName: score?.displayName ?? doc.fileName.replace(/\.[^.]+$/, "") };
  });
  if (!docs.length) return res.status(400).json({ error: "Upload resumes first." });

  const id = randomUUID();
  const job: Job = { status: "running", done: 0, total: docs.length };
  jobs.set(id, job);
  askBatch(question, docs, notAssessed, (done, total) => Object.assign(job, { done, total }))
    .then((result) => Object.assign(job, { status: "done", result }))
    .catch((err) => Object.assign(job, { status: "error", error: describeExtractionError(err) }));
  res.json({ kind: "job", jobId: id, total: docs.length });
});

app.get("/api/jobs/:id", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: "Unknown job" });
  res.json(job);
});

// --- Export ----------------------------------------------------------------

app.get("/api/export.xlsx", async (_req, res) => {
  const entries = ws.entriesList();
  const notAssessed = entries.filter((e) => e.status === "unreadable" || e.status === "failed").map((e) => ({ fileName: e.fileName, reason: e.reason ?? "" }));
  const buf = await buildWorkbook(ws.ranking(), notAssessed, ws.corrections);
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", 'attachment; filename="citehire-ranking.xlsx"');
  res.send(buf);
});

// --- Static UI -------------------------------------------------------------

const dist = path.resolve("dist");
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  res.status(500).json({ error: err.message });
});

app.listen(config.port, () => {
  console.log(`CiteHire running on http://localhost:${config.port}`);
  if (!config.openRouterKey) console.warn("OPENROUTER_API_KEY is not set: uploads will be read but not scored, and questions will fail.");
  console.log(`AI: Claude via OpenRouter · extraction model: ${config.extractionModel} · Q&A model: ${config.qaModel} · data: ${config.dataDir}`);
});
