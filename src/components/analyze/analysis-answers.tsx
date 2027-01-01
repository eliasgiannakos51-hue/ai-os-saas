"use client";

import { useId, useState } from "react";
import { X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { QueryResult } from "@/lib/data-analysis/query";
import { forecastMonth, groupText, howOf, measureText, numberText, tilesOf, type Say } from "@/lib/data-analysis/section";
import type { AskRecord } from "@/lib/data-analysis/view";

/**
 * THE ANSWERS, AS THE APPROVED SCREEN SHOWS THEM (docs/design/approved/
 * 04-Analyze.png, «6. ANALYZE: ΝΕΑ ΟΘΟΝΗ»), behind the switch "analyze-stage":
 * the question on top, its big numbers, its chart, and next month beside it
 * with the word «estimate» and a range. A new question adds a section over the
 * ones before it.
 *
 * NOTHING IS WORKED OUT HERE. Each number is the stored result's
 * (lib/data-analysis/query.ts, computed over the person's rows), read by
 * lib/data-analysis/section.ts, which the PDF, the Excel file, the document and
 * the slides read too.
 */
export function AnalysisAnswers({ questions, showHow, onRemove }: { questions: readonly AskRecord[]; showHow: boolean; onRemove: (id: string) => void }) {
  return (
    <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-12" data-testid="analysis-answers">
      {questions.map((q) => (
        <Answer key={q.id} record={q} showHow={showHow} onRemove={() => onRemove(q.id)} />
      ))}
    </div>
  );
}

function Answer({ record, showHow, onRemove }: { record: AskRecord; showHow: boolean; onRemove: () => void }) {
  const t = useTranslations("dataAnalysis.stage");
  const locale = useLocale();
  const heading = useId();
  const say: Say = (key, vars) => t(key as never, vars as never);
  const result = record.evidence;
  const tiles = result ? tilesOf(result, locale, say) : [];
  const forecast = result?.forecast ?? null;
  return (
    <section aria-labelledby={heading} data-testid="analysis-section" className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-muted">{t("youAsked")}</p>
          <h2 id={heading} className="break-words text-xl font-semibold leading-snug text-foreground">{record.question}</h2>
          {record.answer && <p className="mt-2 max-w-prose text-sm leading-relaxed text-body">{record.answer}</p>}
          {!result && !record.answer && <p className="mt-2 text-sm text-muted">{t("noAnswer")}</p>}
          {result && result.rows.length === 0 && <p className="mt-2 text-sm text-muted">{t("nothing", { total: numberText(result.totalRows, locale) })}</p>}
        </div>
        <button type="button" onClick={onRemove} aria-label={t("remove", { question: record.question })} title={t("remove", { question: record.question })} data-testid="analysis-remove" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-item text-muted hover:bg-panel-hover hover:text-foreground">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {tiles.length > 0 && (
        <dl className={`grid gap-3 ${tiles.length > 1 ? "sm:grid-cols-3" : ""}`}>
          {tiles.map((tile, i) => (
            <div key={i} data-testid="analysis-tile" className="flex flex-col-reverse justify-end gap-0.5 rounded-card border border-border bg-panel px-4 py-4">
              <dd className="text-xs text-muted">{tile.under}</dd>
              <dd className="text-3xl font-semibold tracking-tight text-foreground" data-testid="analysis-number">{tile.value}</dd>
              <dt className="break-words text-xs text-muted">{tile.label}</dt>
            </div>
          ))}
        </dl>
      )}

      {result && (result.rows.length > 1 || forecast) && (
        <div className={`grid items-start gap-3 ${result.rows.length > 1 && forecast ? "lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" : ""}`}>
          {result.rows.length > 1 && <Bars result={result} say={say} />}
          {forecast && (
            <div data-testid="analysis-forecast" className="rounded-card border border-border bg-panel px-4 py-4 text-sm">
              {forecast.ok ? (
                <>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="font-semibold text-foreground">{t("forMonth", { month: forecastMonth(forecast.month, locale) })}</h3>
                    <span className="editor-tag">{t("estimate")}</span>
                  </div>
                  <table className="w-full text-start">
                    <thead className="text-xs text-muted">
                      <tr>
                        <th scope="col" className="py-1.5 text-start font-normal">{result.query.groupBy && !result.query.period ? result.query.groupBy : ""}</th>
                        <th scope="col" className="py-1.5 text-end font-normal">{t("expected")}</th>
                        <th scope="col" className="py-1.5 ps-3 text-end font-normal">{t("range")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {forecast.rows.map((r) => (
                        <tr key={r.group} data-testid="analysis-forecast-row" className="border-t border-divider">
                          <th scope="row" className="break-words py-2.5 text-start font-normal text-body">{r.group === "all" ? t("whole") : r.group === "(blank)" ? t("blank") : r.group}</th>
                          <td className="py-2.5 text-end tabular-nums text-foreground">{numberText(r.value, locale)}</td>
                          <td className="py-2.5 ps-3 text-end tabular-nums text-muted">{numberText(r.low, locale)} – {numberText(r.high, locale)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-3 text-xs leading-relaxed text-muted">{t(forecast.seasonal ? "basedOnSeason" : "basedOn", { months: String(Math.max(...forecast.rows.map((r) => r.months))) })}</p>
                </>
              ) : (
                <p className="text-xs leading-relaxed text-muted" data-testid="analysis-too-few">{t("tooFew", { months: String(forecast.months) })}</p>
              )}
            </div>
          )}
        </div>
      )}

      {result && showHow && (
        <div data-testid="analysis-section-how" className="rounded-card bg-panel px-4 py-3 text-xs leading-relaxed text-muted">
          <h3 className="mb-1 font-medium text-foreground">{t("how")}</h3>
          <ul className="space-y-1">
            {howOf(result, locale, say).map((line, i) => <li key={i}>{line}</li>)}
          </ul>
        </div>
      )}
    </section>
  );
}

/** Bars for groups, two for each where two parts are set side by side, columns for time. Every one with its number. */
function Bars({ result, say }: { result: QueryResult; say: Say }) {
  const locale = useLocale();
  const { query, rows } = result;
  const [all, setAll] = useState(false);
  const t = useTranslations("dataAnalysis.stage");
  const most = Math.max(...rows.flatMap((r) => [Math.abs(r.value), Math.abs(r.other?.value ?? 0)]), 0) || 1;
  const share = (v: number) => `${Math.max(0.5, (Math.abs(v) / most) * 100)}%`;
  const shown = all ? rows : query.period ? rows.slice(-24) : rows.slice(0, 8);
  const head = (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <h3 className="text-sm font-semibold text-foreground">{measureText(result, say)}</h3>
      {query.compare && (
        <p className="flex gap-4 text-xs text-muted">
          <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ background: "rgb(var(--chart-1))" }} />{query.compare.a.label}</span>
          <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ background: "rgb(var(--chart-4))" }} />{query.compare.b.label}</span>
        </p>
      )}
    </div>
  );
  const more = rows.length > shown.length && (
    <button type="button" onClick={() => setAll(true)} data-testid="analysis-all" className="mt-3 min-h-[44px] self-start text-xs text-muted underline underline-offset-2 hover:text-foreground">
      {t("showAll", { count: String(rows.length) })}
    </button>
  );
  if (query.period) {
    const low = Math.min(0, ...shown.map((r) => r.value));
    const high = Math.max(0, ...shown.map((r) => r.value));
    const span = high - low || 1;
    // Every name fits only while there are few: past that, one in so many.
    const each = Math.ceil(shown.length / 8);
    return (
      <div data-testid="analysis-bars" data-kind="time" className="flex flex-col rounded-card border border-border bg-panel px-4 py-4">
        {head}
        <ol className="relative flex h-48 items-stretch gap-1">
          {shown.map((r) => {
            const name = groupText(r.group, result, locale, say);
            return (
              <li key={r.group} className="group relative min-w-0 flex-1" title={`${name}: ${numberText(r.value, locale)}`}>
                <span className="sr-only">{name}: {numberText(r.value, locale)}</span>
                <span aria-hidden="true" className="absolute inset-x-0" style={{ background: "rgb(var(--chart-1))", bottom: `${((Math.min(0, r.value) - low) / span) * 100}%`, height: `${Math.max(0.6, (Math.abs(r.value) / span) * 100)}%` }} />
              </li>
            );
          })}
        </ol>
        <ol aria-hidden="true" className="mt-2 flex gap-1 text-[11px] text-muted">
          {shown.map((r, i) => <li key={r.group} className="relative h-4 min-w-0 flex-1">{(shown.length - 1 - i) % each === 0 && <span className={`absolute whitespace-nowrap ${i === 0 ? "start-0" : i === shown.length - 1 ? "end-0" : "start-1/2 -translate-x-1/2 rtl:translate-x-1/2"}`}>{groupText(r.group, result, locale, say)}</span>}</li>)}
        </ol>
        {more}
      </div>
    );
  }
  return (
    <div data-testid="analysis-bars" data-kind={query.compare ? "compare" : "groups"} className="flex flex-col rounded-card border border-border bg-panel px-4 py-4">
      {head}
      <ul className="flex flex-col gap-3">
        {shown.map((r) => (
          <li key={r.group} className="grid grid-cols-[minmax(5rem,30%)_minmax(0,1fr)] items-center gap-3 text-sm">
            <span className="break-words text-body">{groupText(r.group, result, locale, say)}</span>
            <span className="flex flex-col gap-1">
              <Bar width={share(r.value)} colour="--chart-1" value={numberText(r.value, locale)} name={query.compare?.a.label} />
              {query.compare && (r.other ? <Bar width={share(r.other.value)} colour="--chart-4" value={numberText(r.other.value, locale)} name={query.compare.b.label} /> : <span className="text-xs text-muted">{query.compare.b.label}: —</span>)}
            </span>
          </li>
        ))}
      </ul>
      {more}
    </div>
  );
}

function Bar({ width, colour, value, name }: { width: string; colour: string; value: string; name?: string }) {
  return (
    <span className="flex items-center gap-2 text-xs tabular-nums text-muted">
      {name && <span className="sr-only">{name}:</span>}
      <span aria-hidden="true" className="h-[11px] rounded-e" style={{ width: `calc((100% - 5rem) * ${parseFloat(width) / 100})`, background: `rgb(var(${colour}))` }} />
      {value}
    </span>
  );
}
