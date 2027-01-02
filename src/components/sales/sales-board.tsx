"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Bell, ChevronDown } from "lucide-react";
import { SalesMessage } from "@/components/sales/sales-message";
import { useToast } from "@/components/toast/toast-context";
import { createClient } from "@/lib/supabase/client";
import { LEAD_STAGES, type LeadStage } from "@/lib/sales/stages";
import { CHANCES, QUIET_DAYS, columnsOf, expectedOf, isOpen, quietOf, readValue, wonShare, type BoardLead, type Chances, type OpenStage } from "@/lib/sales/pipeline";

const day = (iso: string) => { const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };

/**
 * SALES AS A BOARD (lib/sales/pipeline.ts), behind "sales-board": a column for each stage with what it is worth, a card for
 * each contact. A card is dragged to another column with a mouse, or opened and moved with its list. What may be expected is
 * worked out here from the amounts the person wrote and the chances over the columns, which are theirs to change.
 */
export function SalesBoard({ leads, chances: kept, currency, drafts }: { leads: BoardLead[]; chances: Chances; currency: string; drafts: boolean }) {
  const t = useTranslations("salesBoard"), tStage = useTranslations("dashboard.sales"), locale = useLocale(), router = useRouter(), { addToast } = useToast();
  const [rows, setRows] = useState(leads), [chances, setChances] = useState(kept), [open, setOpen] = useState<string | null>(null), [busy, setBusy] = useState<string | null>(null), [dragged, setDragged] = useState<string | null>(null), [over, setOver] = useState<LeadStage | null>(null);
  useEffect(() => setRows(leads), [leads]);
  const LABEL: Record<LeadStage, string> = { new: tStage("stages.new"), contacted: tStage("stages.contacted"), meeting: tStage("stages.meeting"), proposal: tStage("stages.proposal"), won: tStage("stages.won"), lost: tStage("stages.lost") };
  const money = useMemo(() => { const f = new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 0 }); return (n: number) => f.format(n); }, [locale, currency]);
  const columns = columnsOf(rows), expected = expectedOf(rows, chances), share = wonShare(rows), quiet = quietOf(rows, Date.now());

  async function send(id: string, method: "PATCH" | "POST", body?: Record<string, unknown>): Promise<boolean> {
    setBusy(id);
    const d = await fetch(`/api/sales/${id}`, { method, headers: { "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }).then((r) => r.json()).catch(() => null);
    setBusy(null);
    if (!d?.ok) { addToast(d?.code === "bad_value" ? t("badValue") : d?.code === "bad_reminder" ? tStage("badReminder") : t("failed"), "error"); return false; }
    setRows((all) => all.map((l) => (l.id === id ? { ...l, ...(d.lead as BoardLead), value: d.lead.value === null ? null : Number(d.lead.value) } : l)));
    router.refresh();
    return true;
  }
  const move = (id: string, stage: LeadStage) => { if (rows.find((l) => l.id === id)?.stage !== stage) void send(id, "PATCH", { stage }); };
  async function chance(stage: OpenStage, percent: number) {
    const next = { ...chances, [stage]: percent };
    setChances(next);
    const { error } = await createClient().auth.updateUser({ data: { sales_chances: next } });
    if (error) addToast(t("failed"), "error");
  }

  return (
    <div data-testid="sales-board" className="mb-8">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div data-testid="sales-expected">
          <p className="text-[13px] text-muted">{t("expected")}</p>
          <p className="text-2xl font-semibold tabular-nums text-foreground">{money(expected.value)}</p>
          <p className="text-[13px] text-muted">{expected.counted > 1 ? t("range", { low: money(expected.low), high: money(expected.high), total: money(expected.total) }) : expected.counted === 1 ? t("one", { total: money(expected.total) }) : t("noAmounts")}</p>
          {expected.counted > 0 && expected.noValue > 0 && <p className="text-[13px] text-muted">{t("noValue", { count: expected.noValue })}</p>}
        </div>
        {share && <p data-testid="sales-share" className="max-w-xs text-[13px] text-muted">{t("share", { won: share.won, closed: share.closed, percent: share.percent })}</p>}
      </div>

      {quiet.length > 0 && (
        <details data-testid="sales-quiet" className="mt-4">
          <summary className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-foreground"><ChevronDown className="h-4 w-4 text-muted" aria-hidden="true" />{t("quiet", { count: quiet.length, days: QUIET_DAYS })}</summary>
          <ul className="row-list">
            {quiet.slice(0, 20).map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-x-3 py-1 text-sm">
                <button type="button" data-testid="sales-quiet-open" onClick={() => { setOpen(l.id); document.getElementById(`lead-${l.id}`)?.scrollIntoView({ block: "center", inline: "center" }); }} className="min-h-[44px] min-w-0 flex-1 truncate text-start text-foreground hover:underline">{l.lead_name}</button>
                <span className="text-[13px] text-muted">{LABEL[l.stage]} · {t("daysQuiet", { count: l.days })}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="-mx-4 mt-4 flex snap-x gap-3 overflow-x-auto px-4 pb-3 sm:mx-0 sm:px-0" data-testid="sales-columns">
        {columns.map((c) => (
          <section
            key={c.stage}
            aria-label={LABEL[c.stage]}
            data-testid="sales-column"
            data-stage={c.stage}
            onDragOver={(e) => { if (dragged) { e.preventDefault(); setOver(c.stage); } }}
            onDragLeave={() => setOver((was) => (was === c.stage ? null : was))}
            onDrop={(e) => { e.preventDefault(); if (dragged) move(dragged, c.stage); setDragged(null); setOver(null); }}
            className={`w-[17rem] shrink-0 snap-start rounded-card p-2 ${over === c.stage ? "bg-panel-hover" : "bg-panel"}`}
          >
            <header className="flex min-h-[44px] items-center justify-between gap-2 px-1">
              <h2 className="text-sm font-semibold text-foreground">{LABEL[c.stage]} <span className="font-normal text-muted">{c.leads.length}</span></h2>
              <span className="text-[13px] tabular-nums text-muted">{c.sum > 0 ? money(c.sum) : ""}</span>
            </header>
            {isOpen(c.stage) && <Chance stage={c.stage} label={LABEL[c.stage]} percent={chances[c.stage]} onChange={chance} />}
            <ul className="mt-1 space-y-2">
              {c.leads.map((l) => (
                <li
                  key={l.id}
                  id={`lead-${l.id}`}
                  data-testid="sales-card"
                  draggable={open !== l.id && busy === null}
                  onDragStart={(e) => { setDragged(l.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", l.id); }}
                  onDragEnd={() => { setDragged(null); setOver(null); }}
                  className={`rounded-item bg-background p-3 ${dragged === l.id || busy === l.id ? "opacity-50" : ""}`}
                >
                  <button type="button" aria-expanded={open === l.id} data-testid="sales-open" onClick={() => setOpen((was) => (was === l.id ? null : l.id))} className="block min-h-[44px] w-full text-start">
                    <span dir="auto" className="block break-words text-sm text-foreground">{l.lead_name}</span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px] tabular-nums text-muted">
                      {l.value ? <span>{money(l.value)}</span> : null}
                      {l.remind_at && <span className="inline-flex items-center gap-1"><Bell className="h-3 w-3" aria-hidden="true" />{new Date(l.remind_at).toLocaleDateString(locale, { day: "numeric", month: "short" })}</span>}
                    </span>
                    {open !== l.id && l.next_steps && <span dir="auto" className="mt-1 line-clamp-2 block text-[13px] leading-snug text-muted">{l.next_steps}</span>}
                  </button>
                  {open === l.id && <Details key={`${l.stage}${l.value}${l.next_steps}${l.remind_at}`} lead={l} labels={LABEL} money={money} busy={busy !== null} drafts={drafts} onSave={(change) => send(l.id, "PATCH", change)} onIncome={() => send(l.id, "POST")} />}
                </li>
              ))}
            </ul>
            {c.leads.length === 0 && <p className="px-1 py-3 text-[13px] text-muted">{t("nobody")}</p>}
          </section>
        ))}
      </div>
    </div>
  );
}

/** The chance of a stage, in a field over its column: kept when it is left. */
function Chance({ stage, label, percent, onChange }: { stage: OpenStage; label: string; percent: number; onChange: (stage: OpenStage, percent: number) => Promise<void> }) {
  const t = useTranslations("salesBoard"), [typed, setTyped] = useState(String(percent));
  useEffect(() => setTyped(String(percent)), [percent]);
  const leave = () => { const n = Number(typed); if (typed !== "" && Number.isInteger(n) && n >= 0 && n <= 100) { if (n !== percent) void onChange(stage, n); } else setTyped(String(percent)); };
  return (
    <label className="flex min-h-[44px] items-center gap-1.5 px-1 text-[13px] text-muted lg:min-h-8">
      {t("chance")}
      <input inputMode="numeric" value={typed} aria-label={t("chanceOf", { stage: label })} data-testid="sales-chance" onChange={(e) => setTyped(e.target.value.replace(/\D/g, "").slice(0, 3))} onBlur={leave} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} className="h-11 w-12 rounded-item bg-background px-2 text-end text-base tabular-nums text-foreground lg:h-8 lg:text-[13px]" />%
      {percent === CHANCES[stage] && <span>{t("assumed")}</span>}
    </label>
  );
}

function Details({ lead, labels, money, busy, drafts, onSave, onIncome }: { lead: BoardLead; labels: Record<LeadStage, string>; money: (n: number) => string; busy: boolean; drafts: boolean; onSave: (change: Record<string, unknown>) => Promise<boolean>; onIncome: () => Promise<boolean> }) {
  const t = useTranslations("salesBoard"), tStage = useTranslations("dashboard.sales");
  const [value, setValue] = useState(lead.value === null ? "" : String(lead.value)), [next, setNext] = useState(lead.next_steps ?? ""), [remind, setRemind] = useState(lead.remind_at ? day(lead.remind_at) : "");
  const amount = readValue(value), changed: Record<string, unknown> = {
    ...(amount !== lead.value ? { value } : {}),
    ...(next.trim() !== (lead.next_steps ?? "") ? { nextSteps: next } : {}),
    ...(remind !== (lead.remind_at ? day(lead.remind_at) : "") ? { remindAt: remind ? new Date(`${remind}T09:00:00`).toISOString() : null } : {}),
  };
  const field = "input mt-1 w-full";
  return (
    <div data-testid="sales-details" className="mt-2 space-y-3">
      <label className="block text-[13px] text-muted">{tStage("moveTo")}
        <select value={lead.stage} disabled={busy} data-testid="sales-card-stage" onChange={(e) => void onSave({ stage: e.target.value })} className={field}>{LEAD_STAGES.map((s) => <option key={s} value={s}>{labels[s]}</option>)}</select>
      </label>
      <label className="block text-[13px] text-muted">{t("worth")}<input inputMode="decimal" value={value} disabled={busy} aria-invalid={amount === undefined} data-testid="sales-value" onChange={(e) => setValue(e.target.value)} className={field} /></label>
      <label className="block text-[13px] text-muted">{t("next")}<textarea dir="auto" rows={3} value={next} maxLength={2000} disabled={busy} data-testid="sales-next" onChange={(e) => setNext(e.target.value)} className={field} /></label>
      {isOpen(lead.stage) && <label className="block text-[13px] text-muted">{tStage("remind")}<input type="date" value={remind} min={day(new Date(Date.now() + 86_400_000).toISOString())} disabled={busy} data-testid="sales-card-remind" onChange={(e) => setRemind(e.target.value)} className={field} /></label>}
      <button type="button" disabled={busy || amount === undefined || Object.keys(changed).length === 0} data-testid="sales-save" onClick={() => void onSave(changed)} className="btn-outline">{t("save")}</button>
      {lead.stage === "won" && Boolean(lead.value) && (lead.income_id ? <p data-testid="sales-in-finances" className="text-[13px] text-muted">{t("inFinances")}</p> : <button type="button" disabled={busy} data-testid="sales-income" onClick={() => void onIncome()} className="btn-quiet">{t("toFinances", { amount: money(lead.value!) })}</button>)}
      {drafts && <SalesMessage key={lead.stage} id={lead.id} name={lead.lead_name} stage={lead.stage} />}
    </div>
  );
}
