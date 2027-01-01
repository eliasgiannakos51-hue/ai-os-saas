/**
 * AN ANALYSIS AS A REPORT, A WORKBOOK, A DOCUMENT AND SLIDES (the owner's «6.
 * ANALYZE: ΝΕΑ ΟΘΟΝΗ»: «Κατέβασμα PDF/Excel, στείλε στις Διαφάνειες και στο
 * Έγγραφο»). Made from the answers already there: no model is asked and nothing
 * is charged, and every number is the stored result's.
 *
 * Pure: scripts/tests/analyze-stage.test.mjs runs it.
 */
import type { AskRecord } from "@/lib/data-analysis/view";
import type { QueryResult } from "@/lib/data-analysis/query";
import { forecastMonth, groupText, howOf, measureText, numberText, tilesOf, type Say } from "@/lib/data-analysis/section";
import type { PdfBlock, PdfRun } from "@/lib/pdf/blocks";
import { truncate } from "@/lib/text/truncate";
import type { SheetForFile } from "@/lib/sheets/xlsx";
import { MAX_CHART_POINTS, MAX_SLIDES, MAX_TITLE_CHARS, type Deck, type Slide } from "@/lib/presentations/deck";

export type ReportInput = { id: string; title: string; fileName: string; rowCount: number; questions: readonly AskRecord[] };
type Answered = AskRecord & { evidence: QueryResult };

/** The questions that were answered, in the order they were asked. */
function answered(input: ReportInput): Answered[] {
  return input.questions.filter((q): q is Answered => Boolean(q.evidence && Array.isArray(q.evidence.rows) && q.evidence.rows.length > 0)).reverse();
}

const run = (text: string, more: Partial<PdfRun> = {}): PdfRun[] => (text ? [{ text, ...more }] : []);

function tableOf(result: QueryResult, locale: string, say: Say): string[][] {
  const { query } = result;
  const first = query.groupBy ?? "";
  if (query.compare) return [[first, query.compare.a.label, query.compare.b.label], ...result.rows.map((r) => [groupText(r.group, result, locale, say), numberText(r.value, locale), r.other ? numberText(r.other.value, locale) : "—"])];
  return [[first, measureText(result, say), say("rows")], ...result.rows.map((r) => [groupText(r.group, result, locale, say), numberText(r.value, locale), numberText(r.rows, locale)])];
}

/** The report's pages, for the PDF and for a document that is then the person's to change. */
export function reportBlocks(input: ReportInput, locale: string, say: Say): PdfBlock[] {
  const out: PdfBlock[] = [{ kind: "paragraph", runs: run(say("reportFrom", { file: input.fileName, rows: numberText(input.rowCount, locale) })) }];
  for (const q of answered(input)) {
    const result = q.evidence;
    out.push({ kind: "heading", level: 1, runs: run(q.question) });
    if (q.answer) out.push({ kind: "paragraph", runs: run(q.answer) });
    for (const tile of tilesOf(result, locale, say)) out.push({ kind: "listItem", marker: "•", runs: [...run(`${tile.label}: `), ...run(tile.value, { bold: true }), ...run(` — ${tile.under}`)] });
    const table = tableOf(result, locale, say);
    out.push({ kind: "table", header: true, rows: table.map((r) => r.map((c) => run(c))) });
    const f = result.forecast;
    if (f?.ok) {
      out.push({ kind: "heading", level: 2, runs: run(`${forecastMonth(f.month, locale)} — ${say("estimate")}`) });
      out.push({ kind: "table", header: true, rows: [[result.query.groupBy && !result.query.period ? result.query.groupBy : "", say("expected"), say("range")], ...f.rows.map((r) => [groupText(r.group, { ...result, query: { ...result.query, period: undefined, groupBy: r.group === "all" ? undefined : result.query.groupBy } }, locale, say), numberText(r.value, locale), `${numberText(r.low, locale)} – ${numberText(r.high, locale)}`])].map((r) => r.map((c) => run(c))) });
    } else if (f) out.push({ kind: "paragraph", runs: run(say("tooFew", { months: String(f.months) }), { italic: true }) });
    out.push({ kind: "heading", level: 3, runs: run(say("how")) });
    for (const line of howOf(result, locale, say)) out.push({ kind: "listItem", marker: "•", runs: run(line) });
  }
  return out;
}

/** A cell that begins as a formula begins is somebody's text, never something to work out. */
const safeCell = (v: string) => (/^[=+\-@\t\r]/.test(v) && !/^-?\d+(\.\d+)?$/.test(v) ? `'${v}` : v);

