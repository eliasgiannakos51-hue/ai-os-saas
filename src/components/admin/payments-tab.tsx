"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { Difference } from "@/lib/billing/compare";
import { RETURN_REASONS, type ReturnReason } from "@/lib/billing/returns";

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
      <AdminReturns />
    </div>
  );
}

/** What was given back in thirty days: the tool, how often, and why, and the words that were left. It is the list of what to make better. */
function AdminReturns() {
  const tBack = useTranslations("adminDashboard.payments.returns"), tReason = useTranslations("credits.notRight.reasons"), tTools = useTranslations("dashboard.tools.names"), locale = useLocale();
  const [all, setAll] = useState<{ tools: { tool: string | null; times: number; credits: number; reasons: Partial<Record<ReturnReason, number>> }[]; notes: { tool: string | null; note: string }[]; often: { email: string; times: number }[] } | null>(null);
  useEffect(() => { void fetch("/api/admin/payments?returns=1").then((r) => r.json()).then((d) => { if (d?.ok) setAll(d); }).catch(() => undefined); }, []);
  const why: Record<ReturnReason, string> = { wrong: tReason("wrong"), ignored: tReason("ignored"), ugly: tReason("ugly"), other: tReason("other") };
  const nameOf = (tool: string | null) => (tool === null ? why.other : tool === "chat" ? "Chat" : tTools(tool as never));
  return (
    <section data-testid="admin-returns">
      <h2 className="mb-3 text-sm font-semibold text-foreground">{tBack("title")}</h2>
      {all && all.tools.length === 0 && <p className="text-sm text-muted">{tBack("none")}</p>}
      <ul className="space-y-1.5">
        {(all?.tools ?? []).map((x) => (
          <li key={String(x.tool)} data-testid="admin-returned" className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-item bg-panel px-4 py-3 text-sm">
            <span className="min-w-0 flex-1 text-foreground">{nameOf(x.tool)} <span className="text-muted">{RETURN_REASONS.filter((r) => x.reasons[r]).map((r) => `${why[r]} ${x.reasons[r]}`).join(" · ")}</span></span>
            <span className="tabular-nums text-foreground">{tBack("credits", { count: x.credits, shown: new Intl.NumberFormat(locale).format(x.credits) })}</span>
          </li>
        ))}
      </ul>
      {(all?.notes.length ?? 0) > 0 && <ul className="mt-4 space-y-2 text-sm text-body">{all!.notes.map((n, i) => <li key={i}>«{n.note}» <span className="text-muted">{nameOf(n.tool)}</span></li>)}</ul>}
      {(all?.often.length ?? 0) > 0 && <p data-testid="admin-often" className="mt-4 text-sm text-warning">{tBack("often", { who: all!.often.map((o) => o.email).join(", ") })}</p>}
    </section>
  );
}
