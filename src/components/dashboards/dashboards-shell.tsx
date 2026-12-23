"use client";

import { downloadCSV, toCSV } from "@/lib/download/table-csv";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, Download, Table2, Trash2 } from "lucide-react";
import { ToolShell, OPTION, type ShellTurn } from "@/components/shell/tool-shell";
import { useCredits } from "@/components/credits/credits-context";
import { CostEstimateHint } from "@/components/credits/cost-estimate";
import { WorkController, stopWork } from "@/lib/work/client";
import { estimateForAction } from "@/lib/billing/estimate";
import { DEFAULTS } from "@/lib/billing/pricing-config";
import { DASH_MODEL, computeTile, dashSystemPrompt, profileTable, profileText, readDashboard, type Computed, type Dashboard, type Table, type Tile } from "@/lib/dashboards/spec";
import { sheetToTable } from "@/lib/dashboards/sources";
import type { SheetData } from "@/lib/sheets/engine";

/**
 * DASHBOARDS (2026-12-23, behind "dashboards-tool"; lib/dashboards/spec.ts).
 * Data in (a CSV or Excel file, or a saved sheet), words in, a grid of big
 * numbers and charts out. The model chooses the tiles from the columns'
 * profile; every figure here is computed by computeTile from the whole
 * table, and each tile says how many rows it counted.
 */
const SHADE = ["rgb(var(--chart-1))", "rgb(var(--chart-2))", "rgb(var(--chart-4))", "rgb(var(--chart-3))", "rgb(var(--chart-5))"];

type Saved = { id: string; title: string; updated_at: string };

export function DashboardsShell() {
  const t = useTranslations("dashboard.dashboards");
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

  // Saved a moment after the last change, with its data, so reopening needs no file.
  useEffect(() => {
    if (!dash || !table) return;
    setSaveState("saving");
    const timer = window.setTimeout(async () => {
      try {
        const id = savedIdRef.current;
        const r = await fetch(id ? `/api/canvases/${id}` : "/api/canvases", {
          method: id ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind: "dashboard", title: dash.title || t("untitled"), content: { dashboard: dash, table } }),
        });
        const d = (await r.json()) as { ok?: boolean; canvas?: Saved };
        if (!d.ok || !d.canvas) throw new Error("save");
        if (!id) setSavedId(d.canvas.id);
        setSaveState("saved");
      } catch {
        setSaveState("failed");
      }
    }, 1200);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dash]);

  function adoptTable(next: Table, from: string, cut = false) {
    setTable(next);
    setSource(from);
    setDash(null);
    setSavedId(null);
    say("tool", `${t("dataReady", { rows: next.rows.length, columns: next.headers.length, name: from })}${cut ? ` ${t("dataCut")}` : ""}`);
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
    const r = await fetch(`/api/sheets/${id}`).then((x) => x.json()).catch(() => null);
    const data = r?.ok ? (r.sheet.books?.[1] as SheetData | undefined) : undefined;
    const tableFromSheet = data ? sheetToTable(data) : null;
    if (!tableFromSheet) return say("tool", t("errors.emptySheet"));
    adoptTable(tableFromSheet, title || t("sheet"));
  }

  async function open(id: string) {
    const r = await fetch(`/api/canvases/${id}`).then((x) => x.json()).catch(() => null);
    if (!r?.ok) return say("tool", t("errors.open"));
    const c = r.canvas.content as { dashboard: Dashboard; table: Table | null; tableCut: boolean };
    if (!c.table) return say("tool", t("errors.noSavedData"));
    setTable(c.table);
    setSource(r.canvas.title);
    setDash(c.dashboard);
    setSavedId(id);
  }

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
        body: JSON.stringify({ said, profile, rows: table.rows.length, tile, locale }),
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
      <p className="text-xs text-muted">{t("from", { name: source, rows: table.rows.length })}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {dash.tiles.map((tile) => {
          const c = computeTile(tile, table);
          const wide = tile.kind !== "number";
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
                </p>
              </button>
              <div className="absolute end-2 top-2 flex gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100">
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
      work={grid ? { title: dash?.title || source || t("untitled"), body: grid } : null}
      onCloseWork={() => { setDash(null); setTable(null); setSavedId(null); setSelected(null); }}
    />
  );
}

function LineChart({ points, format }: { points: { label: string; value: number }[]; format: (v: number) => string }) {
  const W = 560, H = 180, P = 28;
  const max = Math.max(1, ...points.map((p) => p.value)), min = Math.min(0, ...points.map((p) => p.value));
  const x = (i: number) => P + (points.length < 2 ? (W - 2 * P) / 2 : (i * (W - 2 * P)) / (points.length - 1));
  const y = (v: number) => H - P - ((v - min) / (max - min || 1)) * (H - 2 * P);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 h-44 w-full" style={{ direction: "ltr" }} role="img" aria-label={points.map((p) => `${p.label}: ${format(p.value)}`).join(", ")}>
      <line x1={P} y1={H - P} x2={W - P} y2={H - P} stroke="rgb(var(--border))" />
      <polyline points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(" ")} fill="none" stroke={SHADE[0]} strokeWidth={2.5} strokeLinejoin="round" />
      {points.map((p, i) => (
        <g key={p.label}>
          <circle cx={x(i)} cy={y(p.value)} r={3.5} fill={SHADE[0]}>
            <title>{`${p.label}: ${format(p.value)}`}</title>
          </circle>
          {points.length <= 12 || i % Math.ceil(points.length / 12) === 0 ? (
            <text x={x(i)} y={H - 8} textAnchor="middle" fontSize={10} fill="rgb(var(--muted))">{p.label}</text>
          ) : null}
        </g>
      ))}
      <text x={P} y={14} fontSize={10} fill="rgb(var(--muted))">{format(max)}</text>
    </svg>
  );
}

function BarChart({ points, format }: { points: { label: string; value: number }[]; format: (v: number) => string }) {
  const max = Math.max(1, ...points.map((p) => Math.abs(p.value)));
  return (
    <ul className="mt-2 space-y-1.5" aria-label={points.map((p) => `${p.label}: ${format(p.value)}`).join(", ")}>
      {points.map((p, i) => (
        <li key={p.label} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-2 text-xs">
          <span className="truncate text-foreground" dir="auto" title={p.label}>{p.label}</span>
          <span className="h-3 rounded-full bg-border/30">
            <span className="block h-3 rounded-full" style={{ width: `${(Math.abs(p.value) / max) * 100}%`, background: SHADE[i % 2 === 0 ? 0 : 1] }} />
          </span>
          <span className="tabular-nums text-foreground">{format(p.value)}</span>
        </li>
      ))}
    </ul>
  );
}
