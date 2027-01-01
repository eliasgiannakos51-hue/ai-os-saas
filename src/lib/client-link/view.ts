import { computeTile, type Dashboard, type Table } from "@/lib/dashboards/spec";
import { evaluateBook, shown, type SheetData } from "@/lib/sheets/engine";
import { HIDDEN_SHEET, readExtras, sheetsSeen } from "@/lib/sheets/extras";
import { parseRef } from "@/lib/sheets/refs";
import { readBooks } from "@/lib/sheets/saved";
import { MOST_MESSAGES, MOST_SHEET_COLUMNS, MOST_SHEET_ROWS } from "@/lib/client-link/rules";

/**
 * A TALK, A DASHBOARD AND A SHEET, AS SOMEBODY ELSE SEES THEM (docs/QUEUE.md PAR-20 and DB49.5;
 * lib/client-link/store.ts reads the rows). Worked out on the server, and only what is to be seen
 * comes back: of a dashboard its numbers and never the rows they came from, of a sheet what each cell
 * comes to and never its formula, of a talk its words and never the files or the memories behind them.
 *
 * Pure: scripts/tests/view-link.test.mjs runs it.
 */
export type ViewPart =
  | { is: "said"; text: string }
  | { is: "answer"; text: string }
  | { is: "number"; value: number }
  | { is: "chart"; as: "line" | "bar" | "table"; points: { label: string; value: number }[]; cut: number }
  | { is: "cells"; rows: string[][]; more: number };
type Named = { key: string; name: string } & ViewPart;

export function talkParts(said: readonly { role: string; content: string }[]): Named[] {
  return said.slice(0, MOST_MESSAGES).filter((m) => (m.role === "user" || m.role === "assistant") && m.content.trim()).map((m, i) => ({ key: String(i), name: "", is: m.role === "user" ? "said" : "answer", text: m.content }));
}

/** Every number again from the whole table, as the tool works it out (lib/dashboards/spec.ts computeTile). */
export function dashboardParts(raw: unknown): Named[] | null {
  const c = raw as { dashboard?: Dashboard; table?: Table } | null;
  if (!c?.dashboard?.tiles?.length || !c.table?.headers) return null;
  return c.dashboard.tiles.map((tile, i): Named => {
    const made = computeTile(tile, c.table!), head = { key: String(i), name: tile.title };
    if (made.kind === "value") return { ...head, is: "number", value: made.value };
    return { ...head, is: "chart", as: tile.kind === "line" || tile.kind === "bar" ? tile.kind : "table", points: made.points, cut: made.cut };
  });
}

/** Each tab as a plain table of what its cells come to. */
export function sheetParts(raw: unknown): { title: string; parts: Named[] } | null {
  const books = readBooks(raw);
  if (!books) return null;
  const extras = readExtras(books), seen = sheetsSeen(books).filter((n) => n !== HIDDEN_SHEET), nameOf = (n: number) => extras.names[n] || `Sheet${n}`;
  const values = evaluateBook(seen.map((n) => ({ name: nameOf(n), data: books[n] as SheetData })));
  const parts = seen.flatMap((n, i): Named[] => {
    const cells = Object.entries(values[i]).flatMap(([ref, v]) => { const at = parseRef(ref), text = shown(v); return at && text !== "" ? [{ ...at, text }] : []; });
    if (cells.length === 0) return [];
    const last = Math.max(...cells.map((c) => c.row)), wide = Math.min(MOST_SHEET_COLUMNS, Math.max(...cells.map((c) => c.col)));
    const rows = Array.from({ length: Math.min(last, MOST_SHEET_ROWS) }, () => Array<string>(wide).fill(""));
    for (const c of cells) if (c.row <= rows.length && c.col <= wide) rows[c.row - 1][c.col - 1] = c.text;
    return [{ key: String(n), name: nameOf(n), is: "cells", rows, more: last - rows.length }];
  });
  return parts.length ? { title: extras.title, parts } : null;
}
