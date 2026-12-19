import { createHash } from "node:crypto";
import JSZip from "jszip";
import { extractText, getDocumentProxy } from "unpdf";
import type { IngestResult } from "../domain/types.js";
import { normalizeText } from "../extraction/verify.js";
import { toLines } from "./sections.js";

/** Fewer real characters than this means there is no usable text layer. */
const MIN_TEXT_CHARS = 150;

export function sha256(buf: Uint8Array): string {
  return createHash("sha256").update(buf).digest("hex");
}

/**
 * Read one uploaded file into numbered lines, or explain why it can't be read.
 * An unreadable file is reported with its reason and is never scored.
 */
export async function readResumeFile(fileName: string, bytes: Uint8Array): Promise<IngestResult> {
  const fileId = sha256(bytes);
  const unreadable = (reason: string): IngestResult => ({ kind: "unreadable", fileId, fileName, reason });

  if (bytes.length === 0) return unreadable("The file is empty (0 bytes).");
  const ext = fileName.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";

  let pages: string[];
  try {
    if (ext === "pdf" || isPdf(bytes)) {
      if (!isPdf(bytes)) return unreadable("File has a .pdf name but is not a valid PDF (missing %PDF header). It may be corrupted or mislabeled.");
      pages = await readPdf(bytes);
    } else if (ext === "docx") {
      pages = [await readDocx(bytes)];
    } else if (ext === "txt" || ext === "md") {
      const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
      if (text.includes("\u0000")) return unreadable("File is labeled as text but contains binary data.");
      pages = text.split(/\f/);
    } else if (ext === "doc") {
      return unreadable("Legacy Word .doc format is not supported. Please save it as PDF or .docx.");
    } else if (["png", "jpg", "jpeg", "gif", "webp", "tif", "tiff", "heic"].includes(ext)) {
      return unreadable(`Image file (.${ext}) has no text layer. OCR is not enabled, so it was not assessed.`);
    } else {
      return unreadable(`Unsupported file type${ext ? ` (.${ext})` : ""}. Supported: PDF, DOCX, TXT.`);
    }
  } catch (err) {
    return unreadable(describeReadError(err));
  }

  const chars = normalizeText(pages.join(" ")).replace(/\s/g, "").length;
  if (chars < MIN_TEXT_CHARS) {
    return unreadable(
      chars === 0
        ? "No extractable text. The file is likely a scanned image without a text layer; OCR is not enabled."
        : `Only ${chars} characters of text could be extracted; the file is likely scanned or image-based. OCR is not enabled.`,
    );
  }

  const { lines, sections } = toLines(pages);
  const all = lines.map((l) => l.text).join("\n");
  return {
    kind: "readable",
    fileId,
    fileName,
    pageCount: pages.length,
    lines,
    sections,
    contact: {
      emails: [...new Set((all.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? []).map((e) => e.toLowerCase()))],
      phones: [...new Set((all.match(/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/g) ?? []).map((p) => p.replace(/\D/g, "").slice(-10)))],
    },
  };
}

function isPdf(bytes: Uint8Array): boolean {
  // %PDF may be preceded by a little junk; the spec allows it within the first 1024 bytes.
  const head = new TextDecoder("latin1").decode(bytes.slice(0, 1024));
  return head.includes("%PDF-");
}

async function readPdf(bytes: Uint8Array): Promise<string[]> {
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const { text } = await extractText(pdf, { mergePages: false });
  return text;
}

async function readDocx(bytes: Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file("word/document.xml")?.async("string");
  if (!xml) throw new Error("DOCX_NO_DOCUMENT");
  return xml
    .replace(/<w:tab\/>/g, "\t")
    .replace(/<w:br[^>]*\/>/g, "\n")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function describeReadError(err: unknown): string {
  const e = err as { name?: string; message?: string };
  const name = e?.name ?? "";
  const msg = e?.message ?? String(err);
  if (name === "PasswordException" || /password/i.test(msg)) return "The PDF is password-protected or encrypted.";
  if (name === "InvalidPDFException" || /invalid pdf/i.test(msg)) return "The PDF is corrupted or not a valid PDF structure.";
  if (/DOCX_NO_DOCUMENT/.test(msg)) return "The .docx file has no document body; it may be corrupted.";
  if (/zip|central directory|end of data/i.test(msg)) return "The .docx file is corrupted (not a valid Word archive).";
  return `The file could not be parsed: ${msg.slice(0, 200)}`;
}
