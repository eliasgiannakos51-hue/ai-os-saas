"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, Plus, Trash2, X } from "lucide-react";
import { dayNames, priceText, readPrice, type Product, type Proposal, type Span } from "@/lib/business/profile";

/** The pieces of «Η επιχείρησή μου» (components/business/business-desk.tsx): each shows one thing of the profile and hands back what it became. */
export const INPUT = "min-h-[44px] w-full min-w-0 rounded-item bg-panel px-3 text-sm text-foreground placeholder:text-muted";
export const ICON = "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-item text-muted hover:bg-panel-hover hover:text-foreground";

export function Part({ id, title, why, children }: { id: string; title: string; why?: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`business-${id}`} data-testid={`business-${id}-part`} className="py-6">
      <h2 id={`business-${id}`} className="text-base font-semibold text-foreground">{title}</h2>
      {why && <p className="mt-1 text-[13px] leading-relaxed text-muted">{why}</p>}
      <div className="mt-4 grid gap-3">{children}</div>
    </section>
  );
}
export function Said({ name, label, value, onChange, rows, most, type = "text", placeholder }: { name: string; label: string; value: string; onChange: (v: string) => void; rows?: number; most: number; type?: string; placeholder?: string }) {
  const shared = { id: `business-${name}-field`, value, maxLength: most, placeholder, "data-testid": `business-${name}`, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(e.target.value) };
  return (
    <div className="grid gap-1.5">
      <label htmlFor={shared.id} className="text-[13px] text-muted">{label}</label>
      {rows ? <textarea {...shared} rows={rows} className={`${INPUT} resize-y py-2.5 leading-relaxed`} /> : <input {...shared} type={type} className={INPUT} />}
    </div>
  );
}

/** A price is typed as the person writes it, «2,80», and read when they leave it: half a number is never stored as one. */
function PriceField({ product, currency, onChange }: { product: Product; currency: string; onChange: (price: number | null) => void }) {
  const t = useTranslations("business"), locale = useLocale();
  const shown = (n: number | null) => (n === null ? "" : new Intl.NumberFormat(locale, { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, useGrouping: false }).format(n));
  const [typed, setTyped] = useState(shown(product.price)), [here, setHere] = useState(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a price that came from elsewhere is shown; one being typed is left alone
  useEffect(() => { if (!here) setTyped(shown(product.price)); }, [product.price, locale]);
  const leave = () => { setHere(false); const n = readPrice(typed); setTyped(shown(n)); if (n !== product.price) onChange(n); };
  return <input inputMode="decimal" data-testid="business-price" aria-label={t("prices.priceOf", { name: product.name })} value={typed} placeholder={priceText(0, currency, locale).replace(/\d/g, "–")} onFocus={() => setHere(true)} onChange={(e) => setTyped(e.target.value)} onBlur={leave} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} className={`${INPUT} max-w-[104px] text-end tabular-nums`} />;
}

const LONG = 12;
export function PriceList({ products, currency, onChange }: { products: Product[]; currency: string; onChange: (next: Product[]) => void }) {
  const t = useTranslations("business"), [look, setLook] = useState(""), [name, setName] = useState(""), [price, setPrice] = useState("");
  const put = (id: string, change: Partial<Product>) => onChange(products.map((p) => (p.id === id ? { ...p, ...change } : p)));
  const shown = look.trim() ? products.filter((p) => p.name.toLocaleLowerCase().includes(look.trim().toLocaleLowerCase())) : products;
  const add = () => { if (!name.trim()) return; onChange([...products, { id: `n${Date.now().toString(36)}`, name: name.trim(), price: readPrice(price), note: "" }]); setName(""); setPrice(""); };
  return (
    <>
      {products.length > LONG && <input type="search" value={look} onChange={(e) => setLook(e.target.value)} aria-label={t("prices.search")} placeholder={t("prices.search")} className={INPUT} />}
      <ul className="grid gap-3">
        {shown.map((p) => (
          <li key={p.id} data-testid="business-product" className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2 gap-y-1">
            <input value={p.name} maxLength={120} aria-label={t("prices.name")} onChange={(e) => put(p.id, { name: e.target.value })} className={INPUT} />
            <PriceField product={p} currency={currency} onChange={(n) => put(p.id, { price: n })} />
            <button type="button" aria-label={t("prices.remove", { name: p.name })} onClick={() => onChange(products.filter((x) => x.id !== p.id))} className={ICON}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
            <input value={p.note} maxLength={200} aria-label={t("prices.noteOf", { name: p.name })} placeholder={t("prices.note")} onChange={(e) => put(p.id, { note: e.target.value })} className="col-span-2 min-h-[44px] w-full min-w-0 bg-transparent px-3 text-[13px] text-muted placeholder:text-muted" />
          </li>
        ))}
      </ul>
      <form data-testid="business-add" onSubmit={(e) => { e.preventDefault(); add(); }} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2">
        <input value={name} maxLength={120} data-testid="business-new-name" aria-label={t("prices.newName")} placeholder={t("prices.newName")} onChange={(e) => setName(e.target.value)} className={INPUT} />
        <input inputMode="decimal" value={price} data-testid="business-new-price" aria-label={t("prices.newPrice")} placeholder={t("prices.newPrice")} onChange={(e) => setPrice(e.target.value)} className={`${INPUT} max-w-[104px] text-end tabular-nums`} />
        <button type="submit" disabled={!name.trim()} aria-label={t("prices.add")} data-testid="business-new-add" className={`${ICON} disabled:opacity-40`}><Plus className="h-4 w-4" aria-hidden="true" /></button>
      </form>
    </>
  );
}

