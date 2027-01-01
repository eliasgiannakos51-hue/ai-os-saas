"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useCredits } from "@/components/credits/credits-context";
import { formatDateTime, formatNumber } from "@/lib/format-number";
import { returnableUntil, type Charge } from "@/lib/billing/returns";

/** Every charge with its tool and its moment; beside the ones of the last ten minutes, «Δεν μου κάνει». */
export function RecentCharges({ charges, names, returned, now }: { charges: Charge[]; /** What each charge's tool is called. */ names: Record<string, string>; /** The charges that went back. */ returned: Record<string, number>; now: number }) {
  const t = useTranslations("credits.usage"), tBack = useTranslations("credits.notRight"), locale = useLocale(), { returns, askBack } = useCredits();
  const [back, setBack] = useState(returned), [at, setAt] = useState(now);
  useEffect(() => { setAt(Date.now()); const tick = setInterval(() => setAt(Date.now()), 15_000); return () => clearInterval(tick); }, []);
  return (
    <ul data-testid="usage-charges">
      {charges.map((c) => (
        <li key={c.id} data-testid="usage-charge" className="flex min-h-[52px] items-center justify-between gap-3 border-b border-divider py-1 text-sm last:border-0">
          <span className="min-w-0"><span className="block truncate text-foreground">{names[c.id]}</span><time dateTime={c.at} className="text-xs text-muted">{formatDateTime(c.at, locale)}</time></span>
          <span className="flex shrink-0 items-center gap-3">
            {back[c.id] ? <span className="text-[13px] text-muted">{t("wentBack", { credits: back[c.id] })}</span>
              : returns && at < returnableUntil(c.at) ? <button type="button" data-testid="usage-return" onClick={() => askBack(c, () => setBack((b) => ({ ...b, [c.id]: c.credits })))} className="inline-flex min-h-[44px] items-center text-[13px] text-body underline underline-offset-4 hover:text-foreground">{tBack("ask")}</button> : null}
            <span className="min-w-[52px] text-end tabular-nums text-foreground">{formatNumber(c.credits, locale)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
