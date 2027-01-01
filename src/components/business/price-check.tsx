"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useToast } from "@/components/toast/toast-context";
import { dayNames, priceText, spansText } from "@/lib/business/profile";
import type { Apart } from "@/lib/business/before";

/**
 * BEFORE IT GOES OUT (docs/MASTER.md, Part 18 §5.8, «τιμές που δεν συμφωνούν με το προφίλ»): where this
 * site or these posts say another price than «Η επιχείρησή μου», it is said beside «publish», and one
 * press corrects it; beside them its hours, its phone, its email and links that no longer open
 * (lib/business/before.ts). It never stops anybody: a price may be an offer. By rules and for no credits
 * (lib/business/prices.ts), and silent for whoever has no profile.
 */
type Wrong = { name: string; price: number; real: number };
export function PriceCheck({ tool, id, stamp, back }: { tool: "site" | "posts"; id: string; /** Changes when the work does, so that it is looked at again. */ stamp: string; /** Where the corrected piece is opened again. */ back: string }) {
  const t = useTranslations("business"), locale = useLocale(), { addToast } = useToast(), [wrong, setWrong] = useState<{ list: Wrong[]; apart: Apart[]; currency: string } | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => {
    let here = true;
    setWrong(null);
    fetch(`/api/business/prices?tool=${tool}&id=${id}&all=1`).then((r) => (r.ok ? r.json() : null)).then((d) => { if (here && d?.ok && (d.places.length || d.apart?.length)) setWrong({ list: d.places[0]?.wrong ?? [], apart: d.apart ?? [], currency: d.currency }); }).catch(() => undefined);
    return () => { here = false; };
  }, [tool, id, stamp]);
  if (!wrong) return null;
  async function correct() {
    setBusy(true);
    const d = await fetch("/api/business/prices", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: [{ tool, id }], note: t("places.note") }) }).then((r) => r.json()).catch(() => null);
    // Opened again as it now is: what is on the screen was written before.
    if (d?.ok && d.done.length) window.location.assign(back);
    else { setBusy(false); addToast(d?.ok ? t("places.busy", { count: 1 }) : t("fail.other"), "error"); }
  }
  const money = (n: number) => priceText(n, wrong.currency, locale), days = dayNames(locale);
  const say = (a: Apart) => a.what === "link" ? t("check.link", { url: a.said }) : a.what === "hours" ? t("check.hours", { day: days[a.day], said: a.said, real: a.real.length ? spansText(a.real) : t("card.closed") }) : a.what === "phone" ? t("check.phone", { said: a.said, real: a.real }) : t("check.email", { said: a.said, real: a.real });
  return (
    <section data-testid="price-check" aria-label={t("check.title")} className="rounded-item bg-panel px-4 py-3 text-sm">
      <p className="font-semibold text-foreground">{t("check.title")}</p>
      <ul className="mt-1 text-body">{wrong.list.slice(0, 4).map((w, i) => <li key={i}>{t("check.says", { name: w.name, was: money(w.price), now: money(w.real) })}</li>)}{wrong.apart.slice(0, 6).map((a, i) => <li key={`a${i}`} data-testid="price-check-apart" data-what={a.what} className="break-words">{say(a)}</li>)}</ul>
      {wrong.list.length > 0 && <button type="button" data-testid="price-check-put" disabled={busy} onClick={() => void correct()} className="btn-quiet mt-2">{busy && <ThinkingIndicator size="sm" />}{t("places.put")}</button>}
    </section>
  );
}
