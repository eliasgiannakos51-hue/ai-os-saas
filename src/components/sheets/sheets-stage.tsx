"use client";

import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type ReactNode, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { tie } from "@/lib/origin/carry";
import { useLocale, useTranslations } from "next-intl";
import { ArrowDownAZ, ArrowDownToLine, ArrowUpAZ, BetweenHorizontalStart, BetweenVerticalStart, ChartColumn, ChartPie, ClipboardPaste, Columns3, Copy, Download, FileText, FolderOpen, Plus, Presentation, Redo2, Rows3, Share2, Table2, Trash2, Type, Undo2 } from "lucide-react";
import { ToolShell, ChosenBox, type ShellTurn } from "@/components/shell/tool-shell";
import { ShellHistoryColumn } from "@/components/shell/shell-history-column";
import { MoreMenu } from "@/components/shell/more-menu";
import { VersionsMenu } from "@/components/shell/versions-menu";
import { ACTION, OPTION } from "@/components/shell/tool-shell-styles";
import { useEditorShell } from "@/components/shell/editor-shell-context";
import type { ChatComposerHandle } from "@/components/chat/chat-composer";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useToast } from "@/components/toast/toast-context";
import { useCredits } from "@/components/credits/credits-context";
import { CostEstimateHint } from "@/components/credits/cost-estimate";
import { useCostEstimate } from "@/components/credits/use-cost-estimate";
import { SheetGrid, type GridSelection, type OtherHere } from "@/components/sheets/sheet-grid";
import { FormulaSays, SelectionSums, SheetChart } from "@/components/sheets/sheet-side";
import { ClientLinkMenu } from "@/components/client-link/client-link-menu";
import { useWorkbook, type Workbook } from "@/components/sheets/use-workbook";
import { useOpenRecord } from "@/lib/use-open-record";
import { WorkController, stopWork } from "@/lib/work/client";
import { downloadCSV, toCSV } from "@/lib/download/table-csv";
import { useFormatRelativeTime } from "@/lib/use-relative-time";
import { evaluateBook, shown, type CellValue, type SheetData } from "@/lib/sheets/engine";
import { buildXlsx, hasHeaderRow, sheetRows } from "@/lib/sheets/xlsx";
import { cellName, selectionRange, selectionSize, type Cell } from "@/lib/sheets/grid";
import { chartOf, chartsForFile, endsInTotal, readExtras, sheetsSeen, tableAround, withExtras, type Extras, type KeptChart } from "@/lib/sheets/extras";
import { wentTo } from "@/lib/team/sheet";
import { onScreen, readDelimited, reshape, reshapeRange, shiftFormula, sorted, typed, writeTabbed, writesComma, type Axis } from "@/lib/sheets/move";
import { MAX_SHEETS_PER_BOOK, titleOf, type Books } from "@/lib/sheets/saved";

/**
 * SHEETS, WHOLE (docs/QUEUE.md SH1, the owner's «28. SHEETS», parts 5 to 8; the switch
 * "sheets-stage"; components/sheets/sheets-shell.tsx is the page before it). A spreadsheet with
 * what one is expected to have: every change taken back, earlier versions, rows and columns put
 * in and taken out with the formulas following, copy and paste with Excel, an Excel file opened
 * with its formulas alive, charts drawn from the cells, and any formula said in plain words.
 *
 * What costs is asked for in words, in the one field; everything else is worked out here and free.
 */
const ACCEPT = ".xlsx,.csv,.tsv,.txt";
const AT = (row: number, col: number): GridSelection => { const at = { row, col }; return { anchor: at, focus: at }; };
type Copied = { text: string; cells: string[][]; row: number; col: number };

/** One cell of any tab as one number, which is how the others are told where somebody is (src/app/api/team/thing/route.ts). */
export const placeOf = (tab: number, at: Cell): number => (tab * 10_000 + at.row) * 26 + at.col;
const cellAt = (place: number): { tab: number; row: number; col: number } => ({ tab: Math.floor(place / 260_000), row: Math.floor(place / 26) % 10_000, col: place % 26 });

/** What is different when a team writes it (components/team/team-sheet.tsx). */
export type SheetTeam = {
  /** Said where the saving is said. */
  status: string;
  /** Who else is here, and who changed what. */
  head: ReactNode;
  here: readonly { name: string; place: number }[];
  at: (place: number) => void;
  /** Called with the book before and after what the others did came onto the page. */
  moved: RefObject<((was: Books, now: Books) => void) | null>;
  back: () => void;
};