/** A sheet for each question: its table as real numbers, a chart that follows them, next month, and how. */
export function reportSheets(input: ReportInput, locale: string, say: Say): SheetForFile[] {
  return answered(input).map((q, i) => {
    const result = q.evidence;
    const { query } = result;
    const data: Record<string, string> = { A1: safeCell(q.question) };
    if (q.answer) data.A2 = safeCell(q.answer);
    const top = 4;
    const heads = query.compare ? [query.groupBy ?? "", query.compare.a.label, query.compare.b.label] : [query.groupBy ?? "", measureText(result, say), say("rows")];
    heads.forEach((h, c) => { data[`${"ABC"[c]}${top}`] = safeCell(h); });
    result.rows.forEach((r, n) => {
      const row = top + 1 + n;
      data[`A${row}`] = safeCell(groupText(r.group, result, locale, say));
      data[`B${row}`] = String(r.value);
      if (query.compare) { if (r.other) data[`C${row}`] = String(r.other.value); }
      else data[`C${row}`] = String(r.rows);
    });
    const last = top + result.rows.length;
    let at = last + 2;
    const f = result.forecast;
    if (f?.ok) {
      data[`A${at}`] = `${forecastMonth(f.month, locale)} — ${say("estimate")}`;
      [say("expected"), say("rangeLow"), say("rangeHigh")].forEach((h, c) => { data[`${"BCD"[c]}${at}`] = h; });
      for (const r of f.rows) {
        at++;
        data[`A${at}`] = r.group === "all" ? say("whole") : safeCell(r.group === "(blank)" ? say("blank") : r.group);
        data[`B${at}`] = String(Math.round(r.value * 100) / 100);
        data[`C${at}`] = String(Math.round(r.low * 100) / 100);
        data[`D${at}`] = String(Math.round(r.high * 100) / 100);
      }
      at += 2;
    }
    data[`A${at}`] = say("how");
    for (const line of howOf(result, locale, say)) data[`A${++at}`] = safeCell(line);
    const series = query.compare
      ? [{ name: query.compare.a.label, values: `B${top + 1}:B${last}` }, { name: query.compare.b.label, values: `C${top + 1}:C${last}` }]
      : [{ name: measureText(result, say), values: `B${top + 1}:B${last}` }];
    return { name: `${i + 1}. ${q.question}`, data, ...(result.rows.length > 1 ? { charts: [{ kind: query.period ? ("line" as const) : ("bar" as const), title: q.question.slice(0, 80), categories: `A${top + 1}:A${last}`, series, at: "F4" }] } : {}) };
  });
}

/** A deck of the answers: one slide each, its chart drawn from the same rows and one press from the file. */
export function reportDeck(input: ReportInput, locale: string, say: Say): Deck | null {
  const list = answered(input).slice(-(MAX_SLIDES - 1));
  if (list.length === 0) return null;
  const slides: Slide[] = [{ layout: "title", title: truncate(input.title, MAX_TITLE_CHARS), bullets: [truncate(say("reportFrom", { file: input.fileName, rows: numberText(input.rowCount, locale) }), 140)], notes: "", imageQuery: null, image: null }];
  for (const q of list) {
    const result = q.evidence;
    const { query } = result;
    const tiles = tilesOf(result, locale, say).map((x) => truncate(`${x.label}: ${x.value} — ${x.under}`, 140));
    // Two bars for each group: the first few, so that every name can be read.
    const points = (query.compare
      ? result.rows.slice(0, 5).flatMap((r) => [{ label: `${groupText(r.group, result, locale, say)} · ${query.compare!.a.label}`, value: r.value }, { label: `${groupText(r.group, result, locale, say)} · ${query.compare!.b.label}`, value: r.other?.value ?? 0 }])
      : (query.period ? result.rows.slice(-MAX_CHART_POINTS) : result.rows.slice(0, 10)).map((r) => ({ label: groupText(r.group, result, locale, say), value: r.value }))
    ).map((p) => ({ ...p, label: truncate(p.label, 60) }));
    const base = { title: truncate(q.question, MAX_TITLE_CHARS), notes: truncate([q.answer ?? "", ...howOf(result, locale, say)].filter(Boolean).join(" "), 700), imageQuery: null, image: null };
    if (points.length < 2) {
      slides.push({ ...base, layout: "bullets", bullets: [...(q.answer ? [truncate(q.answer, 140)] : []), ...tiles] });
      continue;
    }
    slides.push({
      ...base,
      layout: "chart",
      bullets: tiles.slice(0, 3),
      chart: {
        kind: query.period ? "line" : "bar",
        title: truncate(measureText(result, say), 120),
        points,
        gathered: false,
        source: { dataId: input.id, file: input.fileName, x: query.groupBy ?? query.measure ?? "", y: query.aggregation === "count" ? null : (query.measure ?? null), aggregation: query.aggregation, rows: result.matchedRows },
      },
    });
  }
  return { version: 1, title: truncate(input.title, MAX_TITLE_CHARS), locale, imageSource: "none", theme: "warm", slides };
}
