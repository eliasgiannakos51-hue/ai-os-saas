"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { CalendarDays } from "lucide-react";
import { useToast } from "@/components/toast/toast-context";

/** The line of components/business/business-day.tsx and its answers: a post, closed that day, or nothing this year. */
export function BusinessDayAnswer({ says, askClosed, post }: { says: string; askClosed: boolean; post: string }) {
  const t = useTranslations("business.day"), { addToast } = useToast(), [gone, setGone] = useState(false), [busy, setBusy] = useState(false);
  async function answer(closed: boolean) {
    setBusy(true);
    const d = await fetch("/api/business/day", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ closed }) }).then((r) => r.json()).catch(() => null);
    setBusy(false);
    if (!d?.ok) return addToast(t("failed"), "error");
    setGone(true);
    if (closed) addToast(t("closedKept"));
  }
  if (gone) return null;
  return (
    <section data-testid="coming-day" aria-label={says} className="mt-6 rounded-card bg-panel p-4">
      <p className="flex items-start gap-2.5 text-sm text-foreground"><CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden="true" />{says}</p>
      <div className="mt-2 flex flex-wrap gap-2 ps-6">
        <Link href={post} data-testid="coming-day-post" className="btn-quiet">{t("makePost")}</Link>
        {askClosed && <button type="button" disabled={busy} data-testid="coming-day-closed" onClick={() => void answer(true)} className="btn-quiet">{t("closed")}</button>}
        <button type="button" disabled={busy} data-testid="coming-day-no" onClick={() => void answer(false)} className="btn-quiet">{t("no")}</button>
      </div>
    </section>
  );
}
