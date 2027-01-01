"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowUpRight, Globe, ImageIcon, Plus, Trash2, X } from "lucide-react";
import { ChatComposer } from "@/components/chat/chat-composer";
import { AttachmentTray, useChatAttachments } from "@/components/chat/chat-attachments";
import { PublicAddress } from "@/components/shell/public-address";
import { HelpTip } from "@/components/ui/help-tip";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useToast } from "@/components/toast/toast-context";
import { useCredits } from "@/components/credits/credits-context";
import { useCostEstimate } from "@/components/credits/use-cost-estimate";
import { BusinessLanguages } from "@/components/business/business-languages";
import { BusinessCard } from "@/components/business/business-card";
import { DeskPart } from "@/components/business/desk-part";
import { Found, HoursEditor, ICON, INPUT, Part, PriceList, Said } from "@/components/business/business-parts";
import { CHAT_ACCEPT_ALL } from "@/lib/chat/attach-client";
import { FIRST_COLOUR } from "@/lib/business/card-look";
import { CURRENCIES, MOST, cleanProfile, isBlank, keep, priceText, proposals, readUrl, type Profile, type Proposal } from "@/lib/business/profile";

/**
 * «Η ΕΠΙΧΕΙΡΗΣΗ ΜΟΥ» (docs/MASTER.md, Part 18 §5.1 to §5.3; the switch "business-profile"): what the
 * business is on one side, and the card its customers open on the other, each word in both the
 * moment it is written. The field reads it from the person's words, a photograph of the menu, a
 * file or a page; what it finds is shown and goes in only when they keep it.
 *
 * SAVED AS IT IS WRITTEN, a moment after the last key. What is on the screen is never replaced by
 * the answer of a save: a person who is still typing would lose letters.
 */
type Place = { tool: "site" | "document" | "slides" | "posts"; id: string; title: string; href: string; wrong: { name: string; said: string; price: number; real: number }[] };
const PAUSE_MS = 900;
const asKept = (p: Profile) => JSON.stringify(cleanProfile(p));
const pricesOf = (p: Profile) => JSON.stringify(p.products.map((x) => [x.name, x.price]));

