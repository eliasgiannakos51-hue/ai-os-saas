"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Phone } from "lucide-react";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { MOST_BOOKING, MOST_QUESTION, slotsOn, type Said } from "@/lib/business/desk";
import { callHref, cardLook } from "@/lib/business/card-look";
import { localNow, type Profile } from "@/lib/business/profile";

const FIELD = "min-h-[48px] w-full rounded-field border border-border bg-background px-3 text-base text-foreground placeholder:text-muted";
const ACT = "business-card-main inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full px-6 text-base font-semibold disabled:opacity-60";

/**
 * WHAT A CUSTOMER CAN DO ON A CARD (lib/business/desk.ts): ask, and ask to come. Light, as the card is, with
 * its one colour. No account, nothing of Ionexa's in between, and it is said that the answers are
 * written by a machine from what the shop wrote.
 */
export function CardDesk({ slug, profile, answers, bookings, people, now }: { slug: string; profile: Pick<Profile, "name" | "phone" | "hours" | "closed" | "timezone" | "colours">; answers: boolean; bookings: boolean; people: boolean; now: string }) {
  const look = cardLook(profile.colours);
  return (
    <div id="desk" className="mx-auto flex w-full max-w-xl flex-col gap-9 px-6 pb-10 text-body" style={{ "--card-accent": look.accent, "--card-ink": look.ink } as React.CSSProperties}>
      {answers && <Ask slug={slug} phone={profile.phone} />}
      {bookings && <Book slug={slug} profile={profile} people={people} now={now} />}
    </div>
  );
}

function CallShop({ phone }: { phone: string }) {
  const t = useTranslations("cardDesk.card");
  return phone ? <a href={callHref(phone)} className="mt-2 inline-flex min-h-[44px] items-center gap-2 font-semibold text-foreground underline underline-offset-4"><Phone className="h-4 w-4" aria-hidden="true" />{t("callUs")} <bdi>{phone}</bdi></a> : null;
}

