"use client";

import { ChartColumn, ChartBarBig, ChartLine, ChartPie, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { chartShapes } from "@/lib/presentations/chart-geometry";
import { shown, type CellValue, type SheetData } from "@/lib/sheets/engine";
import { explain, type Piece } from "@/lib/sheets/explain";
import { pointsOf, type KeptChart } from "@/lib/sheets/extras";
import { onScreen, summed } from "@/lib/sheets/move";
import type { ChartSpec } from "@/lib/sheets/xlsx";

const TONES = ["rgb(var(--chart-1))", "rgb(var(--chart-2))", "rgb(var(--chart-3))", "rgb(var(--chart-4))", "rgb(var(--chart-5))"];
const W = 320, H = 130;

/** One piece of a formula in plain words (src/lib/sheets/explain.ts): one literal key for each, so the message slicer sees them all. */
function useSaying(): (p: Piece, name: (part: string) => string) => string {
  const tSays = useTranslations("dashboard.sheets.stage.says");
  return (p, name) => {
    const [a = "", b = "", c = "", d = ""] = p.parts.map(name), pairs = (from: number) => { const out: string[] = []; for (let i = from; i + 1 < p.parts.length; i += 2) out.push(`${name(p.parts[i])} = ${name(p.parts[i + 1])}`); return out.join(", "); }, all = p.parts.map(name).join(", ");
    switch (p.known) {
      case "SUM": return tSays("SUM", { a: all });
      case "AVERAGE": return tSays("AVERAGE", { a: all });
      case "MIN": return tSays("MIN", { a: all });
      case "MAX": return tSays("MAX", { a: all });
      case "COUNT": return tSays("COUNT", { a: all });
      case "COUNTA": return tSays("COUNTA", { a: all });
      case "COUNTIF": return tSays("COUNTIF", { a, b });
      case "SUMIF": return tSays("SUMIF", { a, b, c: c || a });
      case "AVERAGEIF": return tSays("AVERAGEIF", { a, b, c: c || a });
      case "SUMIFS": return tSays("SUMIFS", { a, b: pairs(1) });
      case "COUNTIFS": return tSays("COUNTIFS", { b: pairs(0) });
      case "AVERAGEIFS": return tSays("AVERAGEIFS", { a, b: pairs(1) });
      case "IF": return tSays("IF", { a, b: b || "TRUE", c: c || "FALSE" });
      case "IFERROR": return tSays("IFERROR", { a, b: b || "“”" });
      case "ROUND": return tSays("ROUND", { a, b: b || "0" });
      case "ROUNDUP": return tSays("ROUNDUP", { a, b: b || "0" });
      case "ROUNDDOWN": return tSays("ROUNDDOWN", { a, b: b || "0" });
      case "VLOOKUP": return tSays("VLOOKUP", { a, b, c: c || d });
      case "INDEX": return tSays("INDEX", { a, b: b || "1" });
      case "MATCH": return tSays("MATCH", { a, b });
      case "AND": return tSays("AND", { a: all });
      case "OR": return tSays("OR", { a: all });
      case "TODAY": return tSays("TODAY");
      case "PMT": return tSays("PMT", { a, b, c });
      default: return p.fn ? tSays("other", { fn: p.fn, a: all }) : tSays("plain", { a: p.text });
    }
  };
}

/** «Τι κάνει αυτός ο τύπος;», with what is in each of its cells now, and what an error means. */
export function FormulaSays({ formula, data, values, value, comma }: { formula: string; data: SheetData; values: Record<string, CellValue>; value: CellValue; comma: boolean }) {
  const t = useTranslations("dashboard.sheets.stage"), say = useSaying(), show = (v: CellValue) => onScreen(v, comma, shown), what = explain(formula, data, values, show);
  if (!what) return null;
  const name = (part: string) => { const r = what.refs.find((x) => x.ref === part.toUpperCase()); return r?.name ? `${r.name} (${part})` : part.replace(/^"([\s\S]*)"$/, "“$1”"); };
  const wrong = typeof value === "string" ? value : "";
  const why = wrong === "#DIV/0!" ? t("wrong.zero") : wrong === "#NAME?" ? t("wrong.name") : wrong === "#REF!" ? t("wrong.ref") : wrong === "#VALUE!" ? t("wrong.value") : wrong === "#N/A" ? t("wrong.missing") : wrong === "#CYCLE!" ? t("wrong.circle") : wrong === "#ERROR!" || wrong === "#NUM!" ? t("wrong.other") : null;
  return (
    <section data-testid="sheets-says" className="flex flex-col gap-2 text-[13px] leading-relaxed">
      <h3 className="text-xs text-muted">{t("whatItDoes")}</h3>
      <p className="text-foreground" data-testid="sheets-says-main">{say(what.main, name)}</p>
      {why ? <p className="text-warning" data-testid="sheets-says-wrong">{why}</p> : <p className="text-muted">{t("now", { value: show(value) || "“”" })}</p>}
      {what.inside.length > 0 && (
        <ul className="flex flex-col gap-1.5" data-testid="sheets-says-inside">
          {what.inside.map((p, i) => <li key={i} className="rounded-item bg-panel px-3 py-2"><code dir="ltr" className="block truncate font-mono text-[11px] text-muted">{p.text}</code><span className="text-body">{say(p, name)}</span></li>)}
        </ul>
      )}
      {what.refs.length > 0 && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs" data-testid="sheets-says-cells">
          {what.refs.map((r) => <div key={r.ref} className="contents"><dt className="font-mono text-muted" dir="ltr">{r.ref}</dt><dd className="min-w-0 truncate text-end text-body">{r.sample.length > 0 ? `${r.sample.join(", ")}${r.cells > r.sample.length ? "…" : ""}` : "—"}</dd></div>)}
        </dl>
      )}
    </section>
  );
}

