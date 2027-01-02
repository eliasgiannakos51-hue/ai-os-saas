import type { SheetData } from "@/lib/sheets/engine";
import { cellFromName } from "@/lib/sheets/grid";

/**
 * A SAVED WORKBOOK (supabase/migrations/20261221000001_user_sheets.sql):
 * what may be stored, checked before it is. Pure and client-safe — the
 * screen (components/sheets/sheets-shell.tsx) names its workbook with
 * titleOf, and the routes (api/sheets, api/sheets/[id]) store only what
 * readBooks lets through.
 */
export const MAX_SHEETS_PER_BOOK = 20;
export const MAX_CELLS_PER_BOOK = 50_000;
export const MAX_SHEET_CELL_CHARS = 5_000;
export const MAX_SHEET_TITLE = 120;
export const SAVED_SHEETS_LIST = 50;

export type Books = Record<number, SheetData>;

/** Whatever was sent, as books the engine can open — or null when it is not that shape or too big. */
export function readBooks(raw: unknown): Books | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out: Books = {};
  let sheets = 0;
  let cells = 0;
  for (const [key, sheet] of Object.entries(raw as Record<string, unknown>)) {
    const n = Number(key);
    if (!Number.isInteger(n) || n < 1 || n > 1000) return null;
    if (!sheet || typeof sheet !== "object" || Array.isArray(sheet)) return null;
    if (++sheets > MAX_SHEETS_PER_BOOK) return null;
    const data: SheetData = {};
    for (const [ref, value] of Object.entries(sheet as Record<string, unknown>)) {
      if (!cellFromName(ref) || typeof value !== "string" || value.length > MAX_SHEET_CELL_CHARS) return null;
      if (value === "") continue;
      if (++cells > MAX_CELLS_PER_BOOK) return null;
      data[ref] = value;
    }
    out[n] = data;
  }
  return sheets > 0 ? out : null;
}

/** The workbook's name: the first words typed in its first sheet that are not a number or a formula. */
export function titleOf(books: Books, fallback: string): string {
  const first = books[Math.min(...Object.keys(books).map(Number))] ?? {};
  const byPlace = Object.entries(first).sort(([a], [b]) => {
    const ca = cellFromName(a)!;
    const cb = cellFromName(b)!;
    return ca.row - cb.row || ca.col - cb.col;
  });
  const text = byPlace.map(([, v]) => v.trim()).find((v) => v && !v.startsWith("=") && !/^[-+]?[\d.,\s%€$]+$/.test(v));
  return (text ?? fallback).slice(0, MAX_SHEET_TITLE);
}