function Ask({ slug, phone }: { slug: string; phone: string }) {
  const t = useTranslations("cardDesk.card"), locale = useLocale();
  const [said, setSaid] = useState<{ q: string; a: string | null }[]>([]), [words, setWords] = useState(""), [busy, setBusy] = useState(false), [wrong, setWrong] = useState("");
  async function ask(e: React.FormEvent) {
    e.preventDefault();
    const question = words.trim();
    if (!question || busy) return;
    setBusy(true); setWrong("");
    const before: Said[] = said.flatMap((s) => (s.a ? [{ q: s.q, a: s.a }] : []));
    const d = await fetch("/api/business/desk/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug, question, before, locale }) }).then((r) => r.json()).catch(() => null);
    setBusy(false);
    if (!d?.ok) return setWrong(d?.code === "rate_limited" ? t("slow") : t("askShop"));
    setSaid((all) => [...all, { q: question, a: d.answer }]);
    setWords("");
  }
  return (
    <section aria-labelledby="desk-ask" data-testid="card-ask">
      <h2 id="desk-ask" className="text-lg font-semibold text-foreground">{t("ask")}</h2>
      <p className="mt-1 text-sm text-muted">{t("askWhy")}</p>
      {said.length > 0 && (
        <ul aria-live="polite" className="mt-4 flex flex-col gap-4">
          {said.map((s, i) => (
            <li key={i} data-testid="card-said">
              <p className="font-semibold text-foreground">{s.q}</p>
              <p className="mt-1 whitespace-pre-line break-words leading-relaxed">{s.a ?? t("unknown")}</p>
              {s.a === null && <CallShop phone={phone} />}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={(e) => void ask(e)} className="mt-4 flex flex-col gap-3 sm:flex-row">
        <input value={words} onChange={(e) => setWords(e.target.value)} maxLength={MOST_QUESTION} aria-label={t("ask")} placeholder={t("askExample")} data-testid="card-question" className={FIELD} />
        <button type="submit" disabled={busy || !words.trim()} data-testid="card-ask-send" className={`${ACT} shrink-0`}>{busy && <ThinkingIndicator size="sm" />}{t("askSend")}</button>
      </form>
      {wrong && <div role="alert" className="mt-3"><p>{wrong}</p><CallShop phone={phone} /></div>}
    </section>
  );
}

function Book({ slug, profile, people, now }: { slug: string; profile: Pick<Profile, "phone" | "hours" | "closed" | "timezone">; people: boolean; now: string }) {
  const t = useTranslations("cardDesk.card"), locale = useLocale(), router = useRouter(), today = localNow(new Date(now), profile.timezone).date;
  const [b, setB] = useState({ name: "", contact: "", day: "", hour: "", people: people ? "2" : "", note: "", website: "" }), [busy, setBusy] = useState(false), [wrong, setWrong] = useState<string | null>(null);
  const put = (change: Partial<typeof b>) => { setB((x) => ({ ...x, ...change })); setWrong(null); };
  const slots = b.day ? slotsOn(profile, b.day, new Date()) : null, closed = slots !== null && slots.length === 0, last = new Date(Date.parse(`${today}T00:00:00Z`) + MOST_BOOKING.ahead * 86_400_000).toISOString().slice(0, 10);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setWrong(null);
    const d = await fetch("/api/business/desk/book", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug, ...b, locale }) }).then((r) => r.json()).catch(() => null);
    if (d?.ok && d.token) return router.push(`/b/${slug}/r/${d.token}`);
    setBusy(false);
    setWrong(d?.ok ? null : d?.code === "wrong" ? d.field : d?.code === "rate_limited" ? "slow" : "failed");
  }
  // Each by its own name, and none by a key put together: this page ships only the words it can say (lib/i18n/message-slices.ts).
  const says = (w: string) => w === "name" ? t("wrong.name") : w === "contact" ? t("wrong.contact") : w === "day" ? t("wrong.day") : w === "closed" ? t("wrong.closed") : w === "hour" ? t("wrong.hour") : w === "people" ? t("wrong.people") : w === "slow" ? t("wrong.slow") : t("wrong.failed");
  const label = "flex flex-col gap-1.5 text-sm font-semibold text-foreground";
  return (
    <section aria-labelledby="desk-book" data-testid="card-book">
      <h2 id="desk-book" className="text-lg font-semibold text-foreground">{t("book")}</h2>
      <p className="mt-1 text-sm text-muted">{t("bookWhy")}</p>
      <form onSubmit={(e) => void send(e)} className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className={label}>{t("day")}<input type="date" required min={today} max={last} value={b.day} onChange={(e) => put({ day: e.target.value, hour: "" })} data-testid="card-day" className={FIELD} /></label>
        <label className={label}>{t("hour")}
          {slots ? (
            <select required={!closed} disabled={closed} value={b.hour} onChange={(e) => put({ hour: e.target.value })} data-testid="card-hour" className={FIELD}><option value="">{closed ? t("closedDay") : t("pick")}</option>{slots.map((h) => <option key={h} value={h}>{h}</option>)}</select>
          ) : <input type="time" value={b.hour} disabled={!b.day} onChange={(e) => put({ hour: e.target.value })} data-testid="card-hour" className={FIELD} />}
        </label>
        {people && <label className={label}>{t("people")}<input type="number" inputMode="numeric" required min={1} max={MOST_BOOKING.people} value={b.people} onChange={(e) => put({ people: e.target.value })} data-testid="card-people" className={FIELD} /></label>}
        <label className={label}>{t("name")}<input required maxLength={MOST_BOOKING.name} autoComplete="name" value={b.name} onChange={(e) => put({ name: e.target.value })} data-testid="card-name" className={FIELD} /></label>
        <label className={`${label} sm:col-span-2`}>{t("contact")}<input required maxLength={MOST_BOOKING.contact} value={b.contact} onChange={(e) => put({ contact: e.target.value })} data-testid="card-contact" className={FIELD} /><span className="font-normal text-muted">{t("contactWhy")}</span></label>
        <label className={`${label} sm:col-span-2`}>{t("note")}<textarea rows={2} maxLength={MOST_BOOKING.note} value={b.note} onChange={(e) => put({ note: e.target.value })} data-testid="card-note" className={`${FIELD} py-3`} /></label>
        <input tabIndex={-1} autoComplete="off" aria-hidden="true" value={b.website} onChange={(e) => put({ website: e.target.value })} className="sr-only" />
        {wrong && <div role="alert" data-testid="card-wrong" className="sm:col-span-2"><p className="text-danger">{says(wrong)}</p>{(wrong === "failed" || wrong === "slow") && <CallShop phone={profile.phone} />}</div>}
        <button type="submit" disabled={busy || closed} data-testid="card-book-send" className={`${ACT} sm:col-span-2`}>{busy && <ThinkingIndicator size="sm" />}{t("bookSend")}</button>
      </form>
    </section>
  );
}

/** While an answer is awaited the page looks again by itself, when it is in front of somebody. */
export function LookAgain() {
  const router = useRouter(), asked = useRef(0);
  useEffect(() => {
    const look = () => { if (document.visibilityState === "visible" && Date.now() - asked.current > 15_000) { asked.current = Date.now(); router.refresh(); } };
    const every = setInterval(look, 45_000);
    document.addEventListener("visibilitychange", look);
    return () => { clearInterval(every); document.removeEventListener("visibilitychange", look); };
  }, [router]);
  return null;
}
