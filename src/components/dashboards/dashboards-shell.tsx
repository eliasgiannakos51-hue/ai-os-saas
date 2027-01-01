"use client";

import { downloadCSV, toCSV } from "@/lib/download/table-csv";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, Bell, BellRing, Download, Table2, Trash2 } from "lucide-react";
import { ToolShell, OPTION, type ShellTurn } from "@/components/shell/tool-shell";
import { useCredits } from "@/components/credits/credits-context";
import { CostEstimateHint } from "@/components/credits/cost-estimate";
import { WorkController, stopWork } from "@/lib/work/client";
import { estimateForAction } from "@/lib/billing/estimate";
import { DEFAULTS } from "@/lib/billing/pricing-config";
import { DASH_MODEL, computeTile, dashSystemPrompt, profileTable, profileText, readDashboard, type Computed, type Dashboard, type Table, type Tile } from "@/lib/dashboards/spec";
import { sheetToTable } from "@/lib/dashboards/sources";
import type { SheetData } from "@/lib/sheets/engine";
import { BarChart, LineChart } from "@/components/dashboards/charts";
import { ClientLinkMenu } from "@/components/client-link/client-link-menu";
import { NumberAlertForm, type NumberAlert } from "@/components/dashboards/number-alert";
import type { LiveSource } from "@/lib/dashboards/source";
import { resolveBrowserTimeZone } from "@/lib/agents/cron-expression";

/**
 * DASHBOARDS (2026-12-23, behind "dashboards-tool"; lib/dashboards/spec.ts).
 * Data in (a CSV or Excel file, or a saved sheet), words in, a grid of big
 * numbers and charts out. The model chooses the tiles from the columns'
 * profile; every figure here is computed by computeTile from the whole
 * table, and each tile says how many rows it counted.
 *
 * `live` (the switch "dashboard-live"; docs/QUEUE.md DB49.2 and DB49.4): Finances, Sales and a saved sheet
 * are read again each time it opens, and a big number can be watched.
 */

type Saved = { id: string; title: string; updated_at: string };

