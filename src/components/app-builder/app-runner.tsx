"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft, Download, Trash2 } from "lucide-react";
import type { AppCollection, AppDefinition, AppScreen } from "@/lib/apps/app-plan";
import { readRecord, recordCells, type RecordData } from "@/lib/apps/app-records";
import { useToast } from "@/components/toast/toast-context";

/** A stored day ("2026-12-22") as the reader says it ("22 Δεκ 2026"). The
 *  CSV keeps the stored form; recordCells in lib/apps/app-records.ts feeds both. */
function dayLabel(cell: string, locale: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cell);
  if (!m) return cell;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

type Row = { id: string; data: RecordData; created_at: string };

/**
 * THE APP, RUNNING — the approved definition drawn as real screens that
 * save and read rows (the owner's list of 510: 163-165, 170, 171;
 * 2026-12-19). A form screen writes one row through
 * api/apps/[id]/records, checked here with readRecord and again there; a
 * list screen reads the newest rows, deletes one, and downloads the whole
 * collection as CSV. Nothing a model wrote is executed: every control on
 * this page is ours, chosen by the field's declared type.
 */
/** Where a screen reads and writes. The owner's runner talks to api/apps/<id>/records
 *  with the session; the public page (public-app.tsx) to api/app/<slug>/records with
 *  the visitor's key, and never offers the owner's CSV. */
export type RecordsApi = { base: string; headers: () => Record<string, string>; csv: boolean; onKey?: (key: string) => void };

export function AppRunner({ appId, definition, publicPanel }: { appId: string; definition: AppDefinition; publicPanel?: React.ReactNode }) {
  const t = useTranslations("dashboard.appBuilder.run");
  const { addToast } = useToast();
  const [screenKey, setScreenKey] = useState(definition.screens[0]?.key ?? "");
  const screen = definition.screens.find((s) => s.key === screenKey) ?? null;
  const collection = screen ? definition.collections.find((c) => c.key === screen.collection) ?? null : null;
  const api = useMemo<RecordsApi>(() => ({ base: `/api/apps/${appId}/records`, headers: () => ({}), csv: true }), [appId]);

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-semibold text-foreground">{definition.title}</h1>
        <Link href="/dashboard/app-builder" className="chip-link min-h-[44px] gap-1.5 text-xs" data-testid="app-run-back">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          {t("back")}
        </Link>
      </div>
      <nav className="flex flex-wrap gap-1" aria-label={t("screens")}>
        {definition.screens.map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => setScreenKey(s.key)}
            aria-pressed={s.key === screenKey}
            data-testid="app-run-screen"
            className={`min-h-[44px] rounded-item px-3 text-sm ${s.key === screenKey ? "bg-panel-hover text-foreground" : "text-muted hover:bg-panel-hover"}`}
          >
            {s.label}
          </button>
        ))}
      </nav>
      {publicPanel}
      {screen && collection ? (
        screen.kind === "form" ? (
          <RecordForm key={screen.key} api={api} screen={screen} collection={collection} onSaved={() => addToast(t("saved"))} onError={(m) => addToast(m, "error")} />
        ) : (
          <RecordList key={screen.key} api={api} collection={collection} onError={(m) => addToast(m, "error")} />
        )
      ) : (
        <p className="text-sm text-muted">{t("noScreens")}</p>
      )}
    </div>
  );
}