export function SheetsStage({ openId, link = false }: { openId: string | null; link?: boolean }) {
  const tOld = useTranslations("dashboard.sheets"), router = useRouter();
  const book = useWorkbook((books) => readExtras(books).title || titleOf(seenOnly(books), tOld("work.title")), (item) => router.push(`/dashboard/team?item=${item}&write=1`));
  return <SheetsPage book={book} openId={openId} link={link} />;
}

export function SheetsPage({ book, openId, link = false, team = null }: { book: Workbook; openId: string | null; link?: boolean; team?: SheetTeam | null }) {
  const t = useTranslations("dashboard.sheets.stage"), tOld = useTranslations("dashboard.sheets"), tNames = useTranslations("dashboard.tools.names"), tShell = useTranslations("dashboard.toolShell");
  const locale = useLocale(), editor = useEditorShell(), router = useRouter(), { addToast } = useToast(), { refresh } = useCredits(), relative = useFormatRelativeTime();
  const comma = useMemo(() => writesComma(locale), [locale]);
  const { books, change } = book;
  const [open, setOpen] = useState(team !== null), [active, setActive] = useState(1), [selection, setSelection] = useState<GridSelection>(AT(0, 0)), [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [turns, setTurns] = useState<ShellTurn[]>([]), [busy, setBusy] = useState<"words" | "file" | "send" | null>(null), [length, setLength] = useState(0), [naming, setNaming] = useState<"book" | "tab" | null>(null), [historyOpen, setHistoryOpen] = useState(false);
  const grid = useRef<HTMLDivElement>(null), formula = useRef<HTMLInputElement>(null), picker = useRef<HTMLInputElement>(null), composer = useRef<ChatComposerHandle>(null), abort = useRef<AbortController | null>(null), copied = useRef<Copied | null>(null);

  const seen = useMemo(() => sheetsSeen(books), [books]), extras = useMemo(() => readExtras(books), [books]), at = seen.includes(active) ? active : (seen[0] ?? 1);
  const named = (n: number) => extras.names[n] ?? tOld("sheet.tab", { n });
  const every = useMemo(() => { const all = evaluateBook(seen.map((n) => ({ name: extras.names[n] ?? tOld("sheet.tab", { n }), data: books[n] ?? {} }))); return new Map(seen.map((n, i) => [n, all[i]])); }, [books, seen, extras.names, tOld]);
  const data: SheetData = books[at] ?? {}, values: Record<string, CellValue> = every.get(at) ?? {}, headed = useMemo(() => hasHeaderRow(data), [data]);
  const { anchor, focus } = selection, range = selectionRange(anchor, focus), many = selectionSize(anchor, focus) > 1, here = cellName(anchor.row, anchor.col), raw = data[here] ?? "", chosen = many ? `${cellName(range.top, range.left)}:${cellName(range.bottom, range.right)}` : here;
  const charts = extras.charts.filter((c) => c.sheet === at), full = Object.keys(data).length > 0, title = extras.title || titleOf(seenOnly(books), tOld("work.title"));
  const price = useCostEstimate("sheetBuild", { inputChars: 12_000 + length + JSON.stringify(data).length });

  const [draft, setDraft] = useState(""), typing = useRef(false);
  const written = (v: string) => (comma && !v.startsWith("=") && /^-?\d+\.\d+%?$/.test(v) ? v.replace(".", ",") : v);
  // What the bar shows is the cell that is chosen, whatever changed it; while somebody writes in it, what they write.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `written` only depends on the language
  useEffect(() => { if (!typing.current) setDraft(written(raw)); }, [here, raw, at]);

  const select = (next: GridSelection) => { chose.current = true; setSelection(next); if (touched.size > 0) setTouched(new Set()); };
  const put = (cells: SheetData, said = "") => change((all) => {
    const next = { ...(all[at] ?? {}) };
    for (const [ref, v] of Object.entries(cells)) if (v === "") delete next[ref]; else next[ref] = v;
    return { ...all, [at]: next };
  }, said);
  const keep = (make: (e: Extras) => Extras) => change((all) => withExtras(all, make(readExtras(all))));
  function commit(down: boolean) {
    const v = typed(draft, comma), wrote = typing.current;
    typing.current = false;
    // Only who wrote in the bar writes in the cell: with others here, what it shows may be from a moment ago.
    if (v !== raw && (wrote || !team)) put({ [here]: v }); else setDraft(written(raw));
    if (down) { setSelection(AT(Math.min(anchor.row + 1, 9_999), anchor.col)); grid.current?.focus(); }
  }

  // -- with others: where each is, and the cell that one is in goes with its row when somebody puts one in above it --
  const others = useMemo<OtherHere[]>(() => (team?.here ?? []).flatMap((h) => { if (h.place < 0) return []; const c = cellAt(h.place); return c.tab === at ? [{ name: h.name, ref: cellName(c.row, c.col) }] : []; }), [team?.here, at]);
  // Nobody is anywhere until they have chosen a cell: everybody opens it at A1.
  const tell = team?.at, chose = useRef(false);
  useEffect(() => { if (chose.current) tell?.(placeOf(at, { row: anchor.row, col: anchor.col })); }, [tell, at, anchor.row, anchor.col]);
  useEffect(() => {
    if (!team) return;
    team.moved.current = (was, now) => {
      if (!was[at] || !now[at]) return;
      const row = wentTo(was[at], now[at], "row"), col = wentTo(was[at], now[at], "col"), to = (c: Cell): Cell => { const y = row(c.row + 1), x = col(c.col + 1); return { row: y > 0 ? Math.min(9_999, y - 1) : c.row, col: x > 0 ? Math.min(25, x - 1) : c.col }; };
      setSelection((s) => { const next = { anchor: to(s.anchor), focus: to(s.focus) }; return next.anchor.row === s.anchor.row && next.anchor.col === s.anchor.col && next.focus.row === s.focus.row && next.focus.col === s.focus.col ? s : next; });
    };
    return () => { team.moved.current = null; };
  }, [team, at]);

  // -- the table: what is done to the cells that are chosen --
  const used = { row: Math.max(0, ...Object.keys(data).map((r) => Number(/\d+$/.exec(r)?.[0] ?? 1) - 1)) };
  // A whole column or row chosen by its head is as long as what is in it.
  const inside = { top: range.top, bottom: Math.min(range.bottom, Math.max(range.top, used.row)), left: range.left, right: range.right };
  function clear() {
    const out: SheetData = {};
    for (let r = inside.top; r <= inside.bottom; r++) for (let c = inside.left; c <= inside.right; c++) out[cellName(r, c)] = "";
    put(out);
  }
  function fill() {
    const out: SheetData = {}, from = many ? range.top : Math.max(0, range.top - 1), to = many && range.bottom > range.top ? range.bottom : range.top;
    for (let c = range.left; c <= range.right; c++) { const v = data[cellName(from, c)] ?? ""; for (let r = from + 1; r <= Math.min(to, 9_999); r++) out[cellName(r, c)] = shiftFormula(v, r - from, 0); }
    if (Object.keys(out).length > 0) put(out);
  }
  const taken = () => Array.from({ length: inside.bottom - inside.top + 1 }, (_, r) => Array.from({ length: inside.right - inside.left + 1 }, (_, c) => cellName(inside.top + r, inside.left + c)));
  function take(): string {
    const refs = taken(), text = writeTabbed(refs.map((r) => r.map((ref) => onScreen(values[ref] ?? null, comma, shown))));
    copied.current = { text, cells: refs.map((r) => r.map((ref) => data[ref] ?? "")), row: inside.top, col: inside.left };
    return text;
  }
  function drop(text: string) {
    // What was copied here is pasted with its formulas, which follow; anything else, as it was written.
    const own = copied.current && copied.current.text.replace(/\r/g, "") === text.replace(/\r/g, "").replace(/\n$/, "") ? copied.current : null;
    const rows = own ? own.cells : readDelimited(text, "\t").map((r) => r.map((v) => typed(v, comma))), out: SheetData = {}, alone = rows.length === 1 && rows[0]?.length === 1 && many;
    if (rows.length === 0) return;
    const write = (r: number, c: number, v: string, fr: number, fc: number) => { if (r < 10_000 && c < 26) out[cellName(r, c)] = own ? shiftFormula(v, r - (own.row + fr), c - (own.col + fc)) : v; };
    if (alone) for (let r = inside.top; r <= Math.min(range.bottom, 9_999); r++) for (let c = range.left; c <= range.right; c++) write(r, c, rows[0][0], 0, 0);
    else rows.forEach((row, r) => row.forEach((v, c) => write(range.top + r, range.left + c, v, r, c)));
    put(out);
    if (!alone) setSelection({ anchor: { row: range.top, col: range.left }, focus: { row: Math.min(9_999, range.top + rows.length - 1), col: Math.min(25, range.left + Math.max(...rows.map((r) => r.length)) - 1) } });
  }
  function onCopy(e: ClipboardEvent, cut: boolean) { e.preventDefault(); e.clipboardData.setData("text/plain", take()); if (cut) clear(); }
  function onPaste(e: ClipboardEvent) { const text = e.clipboardData.getData("text/plain"); if (text) { e.preventDefault(); drop(text); } }
  async function copyByHand() { try { await navigator.clipboard.writeText(take()); addToast(t("copied")); } catch { addToast(t("noClipboard"), "error"); } }
  async function pasteByHand() { try { drop(await navigator.clipboard.readText()); } catch { if (copied.current) drop(copied.current.text); else addToast(t("noClipboard"), "error"); } }
  function resize(axis: Axis, out: boolean) {
    const from = (axis === "row" ? range.top : range.left) + 1, n = (axis === "row" ? inside.bottom - range.top : range.right - range.left) + 1;
    change((all) => {
      const was = readExtras(all), cells = { ...all };
      delete cells[1000];
      const next = reshape(cells, at, named, axis, from, out ? -n : n);
      const follow = (r: string) => reshapeRange(r, axis, from, out ? -n : n);
      return withExtras(next, { ...was, charts: was.charts.flatMap((c) => { if (c.sheet !== at) return [c]; const names = follow(c.categories), nums = follow(c.series[0].values); return names && nums ? [{ ...c, categories: names, series: [{ ...c.series[0], values: nums }] }] : []; }) });
    });
  }
  function sort(up: boolean) {
    const box = many && range.bottom > range.top ? inside : tableAround(anchor, values), top = headed && box.top === 0 ? 1 : box.top;
    let bottom = box.bottom;
    while (bottom > top && Array.from({ length: box.right - box.left + 1 }, (_, i) => endsInTotal(top, bottom, box.left + i, values)).some(Boolean)) bottom--;
    if (bottom > top) put(sorted(data, values, { top: top + 1, bottom: bottom + 1, left: box.left + 1, right: box.right + 1 }, anchor.col + 1, up, locale));
  }
  function addChart() {
    const box = many && range.bottom > range.top ? inside : tableAround(anchor, values), chart = chartOf(box, values, crypto.randomUUID(), at);
    if (!chart) { addToast(t("noChart"), "error"); return; }
    keep((e) => ({ ...e, charts: [...e.charts, chart] }));
    requestAnimationFrame(() => document.querySelector('[data-testid="sheets-charts"]')?.lastElementChild?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  }

  // -- the tabs --
  const goTo = (n: number) => { setActive(n); setSelection(AT(0, 0)); setTouched(new Set()); };
  function addTab() { if (seen.length >= MAX_SHEETS_PER_BOOK - 1) return; const n = Math.max(0, ...seen) + 1; change((all) => ({ ...all, [n]: {} })); goTo(n); }
  function removeTab() { const next = seen.find((n) => n !== at); if (next === undefined) return; change((all) => { const rest = { ...all }, was = readExtras(all); delete rest[at]; return withExtras(rest, was); }); goTo(next); }

  // -- a request in words --
  async function send(text: string) {
    const said = text.trim();
    if (!said || busy) return;
    if (naming) {
      const name = said.replace(/[[\]:*?/\\]/g, " ").trim(), what = naming;
      setNaming(null);
      if (what === "book") keep((e) => ({ ...e, title: said.slice(0, 120) }));
      else if (seen.some((n) => n !== at && named(n).toLowerCase() === name.toLowerCase())) addToast(t("sameName"), "error");
      else if (name) change((all) => renamed(all, at, named(at), name.slice(0, 31)));
      return;
    }
    setOpen(true);
    const n = turns.length;
    setTurns((all) => [...all, { id: `u${n}`, role: "user", text: said }]);
    setBusy("words");
    const controller = new WorkController();
    abort.current = controller;
    let reply = tOld("errors.failed"), changed = 0;
    try {
      const others = seen.filter((x) => x !== at).map((x) => ({ name: named(x), head: sheetRows(books[x] ?? {})[0]?.map((v) => v ?? "").join(" | ") ?? "", rows: sheetRows(books[x] ?? {}).length }));
      const res = await fetch("/api/sheets/build", { method: "POST", headers: controller.headers({ "Content-Type": "application/json" }), signal: controller.signal, body: JSON.stringify({ said, sheet: data, selected: many ? chosen : here, locale, others }) });
      const out = (await res.json().catch(() => null)) as { ok?: boolean; code?: string; reply?: string; cells?: SheetData; title?: string; charts?: KeptChart[] } | null;
      if (res.ok && out?.ok && out.cells) {
        const cells = out.cells, more = (out.charts ?? []).map((c) => ({ ...c, sheet: at, id: crypto.randomUUID() }));
        changed = Object.entries(cells).filter(([ref, v]) => (data[ref] ?? "") !== v).length + more.length;
        change((all) => {
          const next = { ...(all[at] ?? {}) };
          for (const [ref, v] of Object.entries(cells)) if (v === "") delete next[ref]; else next[ref] = v;
          const e = readExtras(all);
          return withExtras({ ...all, [at]: next }, { ...e, title: e.title || out.title || "", charts: [...e.charts, ...more] });
        }, said);
        setTouched(new Set(Object.keys(cells)));
        reply = out.reply || tOld("done", { count: Object.keys(cells).length });
      } else {
        const code = out?.code ?? "";
        reply = code === "insufficient_credits" ? tOld("errors.credits") : code === "stopped" ? tOld("errors.stopped") : res.status === 429 ? tOld("errors.busy") : tOld("errors.failed");
      }
    } catch { reply = controller.signal.aborted ? tOld("errors.stopped") : tOld("errors.failed"); }
    finally { setBusy(null); abort.current = null; void refresh(); }
    setTurns((all) => [...all, { id: `t${n}`, role: "tool", text: reply, extra: changed > 0 && full ? <button type="button" onClick={() => book.undo()} className={OPTION} data-testid="sheets-turn-undo"><Undo2 className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden="true" />{t("undo")}</button> : undefined }]);
  }

  // -- files in, files out --
  const start = (next: Books) => { setActive(sheetsSeen(next)[0] ?? 1); setSelection(AT(0, 0)); setTouched(new Set()); setTurns([]); setNaming(null); setOpen(true); };
  async function openFile(files: File[]) {
    const file = files[0];
    if (!file || busy) return;
    setBusy("file");
    try {
      await book.save();
      const form = new FormData();
      form.append("file", file); form.append("locale", locale);
      const res = await fetch("/api/sheets/open", { method: "POST", body: form }), d = (await res.json().catch(() => null)) as { ok?: boolean; code?: string; books?: Books; kept?: number; cut?: boolean } | null;
      if (!d?.ok || !d.books) { addToast(d?.code === "too_large" ? t("fileLarge") : d?.code === "empty" ? t("fileEmpty") : t("fileUnread"), "error"); return; }
      book.load(d.books, { id: null, keep: true });
      start(d.books);
      const notes = [d.kept ? t("kept", { count: d.kept }) : "", d.cut ? t("cut") : ""].filter(Boolean);
      if (notes.length > 0) setTurns([{ id: "file", role: "tool", text: notes.join(" ") }]);
    } catch { addToast(t("fileUnread"), "error"); }
    finally { setBusy(null); if (picker.current) picker.current.value = ""; }
  }
  const fileName = () => title.replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 80) || tNames("sheets");
  const csvOf = () => { const rows = sheetRows(data); return toCSV((rows[0] ?? []).map((v) => (v === null ? "" : String(v))), rows.slice(1)); };
  function download() {
    const blob = new Blob([buildXlsx(seen.map((n) => ({ name: named(n), data: books[n] ?? {}, charts: chartsForFile(extras.charts, n) }))) as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = `${fileName()}.xlsx`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }
  /** The sheet that is open, as a file of Analyze: to ask its numbers there, or for Slides to draw its chart from. */
  async function sendOn(to: "analyze" | "slides") {
    if (busy) return;
    setBusy("send");
    try {
      const form = new FormData();
      form.append("file", new File([csvOf()], `${fileName()}.csv`, { type: "text/csv" })); form.append("title", title);
      const res = await fetch("/api/data-analysis/upload", { method: "POST", body: form }), d = (await res.json().catch(() => null)) as { id?: string } | null;
      if (!res.ok || !d?.id) { addToast(t("sendFailed"), "error"); return; }
      await book.save();
      if (book.id) tie({ kind: "analysis", id: d.id }, { kind: "sheets", id: book.id });
      router.push(to === "slides" ? `/dashboard/presentations?data=${d.id}` : `/dashboard/data-analysis?id=${d.id}`);
    } catch { addToast(t("sendFailed"), "error"); }
    finally { setBusy(null); }
  }

  async function openSaved(id: string) { const next = await book.open(id); if (next) start(next); else addToast(t("notOpened"), "error"); }
  useOpenRecord(openId, (id) => openSaved(id));
  async function fresh(show: boolean) { await book.fresh(); start({ 1: {} }); setOpen(show); if (show) requestAnimationFrame(() => grid.current?.focus()); }

  const icon = "h-4 w-4", tool = `${ACTION} disabled:opacity-40`;
  const bar = (
    <div className="flex shrink-0 flex-wrap items-center gap-x-1 gap-y-1.5" data-testid="sheets-bar">
      <div className="flex min-w-[14rem] flex-1 items-center gap-2 rounded-item bg-panel px-2 max-sm:basis-full" data-testid="sheets-formula-bar">
        <span data-testid="sheets-selection" dir="ltr" className="min-w-[3.5rem] shrink-0 text-center text-xs tabular-nums text-muted">{chosen}</span>
        <input
          ref={formula}
          dir="auto"
          value={draft}
          placeholder={tOld("formula.empty")}
          aria-label={tOld("formula.label")}
          data-testid="sheets-formula-value"
          onChange={(e) => { typing.current = true; setDraft(e.target.value); }}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); commit(true); }
            else if (e.key === "Tab") { e.preventDefault(); commit(false); setSelection(AT(anchor.row, Math.min(25, anchor.col + 1))); grid.current?.focus(); }
            else if (e.key === "Escape") { e.preventDefault(); typing.current = false; setDraft(written(raw)); grid.current?.focus(); }
          }}
          onBlur={() => commit(false)}
          className="min-h-[44px] min-w-0 flex-1 bg-transparent font-mono text-[13px] text-foreground outline-none placeholder:text-muted"
        />
      </div>
      <div className="flex items-center" role="group" aria-label={t("tools")}>
        <button type="button" disabled={!book.canUndo} onClick={() => book.undo()} aria-label={t("undo")} title={t("undo")} data-testid="sheets-undo" className={tool}><Undo2 className={`${icon} rtl:-scale-x-100`} aria-hidden="true" /></button>
        <button type="button" disabled={!book.canRedo} onClick={() => book.undo(true)} aria-label={t("redo")} title={t("redo")} data-testid="sheets-redo" className={tool}><Redo2 className={`${icon} rtl:-scale-x-100`} aria-hidden="true" /></button>
        <button type="button" disabled={!full} onClick={addChart} aria-label={t("addChart")} title={t("addChart")} data-testid="sheets-chart-add" className={tool}><ChartColumn className={icon} aria-hidden="true" /></button>
        <MoreMenu
          label={t("cells")}
          backLabel={tShell("editor.more")}
          testId="sheets-cells"
          icon={<Table2 className={icon} aria-hidden="true" />}
          items={[
            { id: "row", label: t("addRow"), icon: <BetweenHorizontalStart className={icon} aria-hidden="true" />, onSelect: () => resize("row", false), testId: "sheets-row-add" },
            { id: "col", label: t("addColumn"), icon: <BetweenVerticalStart className={icon} aria-hidden="true" />, onSelect: () => resize("col", false), testId: "sheets-column-add" },
            { id: "row-out", label: t("removeRow"), icon: <Rows3 className={icon} aria-hidden="true" />, onSelect: () => resize("row", true), testId: "sheets-row-remove" },
            { id: "col-out", label: t("removeColumn"), icon: <Columns3 className={icon} aria-hidden="true" />, onSelect: () => resize("col", true), testId: "sheets-column-remove" },
            { id: "up", label: t("sortUp"), icon: <ArrowDownAZ className={icon} aria-hidden="true" />, onSelect: () => sort(true), disabled: !full, testId: "sheets-sort-up" },
            { id: "down", label: t("sortDown"), icon: <ArrowUpAZ className={icon} aria-hidden="true" />, onSelect: () => sort(false), disabled: !full, testId: "sheets-sort-down" },
            { id: "fill", label: t("fill"), icon: <ArrowDownToLine className={icon} aria-hidden="true" />, onSelect: fill, disabled: !full, testId: "sheets-fill" },
            { id: "copy", label: t("copy"), icon: <Copy className={icon} aria-hidden="true" />, onSelect: () => void copyByHand(), testId: "sheets-copy" },
            { id: "paste", label: t("paste"), icon: <ClipboardPaste className={icon} aria-hidden="true" />, onSelect: () => void pasteByHand(), testId: "sheets-paste" },
          ]}
        />
      </div>
    </div>
  );
  const tabs = (
    <div data-testid="sheets-tabs" className="flex min-w-0 items-center gap-1 overflow-x-auto">
      {seen.map((n) => <button key={n} type="button" aria-pressed={n === at} onClick={() => goTo(n)} data-testid="sheets-tab" className={`min-h-[44px] max-w-[12rem] shrink-0 truncate rounded-item px-3 text-xs ${n === at ? "bg-panel text-foreground" : "text-muted hover:bg-panel-hover hover:text-foreground"}`}>{named(n)}</button>)}
      <button type="button" onClick={addTab} aria-label={tOld("sheet.add")} title={tOld("sheet.add")} data-testid="sheets-add" className={ACTION}><Plus className={icon} aria-hidden="true" /></button>
    </div>
  );
  const says = !many && raw.startsWith("="), sums = many;
  const panel = says || sums || charts.length > 0 ? (
    <>
      {sums && <SelectionSums box={{ top: inside.top + 1, bottom: inside.bottom + 1, left: inside.left + 1, right: inside.right + 1 }} values={values} />}
      {says && <FormulaSays formula={raw} data={data} values={values} value={values[here] ?? null} comma={comma} />}
      {charts.length > 0 && <div data-testid="sheets-charts" className="flex flex-col gap-3">{charts.map((c) => <SheetChart key={c.id} chart={c} values={values} onKind={(kind) => keep((e) => ({ ...e, charts: e.charts.map((x) => (x.id === c.id ? { ...x, kind } : x)) }))} onRemove={() => keep((e) => ({ ...e, charts: e.charts.filter((x) => x.id !== c.id) }))} />)}</div>}
    </>
  ) : null;
  const status = team ? team.status : book.state === "saving" ? tOld("saved.saving") : book.state === "saved" ? tOld("saved.saved") : book.state === "failed" ? tOld("saved.failed") : null;
  const primary = { label: tOld("download"), icon: <Download className={icon} aria-hidden="true" />, onClick: download, disabled: !full };
  const work = open ? {
    title, status, primary, panel,
    actions: (
      <>
        {!team && link && book.id && full && <ClientLinkMenu kind="sheet" id={book.id} before={book.save} disabled={busy !== null} />}
        {!team && book.id && <VersionsMenu tool="sheets" id={book.id} before={book.save} onRestored={(content) => { if (book.id) { book.load(content as Books, { id: book.id, keep: false }); goTo(sheetsSeen(content as Books)[0] ?? 1); } }} disabled={busy !== null} />}
        <MoreMenu label={t("sendTo")} backLabel={tShell("editor.more")} testId="sheets-send" icon={<Share2 className={icon} aria-hidden="true" />} items={[
          { id: "analyze", label: t("toAnalyze"), icon: <ChartPie className={icon} aria-hidden="true" />, onSelect: () => void sendOn("analyze"), disabled: !full || busy !== null, testId: "sheets-to-analyze" },
          { id: "slides", label: t("toSlides"), icon: <Presentation className={icon} aria-hidden="true" />, onSelect: () => void sendOn("slides"), disabled: !full || busy !== null, testId: "sheets-to-slides" },
        ]} />
        <MoreMenu label={tShell("editor.more")} backLabel={tShell("editor.more")} testId="sheets-more" items={[
          { id: "name", label: t("rename"), icon: <Type className={icon} aria-hidden="true" />, onSelect: () => { setNaming("book"); composer.current?.focus(); }, testId: "sheets-rename" },
          { id: "tab", label: t("renameTab"), icon: <Type className={icon} aria-hidden="true" />, onSelect: () => { setNaming("tab"); composer.current?.focus(); }, testId: "sheets-rename-tab" },
          { id: "tab-out", label: t("removeTab"), icon: <Trash2 className={icon} aria-hidden="true" />, onSelect: removeTab, disabled: seen.length < 2, testId: "sheets-remove-tab" },
          ...(team ? [] : [{ id: "file", label: t("openFile"), icon: <FolderOpen className={icon} aria-hidden="true" />, onSelect: () => picker.current?.click(), testId: "sheets-open-file" }]),
          { id: "csv", label: tOld("csv"), icon: <FileText className={icon} aria-hidden="true" />, onSelect: () => downloadCSV(`${fileName()}.csv`, `\uFEFF${csvOf()}`), disabled: !full, testId: "sheets-download-csv" },
        ]} />
        {!editor && <button type="button" disabled={!full} onClick={download} className={OPTION} data-testid="sheets-download">{primary.icon}{primary.label}</button>}
      </>
    ),
    body: (
      <div className="flex min-h-0 w-full flex-1 flex-col gap-2" data-testid="sheets-stage">
        {team?.head}
        {bar}
        {/* A height of its own: the stage around it is as tall as what it holds, and the grid draws the rows it has room for. */}
        <div className="h-[46dvh] lg:h-[max(18rem,calc(100dvh-25rem))]">
          <SheetGrid
            name={title} values={values} headed={headed} selection={selection} onSelect={select} touched={touched} others={others} comma={comma} gridRef={grid}
            onClear={clear} onFill={fill} onUndo={(redo) => book.undo(redo)} onCopy={onCopy} onPaste={onPaste}
            onType={(ch) => { typing.current = true; setDraft(ch); formula.current?.focus(); }}
            onEdit={() => { formula.current?.focus(); const end = formula.current?.value.length ?? 0; formula.current?.setSelectionRange(end, end); }}
          />
        </div>
        <div className="flex min-w-0 shrink-0 items-center gap-3">
          {tabs}
          {/* The bar above says it in the other layout. */}
          {!editor && status && <span role="status" data-testid="sheets-save-state" className={`ms-auto shrink-0 text-xs ${book.state === "failed" ? "text-warning" : "text-muted"}`}>{status}</span>}
        </div>
        {!editor && panel && <div className="flex flex-col gap-4">{panel}</div>}
      </div>
    ),
  } : null;

  return (
    <>
      <input ref={picker} type="file" hidden accept={ACCEPT} onChange={(e) => void openFile([...(e.target.files ?? [])])} data-testid="sheets-file" />
      <ToolShell
        ref={composer}
        name={tNames("sheets")}
        turns={turns}
        working={busy === "file" ? <span className="inline-flex items-center gap-2 text-sm text-muted"><ThinkingIndicator size="sm" />{t("opening")}</span> : null}
        placeholder={naming === "book" ? t("namePlaceholder") : naming === "tab" ? t("tabPlaceholder") : tOld("placeholder")}
        sending={busy === "words"}
        holdSend={busy === "file"}
        onSend={(text) => void send(text)}
        onStop={() => stopWork(abort.current)}
        onLengthChange={setLength}
        attach={team ? undefined : { accept: ACCEPT, label: t("openFile"), onFiles: (files) => void openFile(files) }}
        options={open ? [] : [
          <button key="file" type="button" disabled={busy !== null} onClick={() => picker.current?.click()} className={OPTION} data-testid="sheets-open"><FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />{t("openFile")}</button>,
          <button key="new" type="button" disabled={busy !== null} onClick={() => void fresh(true)} className={OPTION} data-testid="sheets-new"><Plus className="h-3.5 w-3.5" aria-hidden="true" />{t("blank")}</button>,
        ]}
        empty={{ heading: tOld("empty.heading"), why: tOld("empty.why"), examples: [{ key: "budget", label: tOld("empty.examples.budget") }, { key: "stock", label: tOld("empty.examples.stock") }, { key: "pricelist", label: tOld("empty.examples.pricelist") }] }}
        footer={
          <>
            {naming && <ChosenBox label={naming === "book" ? t("rename") : t("renameTab")} onClear={() => setNaming(null)} />}
            {!naming && open && many && <ChosenBox label={chosen} onClear={() => setSelection(AT(anchor.row, anchor.col))} />}
            {!naming && busy === null && length > 0 && <CostEstimateHint credits={price.credits} />}
          </>
        }
        history={team ? undefined : {
          open: historyOpen,
          onToggle: () => setHistoryOpen((v) => !v),
          onNew: () => void fresh(false).then(() => composer.current?.focus()),
          newLabel: tOld("saved.new"),
          column: <ShellHistoryColumn rows={book.saved.map((s) => ({ id: s.id, title: s.title || tOld("work.title"), status: relative(s.updated_at) }))} activeId={book.id} onOpen={(id) => void openSaved(id)} onDelete={async (id) => { if (await book.remove(id)) { if (id === book.id) { book.load({ 1: {} }, { id: null, keep: false }); setOpen(false); } } else addToast(t("notRemoved"), "error"); }} onNavigate={() => { if (window.innerWidth < 768) setHistoryOpen(false); }} />,
        }}
        work={work}
        onCloseWork={() => (team ? team.back() : void fresh(false))}
      />
    </>
  );
}

/** The cells a person sees: without the sheet that holds the charts and the names. */
function seenOnly(books: Books): Books { const { 1000: _hidden, ...rest } = books; return Object.keys(rest).length > 0 ? rest : { 1: {} }; }
/** A tab under another name, and every formula that reads it by the old one. */
function renamed(books: Books, n: number, from: string, to: string): Books {
  const quoted = (s: string) => (/^[\p{L}_][\p{L}\p{N}_.]*$/u.test(s) ? s : `'${s.replace(/'/g, "''")}'`), escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), old = new RegExp(`(?<![\\p{L}\\p{N}_.'])(?:'${escape(from.replace(/'/g, "''"))}'|${escape(from)})!`, "giu"), e = readExtras(books);
  const next: Books = Object.fromEntries(Object.entries(books).map(([k, cells]) => [k, Number(k) === 1000 ? cells : Object.fromEntries(Object.entries(cells).map(([ref, v]) => [ref, v.startsWith("=") ? v.replace(old, () => `${quoted(to)}!`) : v]))]));
  return withExtras(next, { ...e, names: { ...e.names, [n]: to } });
}
