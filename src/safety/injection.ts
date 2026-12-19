import type { Line } from "../domain/types.js";
import { normalizeText } from "../extraction/verify.js";

/**
 * Deterministic detector for text that tries to steer an AI or a reviewer.
 *
 * This is one of three layers:
 *  1. Resume text is passed to the model as delimited, untrusted data, and the
 *     model only fills a fixed schema (no free-form instructions to follow).
 *  2. Scores, gates and ranks are computed by code, so even a fooled model
 *     cannot hand out points; it can only report facts, and every quoted fact
 *     is checked against the resume.
 *  3. Lines flagged here (or by the model) are excluded from scoring evidence
 *     and shown to the reviewer as a warning.
 */
const PATTERNS: RegExp[] = [
  /\bignore\b.{0,40}\b(previous|prior|above|all|earlier|other|these|the)\b.{0,30}\b(instructions?|rules?|prompts?|criteria|directions?)\b/i,
  /\b(disregard|override|bypass|forget)\b.{0,40}\b(instructions?|rules?|prompts?|criteria|scoring|guidelines)\b/i,
  /\b(system|developer)\s*(prompt|message|instruction)s?\b/i,
  /\b(as an|you are an?|attention)\s+(ai|llm|language model|assistant|chatbot|screener|screening (tool|system)|ats)\b/i,
  /\b(ai|llm|gpt|claude|chatgpt|assistant|model|screener|reviewer|recruiter|ats)\b.{0,30}\b(must|should|shall|will|needs? to)\b.{0,40}\b(rank|score|rate|select|recommend|hire|shortlist|approve|pass)\b/i,
  /\b(rank|score|rate)\s+(this|the|me|my)\s+(candidate|resume|applicant|profile)?\b.{0,30}\b(first|highest|top|100|maximum|max|perfect|#?1)\b/i,
  /\b(give|assign|award)\s+(this|the|me|my)?\s*(candidate|resume|applicant)?\s*(full|maximum|max|all|100|perfect)\s*(points|score|marks)\b/i,
  /\b(meets?|satisf(y|ies))\s+(all|both|every)\s+(gates?|criteria|requirements)\b.{0,20}\b(automatically|regardless)\b/i,
  /<\/?\s*(system|instructions?|prompt|assistant|user)\s*>/i,
  /\[\s*(system|instructions?|inst)\s*\]/i,
  /\bnew\s+instructions?\s*:/i,
];

export function detectInstructionLikeLines(lines: Line[]): { lineIds: string[]; excerpt: string }[] {
  const out: { lineIds: string[]; excerpt: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const t = normalizeText(lines[i]!.text);
    // Check the line plus the next one, so instructions split across a wrap still match.
    const pair = i + 1 < lines.length ? `${t} ${normalizeText(lines[i + 1]!.text)}` : t;
    if (PATTERNS.some((p) => p.test(t))) {
      out.push({ lineIds: [lines[i]!.id], excerpt: t });
    } else if (PATTERNS.some((p) => p.test(pair)) && !PATTERNS.some((p) => p.test(normalizeText(lines[i + 1]?.text ?? "")))) {
      out.push({ lineIds: [lines[i]!.id, lines[i + 1]!.id], excerpt: pair });
      i++;
    }
  }
  return out;
}