const USUAL: Span = { from: "09:00", to: "17:00" };
export function HoursEditor({ hours, onChange }: { hours: Span[][] | null; onChange: (h: Span[][] | null) => void }) {
  const t = useTranslations("business"), days = dayNames(useLocale());
  if (!hours) return <button type="button" data-testid="business-hours-start" onClick={() => onChange(Array.from({ length: 7 }, (_, i) => (i < 5 ? [{ ...USUAL }] : [])))} className="btn-outline justify-self-start">{t("hours.start")}</button>;
  const put = (day: number, spans: Span[]) => onChange(hours.map((h, i) => (i === day ? spans : h)));
  return (
    <>
      {hours.map((spans, day) => (
        <div key={day} data-testid="business-day" className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <label className="flex min-h-[44px] w-[132px] items-center gap-2.5 text-sm text-foreground">
            <input type="checkbox" checked={spans.length > 0} onChange={(e) => put(day, e.target.checked ? [{ ...(hours.find((h) => h.length)?.[0] ?? USUAL) }] : [])} className="h-4 w-4 accent-foreground" />
            {days[day]}
          </label>
          {spans.length === 0 && <span className="text-sm text-muted">{t("card.closed")}</span>}
          {spans.map((s, i) => (
            <span key={i} className="inline-flex items-center gap-1">
              {(["from", "to"] as const).map((end) => <input key={end} type="time" value={s[end]} aria-label={t(end === "from" ? "hours.from" : "hours.to", { day: days[day] })} onChange={(e) => { if (e.target.value) put(day, spans.map((x, j) => (j === i ? { ...x, [end]: e.target.value } : x))); }} className="min-h-[44px] rounded-item bg-panel px-2 text-sm tabular-nums text-foreground" />)}
              {spans.length > 1 && <button type="button" aria-label={t("hours.less", { day: days[day] })} onClick={() => put(day, spans.filter((_, j) => j !== i))} className={ICON}><X className="h-4 w-4" aria-hidden="true" /></button>}
            </span>
          ))}
          {spans.length === 1 && <button type="button" aria-label={t("hours.more", { day: days[day] })} title={t("hours.more", { day: days[day] })} onClick={() => put(day, [{ from: spans[0].from, to: "14:00" }, { from: "17:30", to: "21:00" }])} className={ICON}><Plus className="h-4 w-4" aria-hidden="true" /></button>}
        </div>
      ))}
    </>
  );
}

/** What was read somewhere: every thing on its own, ticked, and nothing of it is in the profile before the press. */
export function Found({ list, onKeep, onLeave }: { list: Proposal[]; onKeep: (kept: Proposal[]) => void; onLeave: () => void }) {
  const t = useTranslations("business"), [off, setOff] = useState<Set<string>>(new Set());
  const named: Record<string, string> = { name: t("fields.name"), kind: t("fields.kind"), about: t("fields.about"), address: t("fields.address"), phone: t("fields.phone"), email: t("fields.email"), tone: t("fields.tone"), hours: t("hours.title"), colours: t("look.colours"), links: t("fields.link"), products: t("prices.one"), faq: t("faq.one") };
  const kept = list.filter((p) => !off.has(p.id));
  const turn = (id: string) => setOff((o) => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n; });
  return (
    <section data-testid="business-found" aria-labelledby="business-found-title" className="rounded-card bg-panel p-5">
      <h2 id="business-found-title" className="text-base font-semibold text-foreground">{t("found.title", { count: list.length })}</h2>
      <p className="mt-1 text-[13px] leading-relaxed text-muted">{t("found.why")}</p>
      <ul className="mt-3 max-h-[46vh] overflow-y-auto">
        {list.map((p) => (
          <li key={p.id}>
            <label data-testid="business-found-row" className="flex min-h-[44px] cursor-pointer items-start gap-3 py-2 text-sm">
              <input type="checkbox" checked={!off.has(p.id)} onChange={() => turn(p.id)} className="mt-1 h-4 w-4 shrink-0 accent-foreground" />
              <span className="min-w-0 flex-1">
                <span className="text-foreground">{p.name || named[p.field]}</span>
                <span className="mt-0.5 flex flex-wrap items-center gap-1.5 break-words text-[13px] text-muted">
                  {p.was && <><s className="min-w-0 break-words">{p.was}</s><ArrowRight className="h-3 w-3 shrink-0 rtl:rotate-180" aria-hidden="true" /></>}
                  <span className="min-w-0 break-words">{p.now}</span>
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" data-testid="business-found-keep" disabled={!kept.length} onClick={() => onKeep(kept)} className="btn-outline font-semibold disabled:opacity-40">{t("found.keep", { count: kept.length })}</button>
        <button type="button" onClick={onLeave} className="btn-quiet">{t("found.leave")}</button>
      </div>
    </section>
  );
}
