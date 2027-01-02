"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { ReadyWeek } from "@/lib/ready/store";
import { formatNumber } from "@/lib/format-number";

/** Ready answers, for the owner (docs/BUILD-SPECS.md 2.14 Θ): how often, what it saved, what was thought of them, and a press that takes all of them away. */
export function ReadyAnswers({ numbers }: { numbers: ReadyWeek }) {
  const t = useTranslations("dashboard.systemHealth.ready"), locale = useLocale();
  const [asking, setAsking] = useState(false), [busy, setBusy] = useState(false), [said, setSaid] = useState("");
  const n = (x: number) => formatNumber(x, locale), share = numbers.messages > 0 ? Math.round((numbers.given / numbers.messages) * 1000) / 10 : 0;
  async function clear() {
    setBusy(true);
    const res = await fetch("/api/system-health/ready", { method: "DELETE" }).then((r) => r.json(), () => null).catch(() => null) as { ok?: boolean; gone?: number } | null;
    setSaid(res?.ok ? t("gone", { count: Number(res.gone ?? 0) }) : t("failed")); setBusy(false); setAsking(false);
  }
  const rows: [string, string][] = [[t("given"), `${n(numbers.given)} (${n(share)}%)`], [t("saved"), `$${n(Math.round(numbers.savedUsd * 100) / 100)}`], [t("credits"), n(numbers.credits)], [t("again"), n(numbers.again)], [t("disliked"), n(numbers.disliked)], [t("waiting"), n(numbers.waiting)]];
  return (
    <section className="mt-8" data-testid="ready-numbers" aria-labelledby="ready-numbers-title">
      <h2 id="ready-numbers-title" className="text-sm font-medium text-foreground">{t("title")}</h2>
      <p className="mt-1 text-xs text-muted">{t("hint")}</p>
      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {rows.map(([k, v]) => <div key={k} className="surface-tight"><dt className="text-[12px] text-muted">{k}</dt><dd className="mt-1 text-sm text-foreground">{v}</dd></div>)}
      </dl>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {asking ? (
          <>
            <span className="text-sm text-foreground">{t("sure")}</span>
            <button type="button" onClick={() => void clear()} disabled={busy} data-testid="ready-clear-yes" className="btn-outline min-h-[44px]">{t("yes")}</button>
            <button type="button" onClick={() => setAsking(false)} className="btn-quiet min-h-[44px]">{t("no")}</button>
          </>
        ) : <button type="button" onClick={() => setAsking(true)} data-testid="ready-clear" className="btn-quiet min-h-[44px]">{t("clear")}</button>}
        <span role="status" className="text-xs text-muted">{said}</span>
      </div>
    </section>
  );
}