export function DashboardsShell({ openId = null, link = false, live = false }: { openId?: string | null; link?: boolean; live?: boolean }) {
  const t = useTranslations("dashboard.dashboards"), tLive = useTranslations("dashboardLive");
  const tNames = useTranslations("dashboard.tools.names");
  const locale = useLocale();
  const { accountCreditPriceEur, planSlug, refresh: refreshCredits } = useCredits();
  const [turns, setTurns] = useState<ShellTurn[]>([]);
  const [running, setRunning] = useState(false);
  const [length, setLength] = useState(0);
  const [table, setTable] = useState<Table | null>(null);
  const [source, setSource] = useState("");
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [list, setList] = useState<Saved[]>([]);
  const [sheets, setSheets] = useState<Saved[]>([]);
  const [from, setFrom] = useState<LiveSource | null>(null), [readAt, setReadAt] = useState<Date | null>(null), [reading, setReading] = useState(false), [alerts, setAlerts] = useState<NumberAlert[]>([]), [watching, setWatching] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const savedIdRef = useRef<string | null>(null);
  savedIdRef.current = savedId;

  const say = (role: "user" | "tool", text: string) => setTurns((l) => [...l, { id: `${role}${l.length}`, role, text }]);
  const profile = useMemo(() => (table ? profileTable(table) : []), [table]);
  // Every key written out, so the message slicer can see which ones this screen needs.
  const kindName = { number: t("kind.number"), date: t("kind.date"), text: t("kind.text") };
  const number = useMemo(() => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }), [locale]);

  useEffect(() => {
    void fetch("/api/canvases?kind=dashboard").then((r) => r.json()).then((d: { ok?: boolean; canvases?: Saved[] }) => d.ok && setList(d.canvases ?? [])).catch(() => undefined);
    // Saved sheets are offered only to someone Sheets is open to; anyone else gets a 404 and no list.
    void fetch("/api/sheets").then((r) => r.json()).then((d: { ok?: boolean; sheets?: Saved[] }) => d.ok && setSheets(d.sheets ?? [])).catch(() => undefined);
  }, []);

  /** What is on the screen, stored now: a moment after the last change, and before a link of it is made. */
  async function saveNow(): Promise<boolean> {
    if (!dash || !table) return false;
    try {
      const id = savedIdRef.current;
      const r = await fetch(id ? `/api/canvases/${id}` : "/api/canvases", {
        method: id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "dashboard", title: dash.title || t("untitled"), content: { dashboard: dash, table, ...(from ? { from } : {}) } }),
      });
      const d = (await r.json()) as { ok?: boolean; canvas?: Saved };
      if (!d.ok || !d.canvas) throw new Error("save");
      if (!id) setSavedId(d.canvas.id);
      setSaveState("saved");
      return true;
    } catch {
      setSaveState("failed");
      return false;
    }
  }
  // Saved a moment after the last change, with its data, so reopening needs no file.
  useEffect(() => {
    if (!dash || !table) return;
    setSaveState("saving");
    const timer = window.setTimeout(() => void saveNow(), 1200);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dash, table]);
  // What is watched on this dashboard, once it has a number of its own.
  useEffect(() => {
    setAlerts([]); setWatching(null);
    if (live && from && savedId) void fetch(`/api/dashboards/alerts?canvas=${savedId}`).then((r) => r.json()).then((d: { ok?: boolean; alerts?: NumberAlert[] }) => d.ok && setAlerts(d.alerts ?? [])).catch(() => undefined);
  }, [live, from, savedId]);

  /** The data as it is now, from where it lives. */
  async function readLive(where: { kind: string; id: string | null; locale: string }): Promise<{ ok: true; table: Table; name: string; from: LiveSource } | { ok: false; code?: string }> {
    const q = new URLSearchParams({ kind: where.kind, locale: where.locale, zone: resolveBrowserTimeZone(), ...(where.id ? { id: where.id } : {}) });
    setReading(true);
    const d = await fetch(`/api/dashboards/live?${q}`).then((r) => r.json()).catch(() => null);
    setReading(false);
    if (d?.ok) setReadAt(new Date());
    return d ?? { ok: false };
  }
  async function fromOwn(kind: "finance" | "sales" | "sheet", id: string | null = null) {
    const d = await readLive({ kind, id, locale });
    if (!d.ok) return say("tool", d.code === "nothing" ? (kind === "sheet" ? t("errors.emptySheet") : tLive("nothing")) : t("errors.failed"));
    adoptTable(d.table, d.name, false, d.from);
  }
  async function again(where: LiveSource) {
    const d = await readLive(where);
    if (!d.ok) return say("tool", tLive("notRead"));
    setTable(d.table); setSource(d.name);
  }

  function adoptTable(next: Table, name: string, cut = false, where: LiveSource | null = null) {
    setTable(next);
    setFrom(where);
    if (!where) setReadAt(null);
    setSource(name);
    setDash(null);
    setSavedId(null);
    say("tool", `${t("dataReady", { rows: next.rows.length, columns: next.headers.length, name })}${cut ? ` ${t("dataCut")}` : ""}`);
  }

  async function readFiles(files: File[]) {
    const f = files[0];
    if (!f) return;
    const form = new FormData();
    form.append("file", f);
    const r = await fetch("/api/dashboards/read", { method: "POST", body: form }).then((x) => x.json()).catch(() => null);
    if (!r?.ok) return say("tool", r?.code === "too_large" ? t("errors.tooLarge") : t("errors.unreadable"));
    adoptTable(r.table as Table, String(r.name ?? f.name), r.truncated === true);
  }

  async function fromSheet(id: string, title: string) {
    if (live) return fromOwn("sheet", id);
    const r = await fetch(`/api/sheets/${id}`).then((x) => x.json()).catch(() => null);
    const data = r?.ok ? (r.sheet.books?.[1] as SheetData | undefined) : undefined;
    const tableFromSheet = data ? sheetToTable(data) : null;
    if (!tableFromSheet) return say("tool", t("errors.emptySheet"));
    adoptTable(tableFromSheet, title || t("sheet"));
  }

  async function open(id: string) {
    const r = await fetch(`/api/canvases/${id}`).then((x) => x.json()).catch(() => null);
    if (!r?.ok) return say("tool", t("errors.open"));
    const c = r.canvas.content as { dashboard: Dashboard; table: Table | null; tableCut: boolean; from?: LiveSource };
    if (!c.table) return say("tool", t("errors.noSavedData"));
    setTable(c.table);
    setSource(r.canvas.title);
    setDash(c.dashboard);
    setSavedId(id);
    setFrom(live ? c.from ?? null : null);
    setReadAt(null);
    if (live && c.from) await again(c.from);
  }

  // Opened by its address, once.
  const asked = useRef(false);
  useEffect(() => { if (openId && !asked.current) { asked.current = true; void open(openId); } }); // eslint-disable-line react-hooks/exhaustive-deps

  async function send(text: string) {
    const said = text.trim();
    if (!said || running) return;
    say("user", said);
    if (!table) return say("tool", t("needData"));
    setRunning(true);
    const controller = new WorkController();
    abortRef.current = controller;
    const tile = selected ? dash?.tiles.find((x) => x.id === selected) ?? null : null;
    try {
      const response = await fetch("/api/dashboards", {
        method: "POST",
        headers: controller.headers({ "Content-Type": "application/json" }),
        signal: controller.signal,
        body: JSON.stringify({ said, profile, rows: table.rows.length, tile, locale, ...(live ? { live: true } : {}) }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; code?: string; dashboard?: Dashboard } | null;
      if (!response.ok || !data?.ok || !data.dashboard) {
        const code = data?.code ?? "";
        say("tool", code === "insufficient_credits" ? t("errors.credits") : code === "stopped" ? t("errors.stopped") : code === "nothing_drawn" ? t("errors.nothing") : response.status === 429 ? t("errors.busy") : t("errors.failed"));
        return;
      }
      // Re-read against this table's columns: what is drawn names only columns that are here.
      const fresh = readDashboard(data.dashboard, profile);
      if (tile && dash) {
        setDash({ ...dash, tiles: dash.tiles.map((x) => (x.id === tile.id ? fresh.tiles[0] ?? x : x)) });
        say("tool", t("tileChanged"));
      } else {
        setDash(fresh);
        setSelected(null);
        say("tool", t("made", { count: fresh.tiles.length }));
      }
    } catch {
      say("tool", controller.signal.aborted ? t("errors.stopped") : t("errors.failed"));
    } finally {
      setRunning(false);
      abortRef.current = null;
      void refreshCredits();
    }
  }

  // Through the one hardened exporter: a label from the person's own file
  // that starts with = + - @ is defused there, so it cannot run in Excel.
  // The byte-order mark lets Excel read Greek as Greek.
  function csvOf(tile: Tile, c: Computed): string {
    if (c.kind === "value") return "\uFEFF" + toCSV([tile.title], [[c.value]]);
    return "\uFEFF" + toCSV([tile.by ?? "", tile.title], c.points.map((p) => [p.label, p.value]));
  }

  function download(name: string, text: string) {
    downloadCSV(`${name.replace(/[^\p{L}\p{N} ._-]+/gu, "").trim() || "tile"}.csv`, text);
  }

  const estimate = useMemo(
    () => estimateForAction("dashboards", { model: DASH_MODEL, inputChars: dashSystemPrompt("en").length + length + profileText(profile, table?.rows.length ?? 0).length, planSlug }, DEFAULTS, accountCreditPriceEur ?? undefined),
    [length, profile, table, planSlug, accountCreditPriceEur]
  );

  const grid = dash && table ? (
    <div className="space-y-3" data-testid="dashboards-grid">
      <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted">
        <p>{t("from", { name: source, rows: table.rows.length })}{from && readAt ? ` ${tLive("readAt", { time: new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(readAt) })}` : ""}</p>
        {from && <button type="button" disabled={reading} onClick={() => void again(from)} data-testid="dashboards-again" className="inline-flex min-h-[44px] items-center text-foreground underline underline-offset-4 disabled:opacity-50">{tLive("again")}</button>}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {dash.tiles.map((tile) => {
          const c = computeTile(tile, table);
          const wide = tile.kind !== "number", watched = alerts.find((a) => a.tile_id === tile.id) ?? null, mayWatch = live && from !== null && savedId !== null && tile.kind === "number";
          const inside = tile.within && { day: tLive("withinDay"), week: tLive("withinWeek"), month: tLive("withinMonth"), year: tLive("withinYear") }[tile.within.period];
          return (
            <section
              key={tile.id}
              className={`group relative rounded-card bg-panel p-4 ring-1 transition-colors ${selected === tile.id ? "ring-foreground" : "ring-border/40 hover:ring-border"} ${wide ? "sm:col-span-2 xl:col-span-3" : ""}`}
              data-testid="dashboards-tile"
              data-kind={tile.kind}
            >
              <button type="button" onClick={() => setSelected(selected === tile.id ? null : tile.id)} className="block w-full text-start" aria-pressed={selected === tile.id}>
                <div className="pe-16"><p className="text-xs font-medium text-muted" dir="auto">{tile.title}</p></div>
                {c.kind === "value" ? (
                  <p className="mt-2 text-3xl font-semibold tabular-nums text-foreground" data-testid="dashboards-value">{number.format(c.value)}</p>
                ) : tile.kind === "line" ? (
                  <LineChart points={c.points} format={(v) => number.format(v)} />
                ) : tile.kind === "bar" ? (
                  <BarChart points={c.points} format={(v) => number.format(v)} />
                ) : (
                  <table className="mt-2 w-full text-sm">
                    <tbody>
                      {c.points.map((p) => (
                        <tr key={p.label} className="border-t border-border/30">
                          <td className="py-1.5 text-foreground" dir="auto">{p.label}</td>
                          <td className="py-1.5 text-end tabular-nums text-foreground">{number.format(p.value)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <p className="mt-2 text-[11px] text-muted">
                  {t("counted", { rows: c.rows })}
                  {c.kind === "series" && c.cut ? ` · ${t("cut", { count: c.cut })}` : ""}
                  {tile.filter ? ` · ${t("filtered", { column: tile.filter.column, value: tile.filter.equals })}` : ""}
                  {inside ? ` · ${inside}` : ""}
                </p>
              </button>
              {mayWatch && watching === tile.id && <NumberAlertForm key={watched?.id ?? "new"} canvas={savedId} tile={tile.id} title={tile.title} alert={watched} before={saveNow} onClose={() => setWatching(null)} onChange={(next) => setAlerts((all) => [...all.filter((a) => a.tile_id !== tile.id), ...(next ? [next] : [])])} />}
              <div className={`absolute end-2 top-2 flex gap-1 opacity-100 ${watched ? "" : "sm:opacity-0 sm:focus-within:opacity-100 sm:group-hover:opacity-100"}`}>
                {mayWatch && (
                  <button type="button" onClick={() => setWatching(watching === tile.id ? null : tile.id)} aria-expanded={watching === tile.id} data-testid="dashboards-watch" data-on={watched !== null} className="rounded-item p-2 text-muted hover:text-foreground" aria-label={tLive("watch", { what: tile.title })}>
                    {watched ? <BellRing className="h-4 w-4 text-foreground" aria-hidden="true" /> : <Bell className="h-4 w-4" aria-hidden="true" />}
                  </button>
                )}
                <button type="button" onClick={() => download(tile.title, csvOf(tile, c))} className="rounded-item p-2 text-muted hover:text-foreground" aria-label={t("tileCsv")}>
                  <Download className="h-4 w-4" aria-hidden="true" />
                </button>
                <button type="button" onClick={() => { setDash({ ...dash, tiles: dash.tiles.filter((x) => x.id !== tile.id) }); if (selected === tile.id) setSelected(null); }} className="rounded-item p-2 text-muted hover:text-foreground" aria-label={t("tileDelete")} data-testid="dashboards-tile-delete">
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </section>
          );
        })}
      </div>
      <p className="text-[11px] text-muted">{saveState === "saving" ? t("saving") : saveState === "saved" ? t("saved") : saveState === "failed" ? t("saveFailed") : t("honest")}</p>
    </div>
  ) : table ? (
    <div className="space-y-3" data-testid="dashboards-data">
      <p className="text-sm text-foreground">{t("dataReady", { rows: table.rows.length, columns: table.headers.length, name: source })}</p>
      <ul className="flex flex-wrap gap-1.5">
        {profile.map((p) => (
          <li key={p.name} className="rounded-item bg-panel px-2 py-1 text-xs text-foreground" dir="auto">
            {p.name} <span className="text-muted">· {kindName[p.kind]}</span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">{t("askNow")}</p>
    </div>
  ) : null;

  return (
    <ToolShell
      name={tNames("dashboards")}
      turns={turns}
      placeholder={!table ? t("placeholderNoData") : selected ? t("placeholderTile") : t("placeholder")}
      sending={running}
      onSend={(text) => void send(text)}
      onStop={() => stopWork(abortRef.current)}
      onLengthChange={setLength}
      attach={{ accept: ".csv,.tsv,.txt,.xlsx", label: t("attach"), onFiles: (files) => void readFiles(files) }}
      selection={selected && dash ? { label: dash.tiles.find((x) => x.id === selected)?.title ?? "", onClear: () => setSelected(null) } : null}
      empty={{
        heading: t("empty.heading"),
        why: t("empty.why"),
        examples: [
          { key: "sales", label: t("empty.examples.sales") },
          { key: "costs", label: t("empty.examples.costs") },
          { key: "customers", label: t("empty.examples.customers") },
        ],
        below: (
          <div className="mt-4 w-full max-w-sm space-y-3">
            {live ? (
              <div data-testid="dashboards-own">
                <p className="mb-1 text-xs text-muted">{tLive("own")}</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={reading} onClick={() => void fromOwn("finance")} data-testid="dashboards-finance" className="btn-quiet">{tLive("finance")}</button>
                  <button type="button" disabled={reading} onClick={() => void fromOwn("sales")} data-testid="dashboards-sales" className="btn-quiet">{tLive("sales")}</button>
                </div>
                <p className="mt-1.5 text-xs text-muted">{tLive("ownWhy")}</p>
              </div>
            ) : null}
            {sheets.length ? (
              <div>
                <p className="mb-1 text-xs text-muted">{t("fromSheets")}</p>
                <ul className="space-y-1" data-testid="dashboards-sheets">
                  {sheets.slice(0, 5).map((s) => (
                    <li key={s.id}>
                      <button type="button" onClick={() => void fromSheet(s.id, s.title)} className="flex min-h-[44px] w-full items-center gap-2 rounded-item px-3 text-start text-sm text-foreground hover:bg-panel-hover">
                        <Table2 className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                        <span className="truncate">{s.title || t("sheet")}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {list.length ? (
              <div>
                <p className="mb-1 text-xs text-muted">{t("savedList")}</p>
                <ul className="space-y-1" data-testid="dashboards-saved">
                  {list.slice(0, 8).map((s) => (
                    <li key={s.id}>
                      <button type="button" onClick={() => void open(s.id)} className="flex min-h-[44px] w-full items-center justify-between rounded-item px-3 text-start text-sm text-foreground hover:bg-panel-hover">
                        <span className="truncate">{s.title || t("untitled")}</span>
                        <ArrowRight className="h-4 w-4 shrink-0 text-muted rtl:rotate-180" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ),
      }}
      footer={!running && length > 0 && table ? <CostEstimateHint credits={estimate.estimatedCredits} /> : null}
      work={grid ? { title: dash?.title || source || t("untitled"), body: grid, actions: link && savedId ? <ClientLinkMenu kind="dashboard" id={savedId} before={saveNow} disabled={running} /> : undefined } : null}
      onCloseWork={() => { setDash(null); setTable(null); setSavedId(null); setSelected(null); setFrom(null); setReadAt(null); }}
    />
  );
}