export function RecordForm({
  api,
  screen,
  collection,
  onSaved,
  onError,
}: {
  api: RecordsApi;
  screen: AppScreen;
  collection: AppCollection;
  onSaved: () => void;
  onError: (message: string) => void;
}) {
  const t = useTranslations("dashboard.appBuilder.run");
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [problem, setProblem] = useState<{ field: string; reason: string } | null>(null);
  const [saving, setSaving] = useState(false);
  // Never seen by a person (off-screen, out of the tab order); a script that fills every input fills it too.
  const [trap, setTrap] = useState("");
  const input = "input w-full min-h-[44px]";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const checked = readRecord(collection, values);
    if (!checked.ok) {
      setProblem({ field: checked.field, reason: checked.reason });
      return;
    }
    setProblem(null);
    setSaving(true);
    try {
      const response = await fetch(api.base, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...api.headers() },
        body: JSON.stringify({ collection: collection.key, data: checked.data, _hp: trap }),
      });
      const data = await response.json();
      if (!data.ok) {
        if (data.field) setProblem({ field: String(data.field), reason: String(data.code) });
        onError(data.code === "full" ? t("full", { limit: data.limit ?? 0 }) : t("notSaved"));
        return;
      }
      if (typeof data.visitorKey === "string") api.onKey?.(data.visitorKey);
      setValues({});
      onSaved();
    } catch {
      onError(t("notSaved"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="panel-frame relative space-y-3 p-4" data-testid="app-run-form" noValidate>
      <p className="text-sm font-semibold text-foreground">{screen.label}</p>
      <input type="text" name="ionexa-trap" value={trap} onChange={(e) => setTrap(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" className="pointer-events-none absolute h-px w-px overflow-hidden opacity-0" />
      {collection.fields.map((f) => {
        const id = `app-field-${f.key}`;
        const wrong = problem?.field === f.key;
        const value = values[f.key];
        const set = (v: string | boolean) => setValues({ ...values, [f.key]: v });
        return (
          <div key={f.key}>
            {f.type === "checkbox" ? (
              <label htmlFor={id} className="flex min-h-[44px] items-center gap-2 text-sm text-foreground">
                <input id={id} type="checkbox" checked={value === true} onChange={(e) => set(e.target.checked)} />
                {f.label}
                {f.required ? " *" : ""}
              </label>
            ) : (
              <>
                <label htmlFor={id} className="mb-1 block text-xs text-muted">
                  {f.label}
                  {f.required ? " *" : ""}
                </label>
                {f.type === "longText" ? (
                  <textarea id={id} rows={3} value={String(value ?? "")} onChange={(e) => set(e.target.value)} className={input} aria-invalid={wrong} />
                ) : f.type === "choice" ? (
                  <select id={id} value={String(value ?? "")} onChange={(e) => set(e.target.value)} className={input} aria-invalid={wrong}>
                    <option value="">—</option>
                    {(f.options ?? []).map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id={id}
                    type={f.type === "number" ? "number" : f.type === "date" ? "date" : f.type === "time" ? "time" : f.type === "email" ? "email" : f.type === "phone" ? "tel" : "text"}
                    value={String(value ?? "")}
                    onChange={(e) => set(e.target.value)}
                    className={input}
                    aria-invalid={wrong}
                  />
                )}
              </>
            )}
            {wrong ? <p className="mt-1 text-xs text-warning">{problem?.reason === "required" ? t("required") : t("invalid")}</p> : null}
          </div>
        );
      })}
      <button type="submit" disabled={saving} className="btn-outline w-full justify-center font-semibold" data-testid="app-run-submit">
        {saving ? t("saving") : t("submit")}
      </button>
    </form>
  );
}

export function RecordList({ api, collection, onError }: { api: RecordsApi; collection: AppCollection; onError: (message: string) => void }) {
  const t = useTranslations("dashboard.appBuilder.run");
  const locale = useLocale();
  const [rows, setRows] = useState<Row[] | null>(null);
  // A delete is two presses: the first arms it, the second removes the row for good.
  const [armed, setArmed] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`${api.base}?collection=${encodeURIComponent(collection.key)}`, { headers: api.headers() });
      const data = await response.json();
      if (!data.ok) throw new Error(String(data.code));
      setRows(data.records as Row[]);
    } catch {
      setRows([]);
      onError(t("notLoaded"));
    }
  }, [api, collection.key, onError, t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function remove(id: string) {
    if (armed !== id) {
      setArmed(id);
      return;
    }
    setArmed(null);
    const response = await fetch(`${api.base}?record=${id}`, { method: "DELETE", headers: api.headers() });
    const data = await response.json().catch(() => ({ ok: false }));
    if (!data.ok) onError(t("notDeleted"));
    else setRows((r) => (r ?? []).filter((x) => x.id !== id));
  }

  return (
    <div className="space-y-2" data-testid="app-run-list">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-foreground">
          {collection.label} {rows ? <span className="text-xs font-normal text-muted">({t("count", { count: rows.length })})</span> : null}
        </p>
        {api.csv ? (
          <a href={`${api.base}?collection=${encodeURIComponent(collection.key)}&format=csv`} className="chip-link min-h-[44px] gap-1.5 text-xs" data-testid="app-run-csv">
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            CSV
          </a>
        ) : null}
      </div>
      {rows === null ? (
        <p className="text-xs text-muted">{t("loading")}</p>
      ) : rows.length === 0 ? (
        <p className="text-xs text-muted">{t("empty")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead>
              <tr className="text-muted">
                {collection.fields.map((f) => (
                  <th key={f.key} className="whitespace-nowrap px-2 py-1 text-start font-medium">
                    {f.label}
                  </th>
                ))}
                <th className="px-2 py-1" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="odd:bg-panel" data-testid="app-run-row">
                  {recordCells(collection, r.data).map((cell, i) => (
                    <td key={i} className="whitespace-nowrap px-2 py-1 text-foreground">
                      {collection.fields[i]?.type === "date" ? dayLabel(cell, locale) : cell}
                    </td>
                  ))}
                  <td className="px-2 py-1 text-end">
                    <button type="button" onClick={() => void remove(r.id)} aria-label={t("delete")} title={t("delete")} className="chip-link min-h-[44px] gap-1.5" data-testid="app-run-delete">
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      {armed === r.id ? t("confirmDelete") : null}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
