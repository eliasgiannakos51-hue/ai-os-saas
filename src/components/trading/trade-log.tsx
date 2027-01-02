"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ImagePlus, X } from "lucide-react";
import { uploadFile } from "@/lib/files/upload-file";
import { FEW, byHour, byWeekday, clock, repeatsOf, type LogTrade, type Repeat, type Tally } from "@/lib/trading/habits";

const SHOWN = 30;

/**
 * THE LOG, IN THE TRADING JOURNAL (lib/trading/habits.ts), behind "trade-log": by day and by hour, what stands out in the
 * trades that won and in those that lost, and each trade with its notes and a picture of its chart. `pictures`: the table can
 * keep them (20270131000000_trade_picture.sql).
 */
export function TradeLog({ trades, pictures, currency }: { trades: LogTrade[]; pictures: boolean; currency: string }) {
  const t = useTranslations("tradeLog"), locale = useLocale();
  // BY THE CLOCK OF WHO READS: on the server it would be the server's, and the two would not agree.
  const [here, setHere] = useState(false), [all, setAll] = useState(false);
  useEffect(() => setHere(true), []);
  const days = useMemo(() => { const f = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" }); return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2024, 0, 1 + i)))); }, [locale]);
  const money = useMemo(() => { const f = new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 2 }); return (n: number) => f.format(n); }, [locale, currency]);
  const hour = (h: number) => `${String(h).padStart(2, "0")}:00`, newest = useMemo(() => [...trades].reverse(), [trades]), found = useMemo(() => repeatsOf(trades), [trades]);
  if (!here) return null;
  const say = (r: Repeat): string => r.kind === "weekday" ? days[Number(r.value)]! : r.kind === "hours" ? t("between", { from: hour(Number(r.value)), to: hour(Number(r.value) + 4) }) : r.kind === "direction" ? (r.value === "long" ? t("long") : t("short")) : r.kind === "symbol" ? r.value : r.value === "hour" ? t("held.hour") : r.value === "day" ? t("held.day") : t("held.longer");
  const list = (title: string, rs: Repeat[], id: string) => rs.length > 0 && (
    <div data-testid={id}>
      <h4 className="text-[13px] text-muted">{title}</h4>
      <ul className="mt-1 space-y-1 text-sm text-foreground">{rs.map((r) => <li key={`${r.kind}${r.value}`}>{t("says", { what: say(r), percent: r.percent, trades: r.trades, rest: r.rest })}{r.few && <span className="text-muted"> {t("few", { least: FEW })}</span>}</li>)}</ul>
    </div>
  );
  const table = (title: string, rows: Tally[], name: (k: number) => string, id: string) => rows.length > 0 && (
    <section className="min-w-0">
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <table data-testid={id} className="mt-2 w-full text-sm tabular-nums">
        <thead><tr className="text-[13px] text-muted"><th scope="col" className="py-1 text-start font-normal"><span className="sr-only">{title}</span></th><th scope="col" className="py-1 text-end font-normal">{t("trades")}</th><th scope="col" className="py-1 text-end font-normal">{t("won")}</th><th scope="col" className="py-1 text-end font-normal">{t("net")}</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.key}><th scope="row" className="py-1 text-start font-normal text-foreground">{name(r.key)}</th><td className="py-1 text-end text-muted">{r.trades}</td><td className="py-1 text-end text-muted">{r.trades >= 5 ? `${Math.round((r.won / r.trades) * 100)}%` : "–"}</td><td className={`py-1 text-end ${r.net < 0 ? "text-danger" : "text-foreground"}`}>{money(r.net)}</td></tr>)}</tbody>
      </table>
    </section>
  );
  return (
    <div data-testid="trade-log" className="mt-8 space-y-8">
      <div className="grid gap-8 md:grid-cols-2">{table(t("byDay"), byWeekday(trades), (k) => days[k]!, "trade-days")}{table(t("byHour"), byHour(trades), hour, "trade-hours")}</div>
      <section data-testid="trade-repeats">
        <h3 className="text-sm font-semibold text-foreground">{t("repeats")}</h3>
        {found.more.length + found.less.length === 0 ? <p className="mt-1 text-sm text-muted">{t("nothing")}</p> : <div className="mt-2 grid gap-4 md:grid-cols-2">{list(t("inWon"), found.more, "trade-more")}{list(t("inLost"), found.less, "trade-less")}</div>}
        <p className="mt-2 text-[13px] text-muted">{t("only")}</p>
      </section>
      <section>
        <h3 className="text-sm font-semibold text-foreground">{t("each")}</h3>
        <ul className="row-list mt-1">{newest.slice(0, all ? newest.length : SHOWN).map((x) => <Entry key={x.id} trade={x} pictures={pictures} money={money} />)}</ul>
        {!all && newest.length > SHOWN && <button type="button" data-testid="trade-all" onClick={() => setAll(true)} className="btn-quiet mt-2">{t("all", { count: newest.length })}</button>}
      </section>
    </div>
  );
}

