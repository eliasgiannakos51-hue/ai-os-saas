"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { Difference } from "@/lib/billing/compare";

type Open = { email: string; amount_cents: number; currency: string; tries: number; next_try_at: string | null; paused_at: string | null; needs_person: boolean; last4: string | null };

/** Who has not paid, and whether Stripe and our accounts agree (api/admin/payments). Read, never changed, from here. */
export function AdminPaymentsTab() {
  const t = useTranslations("adminDashboard.payments"), locale = useLocale();
  const [open, setOpen] = useState<Open[] | null>(null), [compared, setCompared] = useState<{ same: number; differences: Difference[] } | null>(null), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  useEffect(() => { void fetch("/api/admin/payments").then((r) => r.json()).then((d) => { if (d.ok) setOpen(d.open); else setFailed(true); }).catch(() => setFailed(true)); }, []);
  async function compare() {
    setBusy(true); setFailed(false);
    const d = await fetch("/api/admin/payments?compare=1").then((r) => r.json()).catch(() => null);
    if (d?.ok) setCompared(d); else setFailed(true);
    setBusy(false);
  }
  const names = { paysNoPlan: t("paysNoPlan"), planNoPay: t("planNoPay") };
  return (
    <div className="space-y-8" data-testid="admin-payments">
      {failed && <p role="status" className="text-sm text-warning">{t("failed")}</p>}
      <section>
        <h2 className="mb-3 text-sm font-semibold text-foreground">{t("open")}</h2>
        {open && open.length === 0 && <p className="text-sm text-muted">{t("none")}</p>}
        <ul className="space-y-1.5">
          {(open ?? []).map((p, i) => (
            <li key={i} data-testid="admin-unpaid" className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-item bg-panel px-4 py-3 text-sm">
              <span className="w-full min-w-0 break-all text-foreground sm:w-auto sm:flex-1">{p.email}</span>
              <span className="tabular-nums text-foreground">{new Intl.NumberFormat(locale, { style: "currency", currency: p.currency.toUpperCase() }).format(p.amount_cents / 100)}</span>
              <span className="text-xs text-muted">{t("tries", { n: p.tries })}{p.next_try_at ? ` · ${t("next", { day: new Date(p.next_try_at).toLocaleDateString(locale, { day: "numeric", month: "short" }) })}` : ""}{p.paused_at ? ` · ${t("paused")}` : ""}</span>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <button type="button" disabled={busy} onClick={() => void compare()} data-testid="admin-compare" className="btn-outline min-h-[44px] px-4 text-sm disabled:opacity-50">{t("compare")}</button>
        {compared && compared.differences.length === 0 && <p role="status" className="mt-3 text-sm text-muted">{t("same", { n: compared.same })}</p>}
        {compared && compared.differences.length > 0 && <ul className="mt-3 space-y-1.5">{compared.differences.map((d, i) => <li key={i} data-testid="admin-difference" className="rounded-item bg-panel px-4 py-3 text-sm"><span className="text-foreground">{d.account}</span> <span className="text-muted">{names[d.kind]} · {d.subscription ?? "—"} · {d.detail}</span></li>)}</ul>}
      </section>
    </div>
  );
}
