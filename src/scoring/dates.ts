import { EVALUATION_DATE, MIN_TENURE_MONTHS } from "../config/rules.js";
import type { MonthDate, TenureResult } from "../domain/types.js";

/**
 * Deterministic date parsing and tenure calculation.
 *
 * The AI only copies the date strings verbatim from the resume; this module
 * decides what they mean. A date resolves to a range of possible months:
 * "March 2021" is exactly March 2021, "2021" is anywhere from January to
 * December 2021, "Summer 2021" is June to August 2021.
 */
export interface MonthRange {
  earliest: MonthDate;
  latest: MonthDate;
  precision: "month" | "season" | "year";
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5,
  jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

const SEASONS: Record<string, [number, number]> = {
  winter: [12, 2], spring: [3, 5], summer: [6, 8], fall: [9, 11], autumn: [9, 11],
};

const PRESENT = /^(present|current|currently|now|today|ongoing|to date|till date|date)$/i;

export const EVALUATION_MONTH: MonthDate = { year: EVALUATION_DATE.year, month: EVALUATION_DATE.month };

function exact(year: number, month: number): MonthRange {
  return { earliest: { year, month }, latest: { year, month }, precision: "month" };
}

function normalizeYear(y: number): number {
  if (y >= 100) return y;
  return y <= 50 ? 2000 + y : 1900 + y;
}

/** Parse one side of a date range. Returns "present", a MonthRange, or null if unparseable. */
export function parseDatePart(raw: string): MonthRange | "present" | null {
  const s = raw
    .trim()
    .replace(/[.,]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^(since|from|started|start|beginning|expected|anticipated)\s+/i, "")
    .trim();
  if (!s) return null;
  if (PRESENT.test(s)) return "present";

  let m: RegExpMatchArray | null;

  // "March 2021", "Mar 2021", "Sept 2021", "March, 2021", "March '21"
  if ((m = s.match(/^([A-Za-z]+)\s*'?\s*(\d{2}|\d{4})$/))) {
    const mon = MONTHS[m[1]!.toLowerCase()];
    if (mon) return exact(normalizeYear(Number(m[2])), mon);
    const season = SEASONS[m[1]!.toLowerCase()];
    if (season) {
      const y = normalizeYear(Number(m[2]));
      const [a, b] = season;
      // Winter spans the year boundary: treat "Winter 2021" as Dec 2020 – Feb 2021.
      const startYear = a > b ? y - 1 : y;
      return { earliest: { year: startYear, month: a }, latest: { year: y, month: b }, precision: "season" };
    }
    return null;
  }
  // "March 15 2021" (comma already stripped)
  if ((m = s.match(/^([A-Za-z]+)\s+\d{1,2}\s+(\d{4})$/))) {
    const mon = MONTHS[m[1]!.toLowerCase()];
    return mon ? exact(Number(m[2]), mon) : null;
  }
  // "15 March 2021"
  if ((m = s.match(/^\d{1,2}\s+([A-Za-z]+)\s+(\d{4})$/))) {
    const mon = MONTHS[m[1]!.toLowerCase()];
    return mon ? exact(Number(m[2]), mon) : null;
  }
  // "03/2021", "3/2021", "03-2021", "03/21"
  if ((m = s.match(/^(\d{1,2})\s*[/\-]\s*(\d{4}|\d{2})$/))) {
    const mon = Number(m[1]);
    if (mon >= 1 && mon <= 12) return exact(normalizeYear(Number(m[2])), mon);
    return null;
  }
  // "2021-03", "2021/03"
  if ((m = s.match(/^(\d{4})\s*[/\-]\s*(\d{1,2})$/))) {
    const mon = Number(m[2]);
    if (mon >= 1 && mon <= 12) return exact(Number(m[1]), mon);
    return null;
  }
  // "03/15/2021" (US month/day/year)
  if ((m = s.match(/^(\d{1,2})\s*[/\-]\s*\d{1,2}\s*[/\-]\s*(\d{4}|\d{2})$/))) {
    const mon = Number(m[1]);
    if (mon >= 1 && mon <= 12) return exact(normalizeYear(Number(m[2])), mon);
    return null;
  }
  // "2021"
  if ((m = s.match(/^(\d{4})$/))) {
    const y = Number(m[1]);
    return { earliest: { year: y, month: 1 }, latest: { year: y, month: 12 }, precision: "year" };
  }
  return null;
}

/** Elapsed calendar months between two months (April → November = 7). */
export function monthsBetween(a: MonthDate, b: MonthDate): number {
  return b.year * 12 + b.month - (a.year * 12 + a.month);
}

/**
 * Split a combined range such as "March 2021 – Present" into its two sides.
 * Used when the AI could only find a single date string.
 */
export function splitRange(raw: string): [string, string] | null {
  const parts = raw.split(/\s+(?:–|—|-|to|until|thru|through)\s+|\s*[–—]\s*/i);
  if (parts.length === 2 && parts[0]!.trim() && parts[1]!.trim()) return [parts[0]!.trim(), parts[1]!.trim()];
  return null;
}

/**
 * Calculate tenure for one job from the verbatim start and end strings.
 * Never adds jobs together: the caller evaluates each job on its own.
 */
export function computeTenure(startText: string, endText: string): TenureResult {
  const base = { startText, endText };
  let start = parseDatePart(startText);
  let end = endText.trim() ? parseDatePart(endText) : null;

  // A single combined string ("Jan 2020 - Mar 2022") in the start field.
  if (!endText.trim() && startText.trim()) {
    const split = splitRange(startText);
    if (split) {
      start = parseDatePart(split[0]);
      end = parseDatePart(split[1]);
    }
  }

  if (!start || start === "present") {
    return { ...base, months: null, minMonths: null, maxMonths: null, status: "unknown", note: startText.trim() ? `Start date "${startText}" could not be interpreted.` : "No start date given." };
  }
  if (!end) {
    return { ...base, months: null, minMonths: null, maxMonths: null, status: "unknown", note: endText.trim() ? `End date "${endText}" could not be interpreted.` : "No end date given." };
  }

  const endRange: MonthRange = end === "present" ? exact(EVALUATION_MONTH.year, EVALUATION_MONTH.month) : end;
  // Ongoing jobs run to the evaluation date, and a stated end can't run past it.
  const cap = (d: MonthDate): MonthDate => (monthsBetween(d, EVALUATION_MONTH) < 0 ? EVALUATION_MONTH : d);

  const minMonths = monthsBetween(start.latest, cap(endRange.earliest));
  const maxMonths = monthsBetween(start.earliest, cap(endRange.latest));
  const presentNote = end === "present" ? " (ongoing, counted to December 2026)" : "";

  if (start.precision === "month" && endRange.precision === "month") {
    const months = Math.max(0, minMonths);
    const qualifies = months >= MIN_TENURE_MONTHS;
    return {
      ...base,
      months,
      minMonths: months,
      maxMonths: months,
      status: qualifies ? "qualifies" : "excluded by tenure",
      note: `${months} months${presentNote}.` + (qualifies ? "" : ` Shorter than ${MIN_TENURE_MONTHS} months, so its duties are excluded by tenure.`),
    };
  }

  const lo = Math.max(0, minMonths);
  const hi = Math.max(0, maxMonths);
  if (lo >= MIN_TENURE_MONTHS) {
    return { ...base, months: lo, minMonths: lo, maxMonths: hi, status: "qualifies", note: `Dates are not month-specific; at least ${lo} months${presentNote}, so tenure qualifies either way.` };
  }
  if (hi < MIN_TENURE_MONTHS) {
    return { ...base, months: hi, minMonths: lo, maxMonths: hi, status: "excluded by tenure", note: `Dates are not month-specific; at most ${hi} months, so its duties are excluded by tenure.` };
  }
  return {
    ...base,
    months: null,
    minMonths: lo,
    maxMonths: hi,
    status: "uncertain",
    note: `Dates are not month-specific; tenure could be ${lo}–${hi} months, so whether it reaches 12 months cannot be confirmed.`,
  };
}
