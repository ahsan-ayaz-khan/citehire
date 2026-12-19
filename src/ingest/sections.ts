import type { Line } from "../domain/types.js";
import { normalizeText } from "../extraction/verify.js";

/**
 * Section detection in code, so citations name the heading exactly as the
 * resume writes it ("PROFESSIONAL EXPERIENCE", "Education").
 */
const HEADING_NOUN =
  "experiences?|history|summary|profile|skills|skill set|competencies|competency|education|certifications?|certificates?|licen[cs]es?|projects|languages|references|awards|honors|achievements|accomplishments|interests|activities|objective|strengths|qualifications|information|coursework|training|affiliations|memberships|publications|contact|highlights|expertise|software|technologies|technology|technical proficiencies|proficiencies|tools|employment|background|overview|volunteering|leadership|involvement";

const HEADING = new RegExp(`^(?:[A-Za-z&/,'’ -]{0,40}\\s)?(?:${HEADING_NOUN})(?:\\s+continued)?$`, "i");
const NOUN_ANYWHERE = new RegExp(`(${HEADING_NOUN.replace(/ /g, "")})`, "i");
const SMALL_WORDS = new Set(["and", "&", "of", "the", "in", "for", "to", "a", "an", "with", "continued"]);

/** Headings are Title Case or ALL CAPS; sentence fragments ("stakeholder ... information") are not. */
function headingCase(t: string): boolean {
  if (t === t.toUpperCase()) return true;
  return t.split(/\s+/).every((w) => SMALL_WORDS.has(w.toLowerCase()) || /^[A-Z&]/.test(w));
}

/** "P R O F E S S I O N A L E X P E R I E N C E" style headings. */
function isLetterSpaced(t: string): boolean {
  return /^(?:[A-Z0-9&] ){3,}[A-Z0-9&](?: [A-Za-z0-9&])*$/.test(t);
}

/** Sentence-case headings ("Work experience") are accepted only with a known qualifier. */
const SENTENCE_CASE_HEADING = new RegExp(
  `^(?:(?:work|professional|relevant|additional|career|employment|volunteer|other|prior|previous|related|key|core|technical|education\\s*&)\\s+)?(?:${HEADING_NOUN})$`,
  "i",
);

/** The heading text with stray icon glyphs removed (PDF icon fonts often extract as "n Experience"). */
export function headingLabel(raw: string): string | null {
  let t = normalizeText(raw).replace(/[:|]+$/, "").trim();
  if (isLetterSpaced(t)) return NOUN_ANYWHERE.test(t.replace(/ /g, "")) ? t : null;
  const iconless = t.replace(/^[a-z\W]\s+(?=[A-Z])/, "");
  if (iconless !== t && test(iconless)) return iconless;
  return test(t) ? t : null;

  function test(s: string): boolean {
    if (s.length < 4 || s.length > 60) return false;
    if (/^[-–•*]/.test(s)) return false;
    if (/[.;]$/.test(s)) return false;
    // "WORK EXPERIENCES – CAREER PROGRESSION": judge the part before the dash.
    const head = s.split(/\s[–—-]\s/)[0]!.trim();
    if (/\d/.test(head) || head.split(/\s+/).length > 5) return false;
    return (headingCase(head) && HEADING.test(head)) || SENTENCE_CASE_HEADING.test(head);
  }
}

export function isHeading(raw: string): boolean {
  if (/^\s*[-–•*]/.test(raw)) return false;
  return headingLabel(raw) !== null;
}

/** "EXPERIENCE Starbucks, Lake Jackson, Texas ...": an ALL-CAPS heading glued to content. */
const GLUED = new RegExp(`^((?:PROFESSIONAL |WORK |RELEVANT |ADDITIONAL )?(?:EXPERIENCE|EMPLOYMENT HISTORY|WORK HISTORY|EDUCATION|SKILLS|CERTIFICATIONS))\\s+(?=[A-Z][a-z])`);

export const NO_HEADING = "Top of resume (no heading)";

/** Split page texts into numbered lines and tag each with the current section heading. */
export function toLines(pages: string[]): { lines: Line[]; sections: string[] } {
  const lines: Line[] = [];
  const sections: string[] = [];
  let current = NO_HEADING;
  let n = 0;
  pages.forEach((pageText, p) => {
    for (const raw of pageText.split(/\r?\n/)) {
      const text = raw.replace(/\s+$/, "");
      const norm = normalizeText(text);
      if (!norm) continue;
      const glued = norm.match(GLUED);
      const label = isHeading(text) ? headingLabel(text) : null;
      if (label) {
        current = label;
        sections.push(current);
      } else if (glued) {
        current = glued[1]!;
        sections.push(current);
      }
      n++;
      lines.push({ id: `L${n}`, page: p + 1, text, section: current });
    }
  });
  return { lines, sections };
}
