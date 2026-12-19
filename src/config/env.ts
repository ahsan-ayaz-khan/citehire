import path from "node:path";

// Load .env if present (Node 21.7+). Real environment variables take precedence.
try {
  process.loadEnvFile?.();
} catch {
  /* no .env file */
}

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

function effort(v: string | undefined, fallback: Effort): Effort {
  return (["low", "medium", "high", "xhigh", "max"] as const).find((e) => e === v) ?? fallback;
}

/** Plain model id ("claude-haiku-5-5") from either form; used in cache keys. */
export function canonicalModel(id: string): string {
  return id
    .trim()
    .replace(/^anthropic\//, "")
    .replace(/-(\d+)\.(\d+)$/, "-$1-$2");
}

export const config = {
  /** All AI calls go to Claude through OpenRouter. */
  openRouterKey: process.env.OPENROUTER_API_KEY?.trim() || "",
  port: Number(process.env.PORT ?? 3000),
  dataDir: path.resolve(process.env.CITEHIRE_DATA_DIR ?? "data"),
  /** Model that extracts facts from each resume. */
  extractionModel: canonicalModel(process.env.CITEHIRE_MODEL || "claude-haiku-5-5"),
  extractionEffort: effort(process.env.CITEHIRE_EXTRACTION_EFFORT, "medium"),
  /** Model that answers questions. */
  qaModel: canonicalModel(process.env.CITEHIRE_QA_MODEL || process.env.CITEHIRE_MODEL || "claude-haiku-5-5"),
  /** Batch questions read every resume; low effort keeps a 160-resume pass quick. */
  batchQaEffort: effort(process.env.CITEHIRE_BATCH_QA_EFFORT, "low"),
  singleQaEffort: effort(process.env.CITEHIRE_SINGLE_QA_EFFORT, "medium"),
  concurrency: Math.max(1, Number(process.env.CITEHIRE_CONCURRENCY ?? 8)),
};

/** OpenRouter model slug: "claude-haiku-5-5" → "anthropic/claude-haiku-5.5"; "claude-sonnet-5" → "anthropic/claude-sonnet-5". */
export function openRouterModel(id: string): string {
  return `anthropic/${canonicalModel(id).replace(/-(\d+)-(\d+)$/, "-$1.$2")}`;
}
