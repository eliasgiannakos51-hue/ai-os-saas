"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useToast } from "@/components/toast/toast-context";
import { NotRight } from "@/components/credits/not-right";
import { readPlainCharge, readUsageReceipt, type UsageReceipt } from "@/lib/billing/usage-receipt";
import type { Charge } from "@/lib/billing/returns";

type CreditsContextValue = {
  credits: number | null;
  /** The plan's monthly allowance, so consumers can compute a percentage.
   *  Without it a "20% left" warning is impossible — 200 credits is nearly
   *  everything on Free and nearly nothing on Ultimate. */
  total: number | null;
  /** What one credit is worth on THIS account (plan rate, or the cheapest
   *  credit-pack rate they bought). The pre-submit estimate must divide by
   *  the same number settlement does, or an Ultimate user is quoted less
   *  than half what they will actually be charged. */
  accountCreditPriceEur: number | null;
  /** The account's plan slug, so pre-submit estimates resolve the same
   *  per-plan margin the settlement applies (a Free-plan action settles at
   *  6x — an estimate stuck on the general 4x would quote two thirds of
   *  the real charge). */
  planSlug: string | null;
  refresh: () => Promise<number | null>;
  /**
   * Call after ANY action that may have been billed, passing the raw API
   * response. Refreshes the balance and shows the user what it cost.
   *
   * Both halves were missing. The counter only moved on a full reload —
   * refresh() existed, and its own comment claimed "called by every
   * credit-consuming action", but twelve of the seventeen components
   * using this context never called it, including chat, the Website
   * Builder, Create Studio, Ask AI and Weekly Reflection. And nothing
   * anywhere reported what an action had cost, so a charge was visible
   * only in the database.
   *
   * Safe to call with any payload: a response carrying no receipt just
   * refreshes the balance.
   */
  reportUsage: (payload: unknown) => Promise<void>;
  isAdmin: boolean;
  /** «Δεν μου κάνει» is open to this account (the switch "fair-credits"). */
  returns: boolean;
  /** Opens the question for one charge; `done` hears that it went back. */
  askBack: (charge: Charge, done?: () => void) => void;
};

const CreditsContext = createContext<CreditsContextValue | null>(null);

/** What is left is one number: the last one said takes the place of the one before it. */
const BALANCE = "balance";

// Seeded with a server-fetched initial value (see dashboard/layout.tsx) so
// the top nav never flashes a loading state on first paint; refresh() is
// called by every credit-consuming action (chat send, create anything,
// gated module creation) so the displayed number updates live without a
// full page reload.
//
// isAdmin is display-only here — admin-listed accounts (lib/auth/admin-emails.ts)
// never actually have credits deducted (api/chat, api/create both skip
// deductCredits for them), but /api/credits/balance and this row's
// credits_remaining were never plumbed to know that, so without this flag
// the top nav would show a plain, static, misleadingly-low number instead
// of reflecting their real unlimited access.
export function CreditsProvider({
  initialCredits,
  initialTotal = null,
  initialCreditPriceEur = null,
  initialPlanSlug = null,
  isAdmin = false,
  returns = false,
  children,
}: {
  initialCredits: number | null;
  initialTotal?: number | null;
  initialCreditPriceEur?: number | null;
  initialPlanSlug?: string | null;
  isAdmin?: boolean;
  returns?: boolean;
  children: ReactNode;
}) {
  const { addToast } = useToast();
  const t = useTranslations("credits");
  const [credits, setCredits] = useState<number | null>(initialCredits);
  const [total, setTotal] = useState<number | null>(initialTotal);
  const [accountCreditPriceEur, setRate] = useState<number | null>(initialCreditPriceEur);
  const [planSlug, setPlanSlug] = useState<string | null>(initialPlanSlug);
  const [asked, setAsked] = useState<{ charge: Charge; done?: () => void } | null>(null);

  // Returns the new balance so a caller can put it in the same message as
  // the charge ("Used 109 credits - 24,891 left") without a second read.
  const known = useRef<number | null>(initialCredits);
  const read = useCallback(async (): Promise<number | null> => {
    try {
      const res = await fetch("/api/credits/balance");
      const data = await res.json();
      if (res.ok && data?.ok && typeof data.credits === "number") {
        known.current = data.credits;
        setCredits(data.credits);
        if (typeof data.total === "number") setTotal(data.total);
        if (typeof data.creditPriceEur === "number") setRate(data.creditPriceEur);
        if (typeof data.planSlug === "string") setPlanSlug(data.planSlug);
        return data.credits as number;
      }
    } catch {
      // Best-effort — a failed refresh just leaves the last known balance
      // displayed until the next successful one.
    }
    return null;
  }, []);

  // «Δεν μου κάνει» stands beside what was spent, for every tool: this is the one place each of them comes to.
  const say = useCallback(async (spent: number, remaining: number | null) => {
    const said = remaining !== null ? t("usedWithRemaining", { count: spent, remaining }) : t("used", { count: spent });
    const charge = returns ? await fetch("/api/credits/returns").then((r) => r.json()).then((d): Charge | null => (d?.ok ? d.charge : null)).catch(() => null) : null;
    addToast(said, "success", charge ? { label: t("notRight.ask"), testId: "credit-return-ask", onPress: () => setAsked({ charge }) } : undefined, BALANCE);
  }, [addToast, t, returns]);

  // HALF THE TOOLS ONLY ASK FOR THE BALANCE AGAIN when they have finished. Less than before is
  // something that was paid for, so it is said for them too (the switch "fair-credits").
  const refresh = useCallback(async (): Promise<number | null> => {
    const before = known.current, now = await read();
    if (returns && before !== null && now !== null && now < before) void say(before - now, now);
    return now;
  }, [read, say, returns]);

  const reportUsage = useCallback(
    async (payload: unknown) => {
      const receipt: UsageReceipt | null = readUsageReceipt(payload) ?? (returns ? readPlainCharge(payload) : null);
      // The balance is re-read even without a receipt: an action that
      // billed through a path this component cannot see still moved it.
      const before = known.current, remaining = await read();
      if (!receipt) { if (returns && before !== null && remaining !== null && remaining < before) void say(before - remaining, remaining); return; }

      // A free chat message says how many are left, because that is the
      // number the user is actually tracking.
      if (receipt.freeRemaining !== null) {
        addToast(t("freeMessage", { count: receipt.freeRemaining }), "success", undefined, BALANCE);
        return;
      }
      if (receipt.bypass) {
        addToast(
          receipt.wouldHaveCharged !== null
            ? t("unlimitedWouldHaveCost", { count: receipt.wouldHaveCharged })
            : t("unlimited"),
          "success",
          undefined,
          BALANCE
        );
        return;
      }
      // Zero is not worth interrupting anyone for.
      if (receipt.creditsCharged <= 0) return;
      void say(receipt.creditsCharged, remaining);
    },
    [read, say, addToast, t, returns]
  );
  const askBack = useCallback((charge: Charge, done?: () => void) => setAsked({ charge, done }), []);

  return (
    <CreditsContext.Provider
      value={{ credits, total, accountCreditPriceEur, planSlug, refresh, reportUsage, isAdmin, returns, askBack }}
    >
      {children}
      {asked && <NotRight charge={asked.charge} onClose={() => setAsked(null)} onBack={() => { asked.done?.(); void read(); }} />}
    </CreditsContext.Provider>
  );
}

export function useCredits(): CreditsContextValue {
  const ctx = useContext(CreditsContext);
  if (!ctx) {
    throw new Error("useCredits must be used within a CreditsProvider");
  }
  return ctx;
}
