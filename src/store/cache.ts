import { appendFile, mkdir, readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import { config } from "../config/env.js";

const dir = () => path.join(config.dataDir, "cache");

export async function readCache(key: string): Promise<unknown | null> {
  try {
    return JSON.parse(await readFile(path.join(dir(), `${key}.json`), "utf8"));
  } catch {
    return null;
  }
}

export async function writeCache(key: string, value: unknown): Promise<void> {
  await mkdir(dir(), { recursive: true });
  const file = path.join(dir(), `${key}.json`);
  await writeFile(`${file}.tmp`, JSON.stringify(value));
  await rename(`${file}.tmp`, file);
}

/** Append one API call's token usage to data/usage.jsonl (for cost reporting). Never throws. */
export async function logUsage(entry: Record<string, unknown>): Promise<void> {
  try {
    await mkdir(config.dataDir, { recursive: true });
    await appendFile(path.join(config.dataDir, "usage.jsonl"), `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
  } catch {
    /* usage logging is best-effort */
  }
}
