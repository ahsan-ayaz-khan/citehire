import type { CandidateScore, RankedRow } from "../domain/types.js";

const SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv", "v", "cpa", "mba", "cma", "cia", "phd", "msc", "ms", "ma", "bs", "ba", "bba", "macc", "cfe", "ea", "esq", "pmp", "shrm-cp", "shrm-scp", "cpp", "fpc"]);

/** Last name for alphabetical tie-breaking: drops nicknames, credentials and generational suffixes. */
/**
 * Names typeset with letter spacing ("K A S O N D R A B R A X T O N") lose their word gap in the
 * PDF text layer. If the letters match the file name exactly, use the file name's word split;
 * otherwise keep the name as extracted.
 */
export function unspaceName(name: string, fileName: string): string {
  const t = name.trim();
  if (!/^(?:\S ){3,}\S$/.test(t)) return t;
  const letters = t.replace(/ /g, "");
  const words = fileName.replace(/\.[^.]+$/, "").trim().split(/\s+/);
  if (words.join("").toLowerCase() !== letters.toLowerCase()) return t;
  let i = 0;
  return words.map((w) => { const part = letters.slice(i, i + w.length); i += w.length; return part; }).join(" ");
}

export function lastNameOf(name: string): string {
  const cleaned = name
    .replace(/\([^)]*\)/g, " ") // (Sandie)
    .replace(/"[^"]*"/g, " ")
    .split(",")[0]! // "Jane Doe, CPA"
    .replace(/\s+/g, " ")
    .trim();
  const tokens = cleaned.split(" ").filter((t) => t && !SUFFIXES.has(t.toLowerCase().replace(/\./g, "")));
  return tokens.length ? tokens[tokens.length - 1]! : cleaned || name;
}

/**
 * Ranking order (Scoring Rules §8):
 * 1. Candidates meeting both gates first, then everyone else.
 * 2. Within a group, total score high → low.
 * 3. Same group and same total share a rank, listed alphabetically by last name.
 * 4. Standard competition ranking: the next rank skips tied positions (1, 2, 3, 3, 5).
 *    Numbering runs continuously down the whole list.
 */
export function rankCandidates(scores: CandidateScore[]): RankedRow[] {
  const coll = new Intl.Collator("en", { sensitivity: "base" });
  const sorted = [...scores].sort(
    (a, b) =>
      Number(b.bothGatesMet) - Number(a.bothGatesMet) ||
      b.totalCents - a.totalCents ||
      coll.compare(a.lastName, b.lastName) ||
      coll.compare(a.displayName, b.displayName) ||
      coll.compare(a.fileName, b.fileName),
  );

  const rows: RankedRow[] = [];
  sorted.forEach((s, i) => {
    const prev = rows[i - 1];
    const tied = prev && prev.score.bothGatesMet === s.bothGatesMet && prev.score.totalCents === s.totalCents;
    rows.push({ rank: tied ? prev.rank : i + 1, group: s.bothGatesMet ? "Both gates met" : "Other candidates", score: s });
  });
  return rows;
}

export function formatPoints(cents: number): string {
  return (cents / 100).toFixed(2);
}