/** What is chosen, added up, as the line under every spreadsheet does. */
export function SelectionSums({ box, values }: { box: { top: number; bottom: number; left: number; right: number }; values: Record<string, CellValue> }) {
  const t = useTranslations("dashboard.sheets.stage"), locale = useLocale(), s = summed(box, values), number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  if (s.count < 2) return null;
  return (
    <p data-testid="sheets-sums" role="status" className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs tabular-nums text-muted">
      {s.numbers > 0 && <span>{t("sum")} <b className="font-medium text-foreground">{number.format(s.sum)}</b></span>}
      {s.numbers > 0 && <span>{t("average")} <b className="font-medium text-foreground">{number.format(s.sum / s.numbers)}</b></span>}
      <span>{t("count")} <b className="font-medium text-foreground">{number.format(s.count)}</b></span>
    </p>
  );
}

function Drawing({ chart, points }: { chart: ChartSpec; points: { label: string; value: number }[] }) {
  const locale = useLocale(), number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1, notation: points.some((p) => Math.abs(p.value) >= 1e5) ? "compact" : "standard" });
  const words = points.map((p) => `${p.label}: ${number.format(p.value)}`).join(", ");
  if (chart.kind === "bar") {
    const most = Math.max(...points.map((p) => Math.abs(p.value)), 1e-9);
    return (
      <ul role="img" aria-label={`${chart.title}. ${words}`} className="flex flex-col gap-1.5 text-[11px]">
        {points.map((p, i) => <li key={i} className="grid grid-cols-[minmax(0,2fr)_3fr_auto] items-center gap-2"><span className="truncate text-muted">{p.label}</span><span className="h-3 overflow-hidden rounded-full bg-panel-hover"><span className={`block h-full rounded-full ${p.value < 0 ? "bg-warning" : ""}`} style={{ width: `${(Math.abs(p.value) / most) * 100}%`, ...(p.value < 0 ? {} : { background: TONES[0] }) }} /></span><span className="tabular-nums text-foreground">{number.format(p.value)}</span></li>)}
      </ul>
    );
  }
  const kind = chart.kind === "column" ? "bar" as const : chart.kind, shapes = chartShapes({ kind, points }, W, H), few = points.length <= 8;
  return (
    <div>
      {/* The drawing reads left to right, like the numbers of a chart in any language. */}
      <svg viewBox={chart.kind === "pie" ? `${(W - H) / 2} 0 ${H} ${H}` : `0 0 ${W} ${H}`} role="img" aria-label={`${chart.title}. ${words}`} className={chart.kind === "pie" ? "mx-auto block h-32" : "h-32 w-full"} preserveAspectRatio={chart.kind === "pie" ? "xMidYMid meet" : "none"}>
        {chart.kind !== "pie" && <line x1={0} y1={shapes.zero} x2={W} y2={shapes.zero} stroke="currentColor" className="text-border" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
        {shapes.bars.map((b, i) => <rect key={i} x={b.x} y={b.y} width={b.w} height={Math.max(b.h, 0.5)} fill={TONES[0]} rx={1.5} />)}
        {shapes.line.length > 0 && <polyline points={shapes.line.map((p) => `${p.x},${Math.min(H - 1, Math.max(1, p.y))}`).join(" ")} fill="none" stroke={TONES[0]} strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
        {shapes.slices.map((s, i) => <path key={i} d={s.path} fill={TONES[i % TONES.length]} />)}
      </svg>
      {chart.kind === "pie" ? (
        <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px]">{points.slice(0, 12).map((p, i) => <li key={i} className="inline-flex items-center gap-1"><span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: TONES[i % TONES.length] }} /><span className="text-muted">{p.label}</span><span className="tabular-nums text-foreground">{number.format(p.value)}</span></li>)}</ul>
      ) : few && chart.kind === "column" ? (
        <ul dir="ltr" className="mt-1 flex text-center text-[10px] leading-tight">{points.map((p, i) => <li key={i} className="min-w-0 flex-1"><span className="block truncate tabular-nums text-foreground">{number.format(p.value)}</span><span className="block truncate text-muted" title={p.label}>{p.label}</span></li>)}</ul>
      ) : (
        <p dir="ltr" className="mt-1 flex justify-between gap-2 text-[10px] text-muted"><span className="truncate">{points[0]?.label}</span><span className="truncate">{points.at(-1)?.label}</span></p>
      )}
    </div>
  );
}

