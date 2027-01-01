import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { openProblem } from "@/lib/billing/problems";

/**
 * A payment that did not go through, said on top of every page until it does (the owner's «31»,
 * part 5: the same message in the bar, in the email and in Telegram). It cannot be closed: it goes
 * when it is paid. `full` is the one on the Billing card, with the way to pay and every sentence.
 */
export async function PaymentProblem({ userId, full = false }: { userId: string; full?: boolean }) {
  const p = await openProblem(await createClient(), userId);
  if (!p) return null;
  const t = await getTranslations("billingProblem"), locale = await getLocale(), amount = new Intl.NumberFormat(locale, { style: "currency", currency: p.currency.toUpperCase() }).format(p.amount_cents / 100);
  const card = p.last4 ? t("card", { last4: p.last4 }) : t("yourCard"), title = p.paused_at ? t("pausedTitle") : p.needs_person ? t("personTitle") : t("failedTitle", { amount });
  const why = p.reason === "funds" ? t("reasons.funds") : p.reason === "expired" ? t("reasons.expired") : p.reason === "card" ? t("reasons.card") : t("reasons.bank");
  const day = p.next_try_at ? new Date(p.next_try_at).toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Athens" }) : "";
  const body = p.paused_at ? `${t("pausedBody", { amount })} ${t("nothingLost")}` : p.needs_person ? t("personBody", { amount, card }) : `${t("failedBody", { amount, card })} ${why} ${t("nextTry", { day })}`;
  if (!full) {
    return (
      <div role="status" data-testid="payment-bar" data-paused={Boolean(p.paused_at)} className="notice-warning mx-4 mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm sm:mx-6">
        <span className="min-w-0 flex-1">{title}</span>
        <Link href="/dashboard/settings#billing" className="inline-flex min-h-[44px] items-center font-semibold underline underline-offset-4">{t("see")}</Link>
      </div>
    );
  }
  return (
    <div data-testid="payment-problem" className="notice-warning mb-6 space-y-3 px-4 py-4 text-sm leading-relaxed">
      <p className="font-semibold">{title}</p>
      <p className="text-foreground">{body}</p>
      {p.pay_url && <a href={p.pay_url} target="_blank" rel="noopener noreferrer" data-testid="payment-pay" className="inline-flex min-h-[44px] items-center rounded-item bg-foreground/15 px-4 font-semibold text-foreground transition-colors hover:bg-foreground/25">{t("pay")}</a>}
    </div>
  );
}