function Entry({ trade, pictures, money }: { trade: LogTrade; pictures: boolean; money: (n: number) => string }) {
  const t = useTranslations("tradeLog"), locale = useLocale(), picker = useRef<HTMLInputElement>(null);
  const [notes, setNotes] = useState(trade.notes ?? ""), kept = useRef(trade.notes ?? ""), [picture, setPicture] = useState(trade.picture), [state, setState] = useState<"saving" | "saved" | "failed" | "uploading" | "no_picture" | null>(null);
  const c = clock(trade), when = trade.at ? new Date(trade.at).toLocaleString(locale, { dateStyle: "medium", ...(c?.hour === null ? {} : { timeStyle: "short" as const }), ...(trade.brought || c?.hour === null ? { timeZone: "UTC" } : {}) }) : t("noDate");
  const patch = (body: Record<string, unknown>) => fetch(`/api/trading/${trade.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).then((d) => d?.ok === true).catch(() => false);
  async function leave() { if (notes.trim() === kept.current) return; setState("saving"); const ok = await patch({ notes }); if (ok) kept.current = notes.trim(); setState(ok ? "saved" : "failed"); }
  async function attach(file: File | undefined) {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) return setState("no_picture");
    setState("uploading");
    const up = await uploadFile(file, { error: "", storageMissing: "", storagePolicy: "" }, { anyType: true }).catch(() => null), ok = up?.ok === true && (await patch({ picture: up.file.id }));
    if (ok && up?.ok) setPicture(up.file.id);
    setState(ok ? null : "failed");
  }
  return (
    <li data-testid="trade-entry" className="py-3">
      <div className="flex flex-wrap items-center gap-x-3 text-sm">
        <span className="font-medium text-foreground">{trade.symbol}</span>
        {trade.direction && <span className="text-muted">{trade.direction.toLowerCase() === "long" ? t("long") : trade.direction.toLowerCase() === "short" ? t("short") : trade.direction}</span>}
        <span className="text-[13px] text-muted">{when}</span>
        <span className={`ms-auto tabular-nums ${trade.net !== null && trade.net < 0 ? "text-danger" : "text-foreground"}`}>{trade.net === null ? "" : money(trade.net)}</span>
      </div>
      <div className="mt-1 flex items-start gap-2">
        <textarea dir="auto" rows={Math.max(1, notes.split("\n").length)} value={notes} maxLength={4000} placeholder={t("notes")} aria-label={t("notesOf", { symbol: trade.symbol })} data-testid="trade-notes" onChange={(e) => setNotes(e.target.value)} onBlur={() => void leave()} className="min-h-[44px] min-w-0 flex-1 resize-none bg-transparent py-2.5 text-sm text-body outline-none [field-sizing:content] placeholder:text-muted" />
        {pictures && !picture && (
          <>
            <input ref={picker} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" tabIndex={-1} aria-hidden="true" data-testid="trade-pick" onChange={(e) => { void attach(e.target.files?.[0]); e.target.value = ""; }} />
            <button type="button" disabled={state === "uploading"} aria-label={t("addPicture", { symbol: trade.symbol })} title={t("picture")} data-testid="trade-picture-add" onClick={() => picker.current?.click()} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-item text-muted hover:text-foreground disabled:opacity-40"><ImagePlus className="h-4 w-4" aria-hidden="true" /></button>
          </>
        )}
      </div>
      {picture && (
        <div className="relative mt-1 w-fit max-w-full">
          <a href={`/api/trading/${trade.id}`} target="_blank" rel="noreferrer">
            {/* eslint-disable-next-line @next/next/no-img-element -- a signed address that lives a minute: nothing to optimise and nothing to keep */}
            <img key={picture} src={`/api/trading/${trade.id}#${picture}`} alt={t("pictureOf", { symbol: trade.symbol })} loading="lazy" data-testid="trade-picture" className="max-h-64 max-w-full rounded-item" />
          </a>
          <button type="button" aria-label={t("removePicture")} data-testid="trade-picture-off" onClick={() => void patch({ picture: null }).then((ok) => { if (ok) setPicture(null); else setState("failed"); })} className="absolute end-1 top-1 inline-flex h-11 w-11 items-center justify-center rounded-item bg-background/80 text-foreground"><X className="h-4 w-4" aria-hidden="true" /></button>
        </div>
      )}
      {state && <p role="status" data-testid="trade-state" className={`text-[13px] ${state === "failed" || state === "no_picture" ? "text-danger" : "text-muted"}`}>{state === "saving" ? t("saving") : state === "saved" ? t("saved") : state === "uploading" ? t("uploading") : state === "no_picture" ? t("noPicture") : t("failed")}</p>}
    </li>
  );
}
