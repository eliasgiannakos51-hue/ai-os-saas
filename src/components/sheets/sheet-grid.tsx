"use client";

import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type RefObject } from "react";
import { useTranslations } from "next-intl";
import { COL_WIDTH, ROW_HEADER_WIDTH, ROW_HEIGHT, SHEET_COLUMNS, SHEET_ROWS, cellFromName, cellName, columnName, selectionRange, visibleRows, type Cell } from "@/lib/sheets/grid";
import { shown, type CellValue } from "@/lib/sheets/engine";
import { onScreen } from "@/lib/sheets/move";

/**
 * THE CELLS THEMSELVES (the switch "sheets-stage"): ten thousand rows of which the browser holds
 * the thirty in view (lib/sheets/grid.ts visibleRows), columns as wide as what is in them, the
 * first row kept in sight when it is the headings, and every key a spreadsheet answers to. What a
 * press or a key means is told to components/sheets/sheets-stage.tsx, which owns the workbook.
 */
export type GridSelection = { anchor: Cell; focus: Cell };
const one = (at: Cell): GridSelection => ({ anchor: at, focus: at });
const LAST = { row: SHEET_ROWS - 1, col: SHEET_COLUMNS - 1 };

/** As wide as its longest words in the rows that are looked at, between narrow and two and a half. */
function widthsOf(values: Record<string, CellValue>): number[] {
  const most = new Array<number>(SHEET_COLUMNS).fill(0);
  let n = 0;
  for (const [ref, v] of Object.entries(values)) {
    if (++n > 6000) break;
    const at = cellFromName(ref);
    if (at && v !== null) most[at.col] = Math.max(most[at.col], shown(v).length);
  }
  return most.map((chars) => (chars === 0 ? COL_WIDTH : Math.max(72, Math.min(260, Math.round(chars * 7.4) + 20))));
}

/** Somebody else who has this sheet open, and the cell that they are in (components/team/team-sheet.tsx). */
export type OtherHere = { name: string; ref: string };
const NOBODY: readonly OtherHere[] = [];

