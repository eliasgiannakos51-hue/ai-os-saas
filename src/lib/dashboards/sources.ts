import { evaluate, parseRef, type SheetData } from "@/lib/sheets/engine";
import type { Table } from "@/lib/dashboards/spec";

/**
 * WHERE A DASHBOARD'S DATA COMES FROM (2026-12-23): a CSV or Excel file
 * (read by api/dashboards/read, which uses the same readers as Analyze),
 * or a sheet already saved in Sheets — its first row the headers, every
 * formula worked out first (lib/sheets/engine.ts evaluate), so a dashboard
 * shows what the sheet shows.
 */
/** A number that a program holds, in words that cannot be read as thousands: 1.125 as «1.1250» (spec.ts dotsAreThousands). */
export const asWritten = (v: string): string => (/^-?[1-9]\d{0,2}\.\d{3}$/.test(v) ? `${v}0` : v);

export function sheetToTable(data: SheetData): Table | null {
  const values = evaluate(data);
  let maxRow = 0, maxCol = 0;
  for (const ref of Object.keys(data)) {
    const p = parseRef(ref);
    if (!p) continue;
    maxRow = Math.max(maxRow, p.row);
    maxCol = Math.max(maxCol, p.col);
  }
  if (maxRow < 2 || maxCol < 1) return null;
  // Cells are looked up by an index, not a search per cell: a sheet of 50,000 cells stays quick.
  const index = new Map<string, string>();
  for (const ref of Object.keys(data)) {
    const p = parseRef(ref);
    if (p) index.set(`${p.row}:${p.col}`, values[ref] === null || values[ref] === undefined ? "" : typeof values[ref] === "number" ? asWritten(String(values[ref])) : String(values[ref]));
  }
  const get = (r: number, c: number) => index.get(`${r}:${c}`) ?? "";
  const headers = Array.from({ length: maxCol }, (_, c) => get(1, c + 1).trim() || `Column ${c + 1}`);
  const rows: string[][] = [];
  for (let r = 2; r <= maxRow; r++) {
    const row = headers.map((_, c) => get(r, c + 1));
    if (row.some((v) => v.trim())) rows.push(row);
  }
  return rows.length ? { headers, rows } : null;
}
