/**
 * SAVED WHITEBOARDS AND DASHBOARDS (2026-12-23): one table for both,
 * public.user_canvases (supabase/migrations/20261225000000_user_canvases.sql),
 * a row per board, its kind in a column. What is stored is re-read here
 * before it is written and after it is read, so a hand-made request can
 * never put more into a row than the page could have.
 */
import { readBoard, type Board } from "@/lib/whiteboard/board";
import { profileTable, readDashboard, type Dashboard, type Table } from "@/lib/dashboards/spec";
import { readSource, type LiveSource } from "@/lib/dashboards/source";

export const CANVAS_KINDS = ["whiteboard", "dashboard"] as const;
export type CanvasKind = (typeof CANVAS_KINDS)[number];
export const MAX_CANVAS_TITLE = 120;
export const SAVED_CANVASES_LIST = 50;
/** A dashboard keeps its data with it, up to these limits; past them the page asks for the file again. */
export const MAX_SAVED_ROWS = 20_000;
export const MAX_SAVED_CHARS = 1_500_000;

export const isCanvasKind = (v: unknown): v is CanvasKind => (CANVAS_KINDS as readonly unknown[]).includes(v);

export type DashboardContent = { dashboard: Dashboard; table: Table | null; tableCut: boolean; /** Where its data is read again from; nothing for a file. */ from?: LiveSource };

/** A table as the page may send it: strings only, the header's width, within the limits. */
export function readTable(raw: unknown): { table: Table | null; cut: boolean } {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (!o || !Array.isArray(o.headers) || !Array.isArray(o.rows)) return { table: null, cut: false };
  const headers = o.headers.slice(0, 200).map((h) => String(h ?? "").slice(0, 120));
  if (headers.length === 0) return { table: null, cut: false };
  const rows: string[][] = [];
  let chars = headers.join("").length;
  let cut = false;
  for (const r of o.rows) {
    if (!Array.isArray(r)) continue;
    const row = headers.map((_, i) => String(r[i] ?? "").slice(0, 500));
    chars += row.reduce((s, c) => s + c.length, 0);
    if (rows.length >= MAX_SAVED_ROWS || chars > MAX_SAVED_CHARS) {
      cut = true;
      break;
    }
    rows.push(row);
  }
  return { table: { headers, rows }, cut };
}

export function readContent(kind: CanvasKind, raw: unknown): Board | DashboardContent {
  if (kind === "whiteboard") return readBoard(raw);
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const { table, cut } = readTable(o.table);
  // Tiles are checked against the columns of the data saved with them, so a tile never names a column that is not there.
  const dashboard = readDashboard(o.dashboard, table ? profileTable(table) : []);
  const from = readSource(o.from);
  return { dashboard, table, tableCut: cut || o.tableCut === true, ...(from ? { from } : {}) };
}