export function BusinessDesk({ initial, ready, slug: firstSlug, published: firstPublished, origin, now, sites, remembers, day, desk, campaign }: { /** Whether a campaign can be asked for (the switch "campaign"). */ campaign: boolean; /** Whether the card takes bookings and questions (the switch "card-desk"). */ desk: boolean; initial: Profile; /** False before the migration is run. */ ready: boolean; slug: string | null; published: boolean; origin: string; now: string; /** Their own sites, to read the business from. */ sites: { id: string; name: string }[]; remembers: boolean; /** A day of the calendar that is coming (components/business/business-day.tsx), or nothing. */ day?: React.ReactNode }) {
  const t = useTranslations("business"), locale = useLocale(), { addToast } = useToast(), { reportUsage } = useCredits();
  const [p, setP] = useState(initial), [state, setState] = useState<"saved" | "saving" | "unsaved" | "new">(isBlank(initial) ? "new" : "saved"), [view, setView] = useState<"write" | "card">("write");
  const [logo, setLogo] = useState<string | null>(null), [places, setPlaces] = useState<Place[]>([]), [putting, setPutting] = useState<string | null>(null);
  const [slug, setSlug] = useState(firstSlug), [published, setPublished] = useState(firstPublished), [address, setAddress] = useState(false), [turning, setTurning] = useState(false);
  const [reading, setReading] = useState(false), [found, setFound] = useState<{ list: Proposal[]; from: Profile } | null>(null), [length, setLength] = useState(0);
  const kept = useRef(asKept(initial)), latest = useRef(p), stop = useRef<AbortController | null>(null), file = useRef<HTMLInputElement>(null);
  latest.current = p;
  const attachments = useChatAttachments((lines) => lines.forEach((l) => addToast(l, "error")), true);
  const images = attachments.items.filter((i) => i.kind === "image").length;
  const price = useCostEstimate("businessRead", { inputChars: 2_500 + length + images * 6_400 + attachments.items.filter((i) => i.kind === "pdf").length * 12_000, model: "claude-sonnet-4-6" }).credits;
  const put = (change: Partial<Profile>) => setP((x) => ({ ...x, ...change }));

  const fail = useCallback((code: unknown) => addToast(code === "insufficient_credits" ? t("fail.credits") : code === "rate_limited" ? t("fail.slow") : code === "too_short" ? t("fail.short") : code === "page_unread" ? t("fail.page") : code === "file_unread" ? t("fail.file") : code === "not_configured" ? t("fail.notReady") : code === "not_ready" ? t("fail.table") : code === "no_name" ? t("fail.name") : code === "no_prices" ? t("fail.prices") : code === "unusable" ? t("fail.nothing") : t("fail.other"), "error"), [addToast, t]);

  const lookElsewhere = useCallback(async () => {
    const d = await fetch("/api/business/prices").then((r) => r.json()).catch(() => null);
    if (d?.ok) setPlaces(d.places);
  }, []);
  const save = useCallback(async (next: Profile, leaving = false) => {
    const body = asKept(next);
    if (body === kept.current || !ready) return;
    setState("saving");
    const was = kept.current;
    try {
      const d = await fetch("/api/business", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ profile: next }), keepalive: leaving && body.length < 60_000 }).then((r) => r.json());
      if (!d?.ok) { setState("unsaved"); return fail(d?.code); }
      kept.current = body;
      setState(asKept(latest.current) === body ? "saved" : "saving");
      if (pricesOf(cleanProfile(JSON.parse(was))) !== pricesOf(cleanProfile(next))) void lookElsewhere();
    } catch { setState("unsaved"); }
  }, [fail, lookElsewhere, ready]);
  useEffect(() => {
    if (asKept(p) === kept.current) return;
    const wait = setTimeout(() => void save(p), PAUSE_MS);
    return () => clearTimeout(wait);
  }, [p, save]);
  useEffect(() => {
    const leave = () => void save(latest.current, true);
    window.addEventListener("pagehide", leave);
    return () => { window.removeEventListener("pagehide", leave); leave(); };
  }, [save]);
  useEffect(() => {
    fetch("/api/images/brand").then((r) => r.json()).then((d) => { if (d?.ok) setLogo(d.logo ?? null); }).catch(() => undefined);
    if (initial.products.length) void lookElsewhere();
  }, [initial.products.length, lookElsewhere]);

  async function read(ask: { words?: string; siteId?: string; remembered?: boolean }, withFiles = false) {
    setReading(true);
    setFound(null);
    const controller = new AbortController();
    stop.current = controller;
    try {
      const files = withFiles ? await attachments.prepare() : null;
      if (files && !files.ok) return addToast(files.error, "error");
      const d = await fetch("/api/business/read", { method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal, body: JSON.stringify({ ...ask, locale, attachments: files?.attachments ?? [] }) }).then((r) => r.json());
      if (d?.creditsCharged !== undefined) void reportUsage(d);
      if (!d?.ok) return fail(d?.code);
      if (withFiles) attachments.clear();
      const from = cleanProfile({ ...d.found, timezone: latest.current.timezone }), list = proposals(latest.current, from, locale);
      if (!list.length) return addToast(t("found.none"));
      setFound({ list, from });
      setView("write");
    } catch { if (!controller.signal.aborted) fail(null); } finally { setReading(false); }
  }
  function keepFound(list: Proposal[]) {
    if (!found) return;
    const next = keep(p, list, found.from);
    // The first time, where the business is, is where the person is.
    setP(isBlank(p) ? { ...next, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || next.timezone } : next);
    setFound(null);
    addToast(t("found.kept", { count: list.length }));
  }
  async function putPrices(items: Place[]) {
    setPutting(items.length > 1 ? "all" : items[0].id);
    try {
      const d = await fetch("/api/business/prices", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: items.map(({ tool, id }) => ({ tool, id })), note: t("places.note") }) }).then((r) => r.json());
      if (!d?.ok) return fail(d?.code);
      addToast(d.left.length ? t("places.busy", { count: d.left.length }) : t("places.done", { count: d.done.reduce((n: number, x: { count: number }) => n + x.count, 0) }));
      await lookElsewhere();
    } catch { fail(null); } finally { setPutting(null); }
  }
  async function turn(on: boolean) {
    setTurning(true);
    try {
      await save(latest.current);
      const d = await fetch("/api/business/card", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ on }) }).then((r) => r.json());
      if (!d?.ok) return fail(d?.code);
      setSlug(d.slug); setPublished(d.published);
    } catch { fail(null); } finally { setTurning(false); }
  }
  async function takeLogo(f: File | undefined) {
    if (!f) return;
    const data = await new Promise<string>((done, no) => { const r = new FileReader(); r.onload = () => done(String(r.result)); r.onerror = () => no(r.error); r.readAsDataURL(f); }).catch(() => "");
    const d = await fetch("/api/images/brand", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ logo: data }) }).then((r) => r.json()).catch(() => null);
    if (d?.ok) setLogo(d.logo ?? null); else addToast(t("fail.logo"), "error");
  }

  const made = useMemo(() => [
    { name: t("make.offer.name"), href: `/dashboard/documents?ask=${encodeURIComponent(t("make.offer.ask"))}` }, { name: t("make.menu.name"), href: `/dashboard/documents?ask=${encodeURIComponent(t("make.menu.ask"))}` },
    { name: t("make.site.name"), href: `/dashboard/website-builder?brief=${encodeURIComponent(t("make.site.ask"))}` }, { name: t("make.post.name"), href: `/dashboard/posts?brief=${encodeURIComponent(t("make.post.ask"))}` },
    ...(campaign ? [{ name: t("make.campaign.name"), href: `/dashboard/projects?ask=${encodeURIComponent(t("make.campaign.ask"))}` }] : []),
    { name: t("make.reply.name"), href: `/dashboard/chat?ask=${encodeURIComponent(t("make.reply.ask"))}` }, { name: t("make.review.name"), href: `/dashboard/chat?ask=${encodeURIComponent(t("make.review.ask"))}` },
  ], [t, campaign]);
  const tools: Record<Place["tool"], string> = { site: t("places.site"), document: t("places.document"), slides: t("places.slides"), posts: t("places.posts") };
  const names = useMemo(() => new Intl.DisplayNames(locale, { type: "currency" }), [locale]);
  const url = published && slug ? `${origin}/b/${slug}` : null, blank = isBlank(p), attached = attachments.items.length > 0;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-24 sm:px-6 lg:grid lg:grid-cols-[minmax(0,1fr)_372px] lg:gap-12">
      <div className={view === "card" ? "hidden lg:block" : ""}>
        <header className="flex flex-wrap items-start justify-between gap-3 pt-8">
          <div className="min-w-0 flex-1">
            <h1 className="flex items-center gap-1 text-2xl font-semibold text-foreground">{t("title")}<HelpTip helpKey="help.myBusiness" /></h1>
            <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-muted">{t("why")}</p>
          </div>
          <p role="status" data-testid="business-state" data-state={state} className="pt-2 text-[13px] text-muted">{state === "saving" ? t("state.saving") : state === "unsaved" ? t("state.unsaved") : state === "saved" ? t("state.saved") : ""}</p>
        </header>
        <button type="button" onClick={() => setView("card")} data-testid="business-see-card" className="btn-outline mt-4 lg:hidden">{t("card.see")}</button>
        {!ready && <p data-testid="business-not-ready" className="mt-4 rounded-item bg-panel p-4 text-sm text-body">{t("fail.table")}</p>}

        {day}
        <div className="mt-6">
          <ChatComposer
            sending={reading}
            onStop={() => stop.current?.abort()}
            onLengthChange={setLength}
            onSend={(words) => void read({ words }, true)}
            placeholder={t("read.placeholder")}
            holdSend={attachments.hold}
            attach={{ accept: CHAT_ACCEPT_ALL, label: t("read.attach"), onFiles: attachments.add }}
            tray={<AttachmentTray items={attachments.items} onRemove={attachments.remove} holdReason={attachments.holdReason} />}
          >
            <p className="mt-1.5 text-[11px] text-muted" data-testid="business-read-price">{t("read.price", { credits: price })}</p>
          </ChatComposer>
          <div className="mt-2 flex flex-wrap gap-2">
            {attached && !attachments.hold && !reading && <button type="button" data-testid="business-read-files" onClick={() => void read({}, true)} className="btn-outline">{t("read.files")}</button>}
            {!attached && sites.map((s) => <button key={s.id} type="button" data-testid="business-read-site" disabled={reading} onClick={() => void read({ siteId: s.id })} className="btn-quiet max-w-full"><Globe className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="truncate">{t("read.site", { name: s.name })}</span></button>)}
            {!attached && remembers && <button type="button" data-testid="business-read-chats" disabled={reading} onClick={() => void read({ remembered: true })} className="btn-quiet">{t("read.chats")}</button>}
          </div>
          {reading && <p role="status" className="mt-3 flex items-center gap-2 text-sm text-muted"><ThinkingIndicator size="sm" />{t("read.reading")}</p>}
        </div>
        {found && <div className="mt-5"><Found key={found.list.length + found.from.name} list={found.list} onKeep={keepFound} onLeave={() => setFound(null)} /></div>}

        {places.length > 0 && (
          <section data-testid="business-places" aria-labelledby="business-places-title" className="mt-6 rounded-card bg-panel p-5">
            <h2 id="business-places-title" className="text-base font-semibold text-foreground">{t("places.title")}</h2>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">{t("places.why")}</p>
            <ul className="mt-3 grid gap-4">
              {places.map((place) => (
                <li key={`${place.tool}${place.id}`} data-testid="business-place" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                  <div className="min-w-0 flex-1 basis-60">
                    <p className="truncate text-sm text-foreground">{place.title || tools[place.tool]}<span className="text-muted"> · {tools[place.tool]}</span></p>
                    <p className="text-[13px] text-muted">{place.wrong.slice(0, 3).map((w) => t("places.says", { name: w.name, was: priceText(w.price, p.currency, locale), now: priceText(w.real, p.currency, locale) })).join(" · ")}</p>
                  </div>
                  <span className="flex items-center gap-1">
                    <button type="button" data-testid="business-place-put" disabled={putting !== null} onClick={() => void putPrices([place])} className="btn-outline">{putting === place.id ? <ThinkingIndicator size="sm" /> : null}{t("places.put")}</button>
                    <Link href={place.href} aria-label={t("places.open", { title: place.title || tools[place.tool] })} className={ICON}><ArrowUpRight className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" /></Link>
                  </span>
                </li>
              ))}
            </ul>
            {places.length > 1 && <button type="button" data-testid="business-places-all" disabled={putting !== null} onClick={() => void putPrices(places)} className="btn-quiet mt-3">{t("places.all", { count: places.length })}</button>}
          </section>
        )}

        <div className="business-parts mt-4">
          <Part id="basics" title={t("basics")}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Said name="name" label={t("fields.name")} value={p.name} most={MOST.name} onChange={(name) => put({ name })} />
              <Said name="kind" label={t("fields.kind")} placeholder={t("fields.kindExample")} value={p.kind} most={MOST.kind} onChange={(kind) => put({ kind })} />
            </div>
            <Said name="about" label={t("fields.about")} value={p.about} most={MOST.about} rows={3} onChange={(about) => put({ about })} />
            <Said name="tone" label={t("fields.tone")} placeholder={t("fields.toneExample")} value={p.tone} most={MOST.tone} rows={2} onChange={(tone) => put({ tone })} />
          </Part>
          <Part id="prices" title={t("prices.title")} why={t("prices.why")}>
            <label className="flex items-center gap-3 text-[13px] text-muted">
              {t("prices.currency")}
              <select value={p.currency} onChange={(e) => put({ currency: e.target.value })} className={`${INPUT} max-w-[220px]`}>{CURRENCIES.map((c) => <option key={c} value={c}>{c} · {names.of(c)}</option>)}</select>
            </label>
            <PriceList products={p.products} currency={p.currency} onChange={(products) => put({ products })} />
          </Part>
          <Part id="hours" title={t("hours.title")}>
            <HoursEditor hours={p.hours} onChange={(hours) => put({ hours })} />
            {p.hours && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <label className="flex min-h-[44px] items-center gap-2 text-[13px] text-muted">{t("hours.closedOn")}<input type="date" data-testid="business-closed-day" value="" onChange={(e) => { const d = e.target.value; if (d) put({ closed: [...new Set([...p.closed, d])].sort() }); }} className="min-h-[44px] rounded-item bg-panel px-2 text-sm text-foreground" /></label>
                {p.closed.map((d) => <span key={d} className="inline-flex items-center rounded-item bg-panel ps-3 text-[13px] text-foreground">{new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`))}<button type="button" aria-label={t("hours.openOn", { day: d })} onClick={() => put({ closed: p.closed.filter((x) => x !== d) })} className={ICON}><X className="h-3.5 w-3.5" aria-hidden="true" /></button></span>)}
              </div>
            )}
          </Part>
          <Part id="contact" title={t("contact")}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Said name="phone" label={t("fields.phone")} type="tel" value={p.phone} most={MOST.phone} onChange={(phone) => put({ phone })} />
              <Said name="email" label={t("fields.email")} type="email" value={p.email} most={MOST.email} onChange={(email) => put({ email })} />
            </div>
            <Said name="address" label={t("fields.address")} value={p.address} most={MOST.address} onChange={(address_) => put({ address: address_ })} />
            {p.links.map((l, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] items-center gap-2">
                <input value={l.label} maxLength={MOST.label} aria-label={t("fields.linkName")} placeholder={t("fields.linkExample")} onChange={(e) => put({ links: p.links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} className={INPUT} />
                <input value={l.url} maxLength={MOST.url} inputMode="url" aria-label={t("fields.linkUrl")} placeholder="https://" onChange={(e) => put({ links: p.links.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)) })} onBlur={(e) => { const u = readUrl(e.target.value); if (u) put({ links: p.links.map((x, j) => (j === i ? { ...x, url: u } : x)) }); }} dir="ltr" className={INPUT} />
                <button type="button" aria-label={t("fields.linkRemove", { name: l.label || l.url })} onClick={() => put({ links: p.links.filter((_, j) => j !== i) })} className={ICON}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
              </div>
            ))}
            {p.links.length < MOST.links && <button type="button" data-testid="business-link-add" onClick={() => put({ links: [...p.links, { label: "", url: "" }] })} className="btn-quiet justify-self-start"><Plus className="h-4 w-4" aria-hidden="true" />{t("fields.linkAdd")}</button>}
          </Part>
          <Part id="faq" title={t("faq.title")} why={t("faq.why")}>
            {p.faq.map((f, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                <input value={f.q} maxLength={MOST.q} aria-label={t("faq.q")} placeholder={t("faq.qExample")} onChange={(e) => put({ faq: p.faq.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)) })} className={INPUT} />
                <button type="button" aria-label={t("faq.remove", { q: f.q })} onClick={() => put({ faq: p.faq.filter((_, j) => j !== i) })} className={ICON}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
                <textarea value={f.a} maxLength={MOST.a} rows={2} aria-label={t("faq.a")} placeholder={t("faq.aExample")} onChange={(e) => put({ faq: p.faq.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)) })} className={`${INPUT} resize-y py-2.5 leading-relaxed`} />
              </div>
            ))}
            {p.faq.length < MOST.faq && <button type="button" data-testid="business-faq-add" onClick={() => put({ faq: [...p.faq, { q: "", a: "" }] })} className="btn-quiet justify-self-start"><Plus className="h-4 w-4" aria-hidden="true" />{t("faq.add")}</button>}
          </Part>
          {desk && <DeskPart published={published} onWrite={(q) => put({ faq: [...p.faq, { q, a: "" }].slice(0, MOST.faq) })} />}
          <Part id="languages" title={t("languages.title")} why={t("languages.why")}>
            <BusinessLanguages profile={p} onChange={(other) => put({ other })} onFail={fail} save={() => save(latest.current)} />
          </Part>
          <Part id="look" title={t("look.title")} why={t("look.why")}>
            <div className="flex flex-wrap items-center gap-3">
              <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-hidden="true" data-testid="business-logo-file" onChange={(e) => { void takeLogo(e.target.files?.[0]); e.target.value = ""; }} />
              {/* eslint-disable-next-line @next/next/no-img-element -- a signed address of their own picture */}
              {logo && <img src={logo} alt={t("look.logo")} data-testid="business-logo" className="h-14 w-14 rounded-item bg-paper object-contain p-1" />}
              <button type="button" onClick={() => file.current?.click()} className="btn-outline"><ImageIcon className="h-4 w-4" aria-hidden="true" />{logo ? t("look.logoChange") : t("look.logoAdd")}</button>
              {p.colours.map((c, i) => (
                <span key={i} className="inline-flex items-center rounded-item bg-panel ps-2">
                  <input type="color" value={c} aria-label={t("look.colour", { n: i + 1 })} onChange={(e) => put({ colours: p.colours.map((x, j) => (j === i ? e.target.value : x)) })} className="h-8 w-8 cursor-pointer bg-transparent" />
                  <button type="button" aria-label={t("look.colourRemove", { n: i + 1 })} onClick={() => put({ colours: p.colours.filter((_, j) => j !== i) })} className={ICON}><X className="h-3.5 w-3.5" aria-hidden="true" /></button>
                </span>
              ))}
              {p.colours.length < MOST.colours && <button type="button" data-testid="business-colour-add" onClick={() => put({ colours: [...p.colours, FIRST_COLOUR[p.colours.length]] })} className="btn-quiet"><Plus className="h-4 w-4" aria-hidden="true" />{t("look.colourAdd")}</button>}
            </div>
          </Part>
          <Part id="make" title={t("make.title")} why={blank ? t("make.whyBlank") : t("make.why")}>
            <div className="flex flex-wrap gap-2">{made.map((m) => <Link key={m.name} href={m.href} data-testid="business-make" className="btn-quiet">{m.name}</Link>)}</div>
          </Part>
        </div>
      </div>

      <aside aria-label={t("card.title")} className={`pt-8 ${view === "write" ? "hidden lg:block" : ""}`}>
        <div className="lg:sticky lg:top-20">
          <div className="mb-3 flex items-center justify-between gap-2">
            <button type="button" onClick={() => setView("write")} data-testid="business-see-write" className="btn-quiet lg:hidden">{t("card.back")}</button>
            <h2 className="hidden text-sm font-semibold text-foreground lg:block">{t("card.title")}</h2>
            <button type="button" data-testid="business-publish" disabled={blank || !ready} onClick={() => setAddress(true)} className="btn-outline font-semibold disabled:opacity-40"><Globe className="h-4 w-4" aria-hidden="true" />{published ? t("card.isPublished") : t("card.publish")}</button>
          </div>
          <div data-testid="business-preview" className="h-[70dvh] overflow-y-auto overscroll-contain rounded-card lg:h-[calc(100dvh-170px)]">
            <BusinessCard profile={cleanProfile(p)} logo={logo} locale={locale} now={now} live={false} />
          </div>
        </div>
      </aside>
      {address && <PublicAddress title={t("card.title")} what={t("card.what")} url={url} busy={turning} onTurn={(on) => void turn(on)} onClose={() => setAddress(false)} />}
    </div>
  );
}
