"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Trash2 } from "lucide-react";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useToast } from "@/components/toast/toast-context";
import { useCostEstimate } from "@/components/credits/use-cost-estimate";
import { ICON, INPUT, Part } from "@/components/business/business-parts";
import { CLASSIFIER_MODEL } from "@/lib/ai-models";
import { DAILY, MOST_BOOKING, MOST_DESK_CHARS, isMail, whenText, type Booking, type Desk } from "@/lib/business/desk";
import { callHref } from "@/lib/business/card-look";
import { WAITING_CHANGED } from "@/lib/waiting/list";

type Own = { ready: boolean; desk: Desk; bookings: Booking[]; unknown: { id: string; question: string }[] };
const ROW = "flex min-h-[44px] cursor-pointer items-center gap-3 text-sm text-foreground";

/** THE DESK OF THE CARD, ON «Η ΕΠΙΧΕΙΡΗΣΗ ΜΟΥ» (lib/business/desk.ts): what it takes, who wants to come, and what somebody asked that is not written yet. */
export function DeskPart({ published, onWrite }: { /** Whether the card is at its address: with no card nobody asks. */ published: boolean; /** One question goes to the frequent ones, to be answered there. */ onWrite: (question: string) => void }) {
  const t = useTranslations("cardDesk.own"), locale = useLocale(), { addToast } = useToast();
  const [own, setOwn] = useState<Own | null>(null), [busy, setBusy] = useState<string | null>(null), [replies, setReplies] = useState<Record<string, string>>({});
  const price = useCostEstimate("cardAnswer", { inputChars: MOST_DESK_CHARS / 2, model: CLASSIFIER_MODEL }).credits;
  const load = useCallback(async () => { const d = await fetch("/api/business/desk").then((r) => r.json()).catch(() => null); if (d?.ok) setOwn(d); }, []);
  useEffect(() => {
    void load();
    window.addEventListener(WAITING_CHANGED, load);
    return () => window.removeEventListener(WAITING_CHANGED, load);
  }, [load]);
  if (!own) return null;
  async function put(change: Partial<Desk>) {
    const before = own!, desk = { ...before.desk, ...change };
    setOwn({ ...before, desk });
    const d = await fetch("/api/business/desk", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ desk }) }).then((r) => r.json()).catch(() => null);
    if (d?.ok) return;
    setOwn(before);
    addToast(d?.code === "no_profile" ? t("first") : t("failed"), "error");
  }
  async function answer(b: Booking, yes: boolean) {
    setBusy(b.id);
    const d = await fetch("/api/business/desk/bookings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: b.id, yes, reply: replies[b.id] ?? "" }) }).then((r) => r.json()).catch(() => null);
    setBusy(null);
    if (!d?.ok) return addToast(t("failed"), "error");
    setOwn((o) => o && { ...o, bookings: o.bookings.map((x) => (x.id === b.id ? d.booking : x)) });
    window.dispatchEvent(new Event(WAITING_CHANGED));
    addToast(d.mailed ? t("mailed") : t("call", { who: b.name }), "success");
  }
  async function remove(b: Booking) {
    const d = await fetch(`/api/business/desk/bookings?id=${b.id}`, { method: "DELETE" }).then((r) => r.json()).catch(() => null);
    if (d?.ok) setOwn((o) => o && { ...o, bookings: o.bookings.filter((x) => x.id !== b.id) }); else addToast(t("failed"), "error");
  }
  async function known(q: { id: string; question: string }, write: boolean) {
    if (write) onWrite(q.question);
    setOwn((o) => o && { ...o, unknown: o.unknown.filter((x) => x.id !== q.id) });
    await fetch(`/api/business/desk?question=${q.id}`, { method: "DELETE" }).catch(() => undefined);
  }
  const { desk } = own;
  return (
    <div id="desk">
      <Part id="desk" title={t("title")} why={t("why")}>
        {!own.ready ? <p data-testid="desk-not-ready" className="text-sm text-muted">{t("notReady")}</p> : (
          <>
            {!published && (desk.bookings || desk.answers) && <p data-testid="desk-no-card" className="text-sm text-body">{t("noCard")}</p>}
            <label className={ROW}><input type="checkbox" data-testid="desk-bookings" checked={desk.bookings} onChange={(e) => void put({ bookings: e.target.checked })} className="h-5 w-5 shrink-0 accent-foreground" />{t("bookings")}</label>
            {desk.bookings && <label className={`${ROW} ps-8`}><input type="checkbox" data-testid="desk-people" checked={desk.people} onChange={(e) => void put({ people: e.target.checked })} className="h-5 w-5 shrink-0 accent-foreground" />{t("people")}</label>}
            <label className={ROW}><input type="checkbox" data-testid="desk-answers" checked={desk.answers} onChange={(e) => void put({ answers: e.target.checked })} className="h-5 w-5 shrink-0 accent-foreground" />{t("answers")}</label>
            {desk.answers && (
              <div className="ps-8">
                <label className={ROW}>{t("daily")}<select data-testid="desk-daily" value={desk.daily} onChange={(e) => void put({ daily: Number(e.target.value) })} className={`${INPUT} max-w-[104px]`}>{DAILY.map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
                <p data-testid="desk-price" className="text-[13px] leading-relaxed text-muted">{t("price", { credits: price, most: price * desk.daily })}</p>
              </div>
            )}
            {own.bookings.length > 0 && (
              <ul data-testid="desk-list" aria-label={t("list")} className="mt-2 grid gap-4">
                {own.bookings.map((b) => (
                  <li key={b.id} data-testid="desk-booking" data-status={b.status} className="rounded-card bg-panel p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words font-semibold text-foreground">{b.name}{b.people ? ` · ${t("count", { count: b.people })}` : ""}</p>
                        <p className="text-sm text-body">{whenText(b, locale)}</p>
                        <a href={isMail(b.contact) ? `mailto:${b.contact}` : callHref(b.contact)} className="inline-flex min-h-[44px] max-w-full items-center break-all text-sm text-foreground underline underline-offset-4"><bdi>{b.contact}</bdi></a>
                        {b.note && <p className="whitespace-pre-line break-words text-sm text-body">{b.note}</p>}
                        {b.status !== "waiting" && <p data-testid="desk-answered" className="mt-1 text-[13px] text-muted">{b.status === "yes" ? t("status.yes") : t("status.no")}{b.reply ? ` · ${b.reply}` : ""}</p>}
                      </div>
                      <button type="button" aria-label={t("remove", { who: b.name })} onClick={() => void remove(b)} className={ICON}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
                    </div>
                    {b.status === "waiting" && (
                      <div className="mt-3 grid gap-2">
                        <input value={replies[b.id] ?? ""} maxLength={MOST_BOOKING.reply} aria-label={t("reply")} placeholder={t("reply")} onChange={(e) => setReplies((r) => ({ ...r, [b.id]: e.target.value }))} data-testid="desk-reply" className={`${INPUT} bg-background`} />
                        <div className="flex flex-wrap gap-2">
                          <button type="button" data-testid="desk-yes" disabled={busy !== null} onClick={() => void answer(b, true)} className="btn-outline disabled:opacity-40">{busy === b.id && <ThinkingIndicator size="sm" />}{t("yes")}</button>
                          <button type="button" data-testid="desk-no" disabled={busy !== null} onClick={() => void answer(b, false)} className="btn-quiet disabled:opacity-40">{t("no")}</button>
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {own.unknown.length > 0 && (
              <div className="mt-2">
                <h3 className="text-sm font-semibold text-foreground">{t("unknown")}</h3>
                <ul data-testid="desk-unknown" className="mt-2 grid gap-1">
                  {own.unknown.map((q) => (
                    <li key={q.id} className="flex flex-wrap items-center justify-between gap-x-3">
                      <span className="min-w-0 flex-1 basis-60 break-words text-sm text-body">{q.question}</span>
                      <span className="flex items-center gap-1">
                        <button type="button" data-testid="desk-write" onClick={() => void known(q, true)} className="btn-quiet">{t("write")}</button>
                        <button type="button" aria-label={t("leave", { question: q.question })} onClick={() => void known(q, false)} className={ICON}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </Part>
    </div>
  );
}