const KINDS = [["column", ChartColumn], ["bar", ChartBarBig], ["line", ChartLine], ["pie", ChartPie]] as const;
/** A chart of the sheet that is open: what kind, and off with it. It is drawn from the cells each time. */
export function SheetChart({ chart, values, onKind, onRemove }: { chart: KeptChart; values: Record<string, CellValue>; onKind: (kind: ChartSpec["kind"]) => void; onRemove: () => void }) {
  const t = useTranslations("dashboard.sheets.stage"), points = pointsOf(chart, values), names = { column: t("kinds.column"), bar: t("kinds.bar"), line: t("kinds.line"), pie: t("kinds.pie") };
  return (
    <figure data-testid="sheets-chart" data-kind={chart.kind} className="rounded-card bg-panel p-3">
      <figcaption className="mb-2 flex items-center gap-1">
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground">{chart.title || chart.series[0].name || t("chart")}</span>
        <button type="button" onClick={onRemove} aria-label={t("removeChart")} title={t("removeChart")} data-testid="sheets-chart-remove" className="-me-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-item text-muted hover:bg-panel-hover hover:text-foreground"><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
      </figcaption>
      {points.length > 0 ? <Drawing chart={chart} points={points} /> : <p className="text-xs text-muted">{t("noPoints")}</p>}
      <div role="group" aria-label={t("kind")} className="mt-2 flex">
        {KINDS.map(([kind, Icon]) => <button key={kind} type="button" aria-pressed={chart.kind === kind} aria-label={names[kind]} title={names[kind]} onClick={() => onKind(kind)} data-testid="sheets-chart-kind" data-kind={kind} className={`flex h-11 min-w-[44px] flex-1 items-center justify-center rounded-item ${chart.kind === kind ? "bg-panel-hover text-foreground" : "text-muted hover:text-foreground"}`}><Icon className="h-4 w-4" aria-hidden="true" /></button>)}
      </div>
    </figure>
  );
}
