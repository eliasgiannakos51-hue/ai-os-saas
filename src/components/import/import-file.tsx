"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { FileUp } from "lucide-react";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";

type Into = "finance" | "sales" | "trading";
type View = { columns: { column: string; field: string | null; like: string }[]; fields: { key: string; required: boolean }[]; program: string | null; dates: "dmy" | "mdy" | "ymd"; unsure: boolean; lines: number; missing: string[]; rows: Record<string, string | number | null>[]; ready: number; already: number; left: number };

/**
 * «ΦΕΡΕ ΑΠΟ ΑΡΧΕΙΟ» on Finances, Sales and Trading (api/import/file), behind "import-file": a statement of a bank or a broker, or
 * a list of customers. What was understood of it is shown, column by column, with its first rows as they would be written; the
 * person changes what was taken wrong, and only then is anything written. What one file brought is taken back with a press.
 */
export function ImportFile({ into }: { into: Into }) {
  const t = useTranslations("importFile"), locale = useLocale(), router = useRouter(), picker = useRef<HTMLInputElement>(null), latest = useRef(0);
  const [file, setFile] = useState<File | null>(null), [view, setView] = useState<View | null>(null), [busy, setBusy] = useState<"read" | "write" | "undo" | null>(null), [problem, setProblem] = useState<string | null>(null), [done, setDone] = useState<{ id: string; written: number; already: number } | null>(null);
  const field: Record<string, string> = { description: t("fields.description"), amount: t("fields.amount"), type: t("fields.type"), counterparty: t("fields.counterparty"), occurred_at: t("fields.occurred_at"), lead_name: t("fields.lead_name"), value: t("fields.value"), score: t("fields.score"), next_steps: t("fields.next_steps"), symbol: t("fields.symbol"), direction: t("fields.direction"), result: t("fields.result"), pnl: t("fields.pnl"), notes: t("fields.notes"), entered_at: t("fields.entered_at"), exited_at: t("fields.exited_at"), size: t("fields.size"), entry_price: t("fields.entry_price"), exit_price: t("fields.exit_price"), commission: t("fields.commission") };
  const enums: Record<string, string> = { income: t("values.income"), expense: t("values.expense"), long: t("values.long"), short: t("values.short"), win: t("values.win"), loss: t("values.loss"), breakeven: t("values.breakeven") };
  const why = (code: unknown) => code === "too_large" ? t("tooLarge") : code === "too_many" ? t("tooMany") : code === "no_table" ? t("noTable") : code === "unreadable" ? t("unreadable") : code === "nothing_new" ? t("nothingNew") : code === "missing_column" ? t("missing") : t("failed");

  async function send(f: File, more: { columns?: View["columns"]; dates?: string; write?: boolean }) {
    const turn = ++latest.current, form = new FormData();
    form.append("file", f); form.append("into", into);
    if (more.columns) form.append("columns", JSON.stringify(more.columns.map(({ column, field: to }) => ({ column, field: to }))));
    if (more.dates) form.append("dates", more.dates);
    if (more.write) form.append("write", "1");
    setBusy(more.write ? "write" : "read"); setProblem(null);
    const d = await fetch("/api/import/file", { method: "POST", body: form }).then((r) => r.json()).catch(() => null);
    // A second change while the first was being read: only the last one's answer is shown.
    if (turn !== latest.current) return;
    setBusy(null);
    if (!d?.ok) { setProblem(why(d?.code)); if (!more.columns) { setFile(null); setView(null); } return; }
    if (more.write) { setDone({ id: String(d.id), written: Number(d.written), already: Number(d.already) }); setFile(null); setView(null); router.refresh(); return; }
    setView(d as View);
  }
  function choose(f: File | undefined) { if (!f) return; setDone(null); setFile(f); setView(null); void send(f, {}); }
  function change(column: string, to: string) {
    if (!view || !file) return;
    // A field is in one column: where it was before, it is not any more.
    const columns = view.columns.map((c) => (c.column === column ? { ...c, field: to || null } : c.field === to ? { ...c, field: null } : c));
    setView({ ...view, columns });
    void send(file, { columns, dates: view.unsure ? undefined : view.dates });
  }
  async function undo() {
    if (!done) return;
    setBusy("undo");
    const d = await fetch("/api/import/file", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: done.id }) }).then((r) => r.json()).catch(() => null);
    setBusy(null);
    if (d?.ok) { setDone(null); router.refresh(); } else setProblem(t("failed"));
  }
  const show = (key: string, v: string | number | null) => v === null || v === undefined ? "" : typeof v === "number" ? v.toLocaleString(locale) : key.endsWith("_at") ? new Date(v).toLocaleString(locale, { timeZone: "UTC", dateStyle: "short", ...(/T00:00:00/.test(v) ? {} : { timeStyle: "short" as const }) }) : enums[v] ?? v;
  const shown = view?.fields.filter((f) => view.rows.some((r) => r[f.key] !== null && r[f.key] !== undefined)) ?? [];

  return (
    <section data-testid="import-file" className="mb-6">
      <input ref={picker} type="file" accept=".csv,.xlsx,.txt,.tsv,.htm,.html,text/csv" className="sr-only" tabIndex={-1} aria-hidden="true" data-testid="import-pick" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} />
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy !== null} data-testid="import-open" onClick={() => picker.current?.click()} className="btn-outline"><FileUp className="h-4 w-4" aria-hidden="true" />{t("open")}</button>
        <p className="min-w-0 flex-1 basis-56 text-[13px] text-muted">{into === "finance" ? t("like.finance") : into === "sales" ? t("like.sales") : t("like.trading")}</p>
      </div>
      {busy === "read" && !view && <p role="status" className="mt-3 flex items-center gap-2 text-sm text-muted"><ThinkingIndicator size="sm" />{t("reading")}</p>}
      {problem && <p role="alert" data-testid="import-problem" className="mt-3 text-sm text-warning">{problem}</p>}
      {done && (
        <p role="status" data-testid="import-done" className="mt-3 flex flex-wrap items-center gap-3 text-sm text-body">
          <span>{t("written", { count: done.written })}{done.already > 0 ? ` ${t("already", { count: done.already })}` : ""}</span>
          <button type="button" disabled={busy !== null} data-testid="import-undo" onClick={() => void undo()} className="btn-quiet">{t("undo")}</button>
        </p>
      )}
      {view && file && (
        <div data-testid="import-view" aria-busy={busy !== null} className="surface mt-4">
          <p className="text-sm text-foreground" data-testid="import-says">{view.program ? t("fromProgram", { program: view.program }) : t("from", { file: file.name })} {t("ready", { count: view.ready })}{view.already > 0 ? ` ${t("already", { count: view.already })}` : ""}{view.left > 0 && view.missing.length === 0 ? ` ${t("left", { count: view.left })}` : ""}</p>
          {view.missing.length > 0 && <p role="alert" data-testid="import-missing" className="mt-2 text-sm text-warning">{t("say", { fields: view.missing.map((m) => field[m] ?? m).join(", ") })}</p>}
          {view.unsure && view.missing.length === 0 && (
            <label className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-warning">{t("whichDay")}
              <select value={view.dates} data-testid="import-dates" onChange={(e) => void send(file, { columns: view.columns, dates: e.target.value })} className="input w-auto"><option value="dmy">{t("dates.dmy")}</option><option value="mdy">{t("dates.mdy")}</option></select>
            </label>
          )}
          {view.rows.length > 0 && (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-[13px]" data-testid="import-rows">
                <thead><tr>{shown.map((f) => <th key={f.key} scope="col" className="whitespace-nowrap py-1 pe-4 text-start font-normal text-muted">{field[f.key]}</th>)}</tr></thead>
                <tbody>{view.rows.map((r, i) => <tr key={i}>{shown.map((f) => <td key={f.key} dir="auto" className="max-w-[14rem] truncate py-1 pe-4 text-foreground">{show(f.key, r[f.key] ?? null)}</td>)}</tr>)}</tbody>
              </table>
            </div>
          )}
          <details className="mt-3" open={view.missing.length > 0}>
            <summary className="inline-flex min-h-[44px] cursor-pointer items-center text-[13px] text-foreground">{t("columns")}</summary>
            <ul className="row-list">
              {view.columns.map((c) => (
                <li key={c.column} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                  <span dir="auto" className="min-w-0 flex-1 basis-40 break-words text-[13px] text-foreground">{c.column === "±" ? t("signed") : c.column}<span className="block truncate text-muted">{c.like}</span></span>
                  <select value={c.field ?? ""} aria-label={t("goesTo", { column: c.column })} data-testid="import-column" data-column={c.column} onChange={(e) => change(c.column, e.target.value)} className="input w-44"><option value="">{t("nowhere")}</option>{view.fields.map((f) => <option key={f.key} value={f.key}>{field[f.key]}</option>)}</select>
                </li>
              ))}
            </ul>
          </details>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="button" disabled={busy !== null || view.ready === 0} data-testid="import-write" onClick={() => void send(file, { columns: view.columns, dates: view.dates, write: true })} className="btn-secondary">{busy === "write" && <ThinkingIndicator size="sm" />}{t("write", { count: view.ready })}</button>
            <button type="button" disabled={busy === "write"} data-testid="import-drop" onClick={() => { latest.current++; setBusy(null); setFile(null); setView(null); }} className="btn-quiet">{t("drop")}</button>
          </div>
        </div>
      )}
    </section>
  );
}