export function SheetGrid({ name, values, headed, selection, onSelect, touched, others = NOBODY, comma, onClear, onType, onEdit, onUndo, onCopy, onPaste, onFill, gridRef }: {
  name: string;
  values: Record<string, CellValue>;
  headed: boolean;
  selection: GridSelection;
  onSelect: (next: GridSelection) => void;
  /** The cells the last request changed, shown until something else is done. */
  touched: ReadonlySet<string>;
  others?: readonly OtherHere[];
  comma: boolean;
  onClear: () => void;
  /** A character typed over a cell: it replaces what is there. */
  onType: (ch: string) => void;
  onEdit: () => void;
  onUndo: (redo: boolean) => void;
  onCopy: (event: ClipboardEvent, cut: boolean) => void;
  onPaste: (event: ClipboardEvent) => void;
  onFill: () => void;
  gridRef: RefObject<HTMLDivElement | null>;
}) {
  const t = useTranslations("dashboard.sheets");
  const { anchor, focus } = selection, range = selectionRange(anchor, focus), drag = useRef(false), again = useRef(false);
  const [top, setTop] = useState(0), [height, setHeight] = useState(640);
  useEffect(() => {
    const node = gridRef.current;
    if (!node) return;
    // Never more than two screens: a grid that was given no height would draw all ten thousand rows.
    const read = () => setHeight(Math.min(2_400, node.clientHeight || 640));
    read();
    const seen = new ResizeObserver(read);
    seen.observe(node);
    return () => seen.disconnect();
  }, [gridRef]);
  const widths = useMemo(() => widthsOf(values), [values]), starts = useMemo(() => widths.reduce<number[]>((a, w) => [...a, a.at(-1)! + w], [ROW_HEADER_WIDTH]), [widths]);
  const { first, last } = visibleRows(top, height), rows = Array.from({ length: Math.max(0, last - first) }, (_, i) => first + i), across = starts[SHEET_COLUMNS];

  /** What is chosen is brought into view, past the row and the column that stay. */
  function reveal(at: Cell) {
    const node = gridRef.current;
    if (!node) return;
    const y = at.row * ROW_HEIGHT, kept = ROW_HEIGHT * (headed ? 2 : 1), x = starts[at.col] - ROW_HEADER_WIDTH, room = node.clientWidth - ROW_HEADER_WIDTH, now = Math.abs(node.scrollLeft);
    if (y < node.scrollTop + kept - ROW_HEIGHT) node.scrollTop = Math.max(0, y - kept + ROW_HEIGHT); else if (y + ROW_HEIGHT * 2 > node.scrollTop + node.clientHeight) node.scrollTop = y + ROW_HEIGHT * 2 - node.clientHeight;
    const side = x < now ? x : x + widths[at.col] > now + room ? x + widths[at.col] - room : now;
    if (side !== now) node.scrollLeft = getComputedStyle(node).direction === "rtl" ? -side : side;
  }
  function key(e: KeyboardEvent) {
    if (e.target !== e.currentTarget) return;
    const control = e.ctrlKey || e.metaKey, letter = e.key.toLowerCase();
    const move = (down: number, side: number) => {
      e.preventDefault();
      const from = e.shiftKey && e.key !== "Tab" ? focus : anchor, far = control, edge = (n: number, step: number, most: number) => (step === 0 ? n : far ? (step > 0 ? most : 0) : Math.max(0, Math.min(most, n + step)));
      const next = { row: edge(from.row, down, LAST.row), col: edge(from.col, side, LAST.col) };
      onSelect(e.shiftKey && e.key !== "Tab" ? { anchor, focus: next } : { anchor: next, focus: next });
      reveal(next);
    };
    if (control && letter === "z") { e.preventDefault(); return onUndo(e.shiftKey); }
    if (control && letter === "y") { e.preventDefault(); return onUndo(true); }
    if (control && letter === "d") { e.preventDefault(); return onFill(); }
    if (control && letter === "a") { e.preventDefault(); const used = Object.keys(values).map(cellFromName).filter((c): c is Cell => c !== null); return onSelect({ anchor: { row: 0, col: 0 }, focus: { row: Math.max(0, ...used.map((c) => c.row)), col: Math.max(0, ...used.map((c) => c.col)) } }); }
    // In Arabic the next column is on the left.
    const on = getComputedStyle(e.currentTarget).direction === "rtl" ? -1 : 1;
    if (e.key === "ArrowDown") return move(1, 0);
    if (e.key === "ArrowUp") return move(-1, 0);
    if (e.key === "ArrowRight") return move(0, on);
    if (e.key === "ArrowLeft") return move(0, -on);
    if (e.key === "Tab") return move(0, e.shiftKey ? -1 : 1);
    if (e.key === "Home") return move(0, -LAST.col);
    if (e.key === "PageDown") return move(Math.max(1, Math.floor(height / ROW_HEIGHT) - 2), 0);
    if (e.key === "PageUp") return move(-Math.max(1, Math.floor(height / ROW_HEIGHT) - 2), 0);
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); return onClear(); }
    if (e.key === "Enter" || e.key === "F2") { e.preventDefault(); return onEdit(); }
    if (e.key.length === 1 && !control && !e.altKey) { e.preventDefault(); onType(e.key); }
  }

  const theirs = useMemo(() => { const all = new Map<string, string>(); for (const o of others) all.set(o.ref, [all.get(o.ref), o.name].filter(Boolean).join(", ")); return all; }, [others]);
  const head = (row: number, kept: boolean) => (
    <div key={kept ? "kept" : row} className={kept ? "sticky z-20 flex bg-workspace" : "flex"} style={{ height: ROW_HEIGHT, width: across, ...(kept ? { top: ROW_HEIGHT } : {}) }}>
      <button type="button" tabIndex={-1} onClick={() => onSelect({ anchor: { row, col: 0 }, focus: { row, col: LAST.col } })} data-testid={kept ? undefined : "sheets-row-head"} className={`sticky start-0 z-10 shrink-0 sheet-line text-center text-[11px] leading-[28px] tabular-nums ${row >= range.top && row <= range.bottom ? "bg-panel-hover text-foreground" : "bg-panel text-muted"}`} style={{ width: ROW_HEADER_WIDTH }}>{row + 1}</button>
      {widths.map((w, col) => {
        const ref = cellName(row, col), v = values[ref] ?? null, inside = row >= range.top && row <= range.bottom && col >= range.left && col <= range.right, here = row === anchor.row && col === anchor.col, wrong = typeof v === "string" && /^#[A-Z/0!?]+[!?A]$/.test(v);
        return (
          <span
            key={col}
            role="gridcell"
            aria-selected={inside}
            data-testid={kept ? "sheets-kept-cell" : "sheets-cell"}
            data-cell={ref}
            data-touched={touched.has(ref) || undefined}
            data-other={theirs.get(ref)}
            onPointerDown={(e) => { drag.current = e.pointerType === "mouse"; again.current = e.pointerType !== "mouse" && here && anchor === focus; onSelect(e.shiftKey ? { anchor, focus: { row, col } } : one({ row, col })); }}
            // On a phone a second touch of the chosen cell is what writes in it.
            onClick={() => { if (again.current) onEdit(); }}
            onPointerEnter={() => { if (drag.current) onSelect({ anchor, focus: { row, col } }); }}
            onDoubleClick={onEdit}
            className={`shrink-0 truncate sheet-line px-2 text-[13px] leading-[28px] ${typeof v === "number" ? "text-end tabular-nums" : ""} ${wrong ? "text-warning" : "text-foreground"} ${headed && row === 0 ? "font-semibold" : ""} ${here ? "bg-foreground/15 ring-1 ring-inset ring-foreground" : inside ? "bg-foreground/15" : touched.has(ref) ? "bg-success/15" : ""} ${theirs.has(ref) ? "outline outline-2 outline-dashed -outline-offset-2 outline-muted" : ""}`}
            style={{ width: w }}
          >
            {onScreen(v, comma, shown)}
          </span>
        );
      })}
    </div>
  );

  return (
    <div
      ref={gridRef}
      tabIndex={0}
      role="grid"
      aria-label={name}
      aria-rowcount={SHEET_ROWS}
      aria-colcount={SHEET_COLUMNS}
      onKeyDown={key}
      onCopy={(e) => onCopy(e, false)}
      onCut={(e) => onCopy(e, true)}
      onPaste={onPaste}
      onScroll={(e) => setTop((e.target as HTMLDivElement).scrollTop)}
      onPointerUp={() => { drag.current = false; }}
      onPointerLeave={() => { drag.current = false; }}
      data-testid="sheets-grid"
      data-rows={SHEET_ROWS}
      data-columns={SHEET_COLUMNS}
      className="isolate h-full min-h-[18rem] select-none overflow-auto overscroll-contain rounded-item bg-workspace outline-none"
    >
      <div className="relative" style={{ width: across }}>
        <div className="sticky top-0 z-30 flex bg-panel" style={{ width: across }}>
          <span className="sticky start-0 z-10 shrink-0 sheet-line bg-panel" style={{ width: ROW_HEADER_WIDTH, height: ROW_HEIGHT }} />
          {widths.map((w, col) => (
            <button key={col} type="button" tabIndex={-1} onClick={() => onSelect({ anchor: { row: 0, col }, focus: { row: LAST.row, col } })} data-testid="sheets-column-head" className={`shrink-0 sheet-line text-center text-[11px] font-medium leading-[28px] ${col >= range.left && col <= range.right ? "bg-panel-hover text-foreground" : "text-muted"}`} style={{ width: w, height: ROW_HEIGHT }}>{columnName(col)}</button>
          ))}
        </div>
        {/* Who is in which cell, over it; under it in the first row, where over it is the head. */}
        {[...theirs].flatMap(([ref, who]) => { const c = cellFromName(ref); return c ? [<span key={ref} dir="auto" data-testid="sheets-other" className="pointer-events-none absolute z-[5] max-w-[10rem] truncate rounded-item bg-foreground px-1 text-[10px] leading-[14px] text-background" style={{ insetInlineStart: starts[c.col], top: c.row === 0 ? 2 * ROW_HEIGHT : (c.row + 1) * ROW_HEIGHT - 14 }}>{who}</span>] : []; })}
        {headed && first > 0 && head(0, true)}
        <div style={{ height: Math.max(0, (first - (headed && first > 0 ? 1 : 0)) * ROW_HEIGHT) }} />
        {rows.map((row) => head(row, false))}
        <div style={{ height: Math.max(0, (SHEET_ROWS - last) * ROW_HEIGHT) }} />
        {/* The corner that makes the selection bigger. It is for a pointer alone; the keyboard has Shift and the arrows. */}
        <span
          aria-hidden="true"
          title={t("extend")}
          data-cell-handle={cellName(range.bottom, range.right)}
          data-testid="sheets-handle"
          onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = true; }}
          onPointerMove={(e) => {
            if (!drag.current) return;
            const at = cellFromName(document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-cell]")?.getAttribute("data-cell") ?? "");
            if (at) onSelect({ anchor, focus: at });
          }}
          onPointerUp={() => { drag.current = false; }}
          onPointerCancel={() => { drag.current = false; }}
          className="absolute z-10 h-3.5 w-3.5 cursor-crosshair rounded-item border border-workspace bg-foreground"
          style={{ insetInlineStart: Math.min(across - 10, starts[range.right + 1] - 7), top: ROW_HEIGHT + Math.min(SHEET_ROWS, range.bottom + 1) * ROW_HEIGHT - 7, touchAction: "none" }}
        />
      </div>
    </div>
  );
}
