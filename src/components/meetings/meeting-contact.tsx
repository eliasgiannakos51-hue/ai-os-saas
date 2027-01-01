"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { MAX_CONTACT_NAME, MAX_NOTE, type Contact } from "@/lib/meetings/meeting-contact";
import { REMIND_DAYS, remindAt } from "@/lib/meetings/stage";

const SHOWN = 6;

/**
 * «ΣΤΗΝ ΕΠΑΦΗ» (lib/meetings/meeting-contact.ts): who the meeting was with, and what goes into their card, in a
 * field the person can change. Nothing is written before «Γράψ’ το».
 */
export function MeetingContact({ meetingId, note: first, onClose }: { meetingId: string; note: string; onClose: () => void }) {
  const t = useTranslations("meetingContact"), tDays = useTranslations("dashboard.meeting"), locale = useLocale();
  const [contacts, setContacts] = useState<(Contact & { named: boolean })[] | null>(null), [chosen, setChosen] = useState<string | null>(null), [name, setName] = useState(""), [find, setFind] = useState("");
  const [note, setNote] = useState(first), [days, setDays] = useState<number | null>(null), [busy, setBusy] = useState(false), [wrong, setWrong] = useState(""), [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void fetch(`/api/meetings/${meetingId}/contact`).then((r) => r.json()).catch(() => null).then((d) => {
      if (!live) return;
      const all = (d?.ok ? d.contacts : []) as (Contact & { named: boolean })[];
      setContacts(all);
      if (!d?.ok) setWrong(t("failed"));
      // One that the meeting names is offered, and only one: between two, the person says which.
      if (all.filter((c) => c.named).length === 1) setChosen(all[0].id);
    });
    return () => { live = false; };
  }, [meetingId, t]);

  async function write() {
    if (busy) return;
    if (!chosen && !name.trim()) return setWrong(t("noContact"));
    if (!note.trim()) return setWrong(t("noNote"));
    setBusy(true);
    setWrong("");
    const d = await fetch(`/api/meetings/${meetingId}/contact`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...(chosen ? { leadId: chosen } : { name }), note, remindAt: days === null ? null : remindAt(days).toISOString() }) }).then((r) => r.json()).catch(() => null);
    setBusy(false);
    if (d?.ok) setDone(String(d.contact.lead_name));
    else setWrong(t("failed"));
  }

  const day = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }), wanted = find.trim().toLocaleLowerCase(locale);
  const shown = (contacts ?? []).filter((c) => !wanted || c.lead_name.toLocaleLowerCase(locale).includes(wanted)).slice(0, SHOWN), field = "w-full rounded-item bg-background px-3 text-base text-foreground placeholder:text-muted";
  if (done) {
    return (
      <div role="status" data-testid="meeting-contact-done" className="flex flex-wrap items-center gap-2 rounded-card bg-panel p-4 text-sm text-foreground">
        <span className="min-w-0 flex-1">{t("done", { name: done })}</span>
        <Link href="/dashboard/sales" className="inline-flex min-h-[44px] items-center px-2 font-semibold underline underline-offset-2">{t("see")}</Link>
        <button type="button" onClick={onClose} className="inline-flex min-h-[44px] items-center px-2 text-muted hover:text-foreground">{t("close")}</button>
      </div>
    );
  }
  return (
    <section aria-label={t("title")} data-testid="meeting-contact" className="flex flex-col gap-4 rounded-card bg-panel p-4">
      <div>
        <h2 className="text-sm font-semibold text-foreground">{t("title")}</h2>
        {contacts === null ? <p className="mt-2 text-sm text-muted">{t("loading")}</p> : (
          <div className="mt-2 flex flex-col gap-2">
            {contacts.length > SHOWN && <input data-testid="meeting-contact-find" value={find} onChange={(e) => setFind(e.target.value)} placeholder={t("find")} aria-label={t("find")} className={`${field} min-h-[44px]`} />}
            <div className="flex flex-wrap gap-2" role="group" aria-label={t("who")}>
              {shown.map((c) => <button key={c.id} type="button" aria-pressed={chosen === c.id} data-testid="meeting-contact-one" data-named={c.named} onClick={() => { setChosen(chosen === c.id ? null : c.id); setName(""); setWrong(""); }} className={`min-h-[44px] max-w-full break-words rounded-item px-3 text-start text-sm ${chosen === c.id ? "bg-foreground text-background" : "bg-panel-hover text-foreground"}`}>{c.lead_name}</button>)}
            </div>
            {!chosen && <input data-testid="meeting-contact-new" value={name} maxLength={MAX_CONTACT_NAME} onChange={(e) => { setName(e.target.value); setWrong(""); }} placeholder={t("newName")} aria-label={t("newName")} className={`${field} min-h-[44px]`} />}
          </div>
        )}
      </div>
      <label className="text-sm text-muted">{t("note")}<textarea data-testid="meeting-contact-note" value={note} maxLength={MAX_NOTE} rows={6} dir="auto" onChange={(e) => { setNote(e.target.value); setWrong(""); }} className={`${field} mt-1.5 py-2.5 leading-relaxed`} /></label>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("remind")}>
        <span className="text-sm text-muted">{t("remind")}</span>
        {REMIND_DAYS.map((d) => <button key={d} type="button" aria-pressed={days === d} data-testid="meeting-contact-day" data-value={d} onClick={() => setDays(days === d ? null : d)} className={`min-h-[44px] rounded-item px-3 text-sm ${days === d ? "bg-foreground text-background" : "bg-panel-hover text-foreground"}`}>{tDays("inDays", { count: d, day: day.format(remindAt(d)) })}</button>)}
      </div>
      {wrong && <p role="alert" data-testid="meeting-contact-wrong" className="text-sm text-danger">{wrong}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" data-testid="meeting-contact-write" disabled={busy || contacts === null} onClick={() => void write()} className="btn-outline min-h-[44px] font-semibold disabled:opacity-50">{busy && <ThinkingIndicator size="sm" />}{t("write")}</button>
        <button type="button" onClick={onClose} className="inline-flex min-h-[44px] items-center rounded-item px-3 text-sm text-muted hover:text-foreground">{t("close")}</button>
      </div>
    </section>
  );
}
