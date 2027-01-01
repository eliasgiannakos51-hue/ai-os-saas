"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useToast } from "@/components/toast/toast-context";
import type { Line } from "@/lib/morning/note";

type Wish = { wanted: boolean; hour: number; telegram: boolean };

/** «ΠΡΩΙΝΗ ΕΝΗΜΕΡΩΣΗ» in Settings (docs/MASTER.md, Part 18 §5.11): on or off, at what hour, where; and what this morning's would say, before anybody turns it on. */
export function MorningSettings() {
  const t = useTranslations("morning.settings"), locale = useLocale(), { addToast } = useToast();
  const [wish, setWish] = useState<Wish | null>(null), [ready, setReady] = useState(true), [hasTelegram, setHasTelegram] = useState(false), [lines, setLines] = useState<Line[] | null>(null), [busy, setBusy] = useState(false);
  const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
  useEffect(() => { void fetch("/api/morning").then((r) => r.json()).then((d) => { if (d?.ok) { setWish(d.wish); setReady(d.ready); setHasTelegram(d.hasTelegram); } }).catch(() => undefined); }, []);
  async function put(next: Wish) {
    const before = wish;
    setWish(next);
    const d = await fetch("/api/morning", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...next, timezone: timezone() }) }).then((r) => r.json()).catch(() => null);
    if (d?.ok) return;
    setWish(before);
    addToast(d?.code === "not_ready" ? t("notReady") : t("failed"), "error");
  }
  async function show() {
    setBusy(true);
    const d = await fetch(`/api/morning?show=1&locale=${locale}&timezone=${encodeURIComponent(timezone())}`).then((r) => r.json()).catch(() => null);
    setBusy(false);
    if (d?.ok) setLines(d.lines as Line[]);
    else addToast(t("failed"), "error");
  }
  if (!wish) return null;
  const row = "flex min-h-[44px] cursor-pointer items-center gap-3 text-sm text-foreground";
  return (
    <section id="morning" aria-labelledby="morning-title" data-testid="morning" className="mb-6 surface">
      <h2 id="morning-title" className="text-base font-semibold text-foreground">{t("title")}</h2>
      <p className="mt-1 text-sm leading-relaxed text-muted">{t("why")}</p>
      {!ready && <p className="mt-3 text-sm text-muted">{t("notReady")}</p>}
      <div className="mt-3 flex flex-col">
        <label className={row}><input type="checkbox" checked={wish.wanted} disabled={!ready} data-testid="morning-wanted" onChange={(e) => void put({ ...wish, wanted: e.target.checked })} className="h-5 w-5 shrink-0 accent-foreground" />{t("wanted")}</label>
        {wish.wanted && (
          <>
            <label className={row}>{t("hour")}
              <select value={wish.hour} data-testid="morning-hour" onChange={(e) => void put({ ...wish, hour: Number(e.target.value) })} className="min-h-[44px] rounded-item bg-panel px-3 text-sm text-foreground">
                {[5, 6, 7, 8, 9, 10, 11].map((h) => <option key={h} value={h}>{new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }).format(new Date(Date.UTC(2027, 0, 1, h)))}</option>)}
              </select>
            </label>
            {hasTelegram && <label className={row}><input type="checkbox" checked={wish.telegram} data-testid="morning-telegram" onChange={(e) => void put({ ...wish, telegram: e.target.checked })} className="h-5 w-5 shrink-0 accent-foreground" />{t("telegram")}</label>}
          </>
        )}
      </div>
      <button type="button" data-testid="morning-show" disabled={busy} onClick={() => void show()} className="btn-quiet mt-2 disabled:opacity-40">{busy && <ThinkingIndicator size="sm" />}{t("show")}</button>
      {lines && (lines.length === 0 ? <p role="status" data-testid="morning-none" className="mt-3 text-sm text-muted">{t("none")}</p> : (
        <ul data-testid="morning-lines" className="mt-3 flex flex-col">
          {lines.map((l, i) => <li key={i} className="text-sm text-body">{l.href ? <Link href={l.href} className="inline-flex min-h-[44px] items-center text-foreground hover:underline">{l.text}</Link> : <span className="inline-flex min-h-[44px] items-center">{l.text}</span>}</li>)}
        </ul>
      ))}
    </section>
  );
}
