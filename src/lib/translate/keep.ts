import { isSupportedTargetLocale } from "@/lib/documents/translation";
import type { OfficePiece } from "@/lib/translate/office";
import { isTranslateStyle, type TranslateStyle } from "@/lib/translate/translate-prompt";

/**
 * A TRANSLATION AS IT IS SENT, KEPT AND OPENED AGAIN
 * (supabase/migrations/20270102030000_user_translations.sql). What the browser sends
 * and what the table holds are read by the same rules.
 *
 * Pure: scripts/tests/translate-stage.test.mjs runs it.
 */
export const TRANSLATION_KINDS = ["text", "srt", "docx", "pptx", "xlsx", "pdf"] as const;
export type TranslationKind = (typeof TRANSLATION_KINDS)[number];
export const isTranslationKind = (v: unknown): v is TranslationKind => TRANSLATION_KINDS.includes(v as TranslationKind);

/** The words of one file, all pieces together: what one press may be asked to translate into one language. */
export const MAX_FILE_CHARS_TO_TRANSLATE = 120_000;
export const MAX_PIECES = 5_000;
const MAX_PIECE_CHARS = 20_000;
const LANGUAGE = /^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/;

export type Results = Record<string, (string | null)[]>;
export type Translation = { id: string; title: string; kind: TranslationKind; fileId: string | null; from: string; style: TranslateStyle; pieces: OfficePiece[]; results: Results; updatedAt: string };

export function readPieces(raw: unknown): OfficePiece[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_PIECES) return null;
  const out: OfficePiece[] = [];
  for (const p of raw as Partial<OfficePiece>[]) {
    if (typeof p?.text !== "string" || !p.text.trim() || p.text.length > MAX_PIECE_CHARS) return null;
    out.push({ text: p.text, marked: p.marked === true });
  }
  return out;
}

export function readResults(raw: unknown, count: number): Results {
  const out: Results = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [language, list] of Object.entries(raw)) {
    if (isSupportedTargetLocale(language) && Array.isArray(list) && list.length === count) out[language] = list.map((t) => (typeof t === "string" && t.trim() ? t : null));
  }
  return out;
}

export function readTranslation(row: Record<string, unknown> | null): Translation | null {
  const pieces = readPieces(row?.pieces);
  if (!row || !pieces || !isTranslationKind(row.kind)) return null;
  return {
    id: String(row.id), title: String(row.title ?? ""), kind: row.kind, fileId: typeof row.file_id === "string" ? row.file_id : null,
    from: typeof row.from_language === "string" && LANGUAGE.test(row.from_language) ? row.from_language : "en",
    style: isTranslateStyle(row.style) ? row.style : "source", pieces, results: readResults(row.results, pieces.length), updatedAt: String(row.updated_at ?? ""),
  };
}

export const isLanguage = (v: unknown): v is string => typeof v === "string" && LANGUAGE.test(v);
export const charsOf = (pieces: readonly OfficePiece[]) => pieces.reduce((n, p) => n + p.text.length, 0);
