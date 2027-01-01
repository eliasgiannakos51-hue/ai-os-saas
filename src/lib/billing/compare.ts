/**
 * STRIPE AND OUR ACCOUNTS, SIDE BY SIDE (the owner's «31», part 11, «νυχτερινή αντιπαραβολή»): who
 * pays and does not have what they pay for, and who has a plan nobody pays for. It changes nothing:
 * the owner reads it and decides. Pure: scripts/tests/billing-retries.test.mjs runs it.
 */
export type PaidSubscription = { id: string; status: string; customer: string; userId: string | null };
export type PlannedAccount = { id: string; email: string; tier: string; subscriptionId: string | null; /** A plan that was given: a tester, the owner, a member of a team. */ given: boolean };
export type Difference = { kind: "paysNoPlan" | "planNoPay"; account: string; subscription: string | null; detail: string };
/** What counts as paying: a payment that is being tried again still is. */
const PAYING = new Set(["active", "trialing", "past_due"]);

export function differences(subscriptions: readonly PaidSubscription[], accounts: readonly PlannedAccount[]): { same: number; differences: Difference[] } {
  const byId = new Map(accounts.map((a) => [a.id, a])), bySubscription = new Map(accounts.filter((a) => a.subscriptionId).map((a) => [a.subscriptionId!, a])), paid = new Map(subscriptions.map((s) => [s.id, s]));
  const out: Difference[] = [];
  let same = 0;
  for (const s of subscriptions) {
    if (!PAYING.has(s.status)) continue;
    const account = bySubscription.get(s.id) ?? (s.userId ? byId.get(s.userId) : undefined);
    if (account && account.tier !== "free" && (account.subscriptionId === s.id || account.subscriptionId === null)) same++;
    else out.push({ kind: "paysNoPlan", account: account?.email || s.customer, subscription: s.id, detail: account ? account.tier : "—" });
  }
  for (const a of accounts) {
    if (a.tier === "free" || a.given) continue;
    const s = a.subscriptionId ? paid.get(a.subscriptionId) : undefined;
    if (!s || !PAYING.has(s.status)) out.push({ kind: "planNoPay", account: a.email, subscription: a.subscriptionId, detail: s ? s.status : a.tier });
  }
  return { same, differences: out };
}
