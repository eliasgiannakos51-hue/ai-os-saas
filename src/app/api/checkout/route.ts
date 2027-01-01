import { NextResponse } from "next/server";
import { diagLog } from "@/lib/diag";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createStripeClient } from "@/lib/stripe/server";
import { getPlan, isPaidPlanSlug, isBillingInterval, type BillingInterval } from "@/lib/billing/plans";
import { planChangeDirection, scheduledDowngradePhases } from "@/lib/billing/plan-change";
import { getPlanPriceId, getPlanFromPriceId, getTeamSeatPriceId } from "@/lib/billing/price-ids";
import { logApiError } from "@/lib/log-error";
import { mergeUserMetadata } from "@/lib/auth/user-metadata";
import { checkRateLimit } from "@/lib/rate-limit";
import { getSiteUrl } from "@/lib/site-url";
import { openProblem } from "@/lib/billing/problems";

export const dynamic = "force-dynamic";

const CHECKOUT_MAX_ATTEMPTS = 10;
const CHECKOUT_WINDOW_MINUTES = 60;

// "MISSING" / "EMPTY" / "set (len=N, prefix='price_12…')" — never the full
// value, safe for production logs.
function maskEnvVar(value: string | undefined): string {
  if (value === undefined) return "MISSING (env var not set)";
  if (value.trim() === "") return "EMPTY (env var set to empty string)";
  return `set (len=${value.length}, prefix='${value.slice(0, 8)}…')`;
}

export async function POST(request: Request) {
  try {
    let plan: string;
    let discountCode: string;
    let successPath: string;
    let interval: BillingInterval;
    try {
      const body = await request.json();
      plan = typeof body?.plan === "string" ? body.plan : "";
      // Monthly unless the client explicitly asks for annual. Validated
      // against the union rather than trusted, because it selects a
      // Stripe price and therefore an amount to charge.
      interval = isBillingInterval(body?.interval) ? body.interval : "month";
      discountCode =
        typeof body?.discountCode === "string" ? body.discountCode.trim().slice(0, 100) : "";
      successPath =
        typeof body?.successPath === "string" && body.successPath.startsWith("/")
          ? body.successPath
          : "/dashboard/settings?checkout=success";
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid request body." }, { status: 400 });
    }

    if (!isPaidPlanSlug(plan)) {
      return NextResponse.json(
        { ok: false, error: "Unknown or unsupported plan." },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ ok: false, error: "Not authenticated." }, { status: 401 });
    }

    const { allowed } = await checkRateLimit({
      scope: "checkout",
      identifier: user.id,
      maxAttempts: CHECKOUT_MAX_ATTEMPTS,
      windowMinutes: CHECKOUT_WINDOW_MINUTES,
    });
    if (!allowed) {
      return NextResponse.json(
        { ok: false, error: "Too many checkout attempts. Please try again later." },
        { status: 429 }
      );
    }

    const planDefinition = getPlan(plan);
    const planPriceId = getPlanPriceId(plan, interval);
    // Team seats are only a paid, purchasable add-on for plans that both
    // support team collaboration AND don't already include seats for free
    // (Professional: pay-per-seat; Ultimate/Enterprise: teamSeatsIncluded,
    // no line item needed at all — see lib/billing/plans.ts). Starter/
    // Growth checkouts must not fail just because STRIPE_PRICE_TEAM_SEAT
    // isn't set, since they never use it either.
    const needsPaidTeamSeats = Boolean(planDefinition?.hasTeamSeats && !planDefinition.teamSeatsIncluded);
    const teamSeatPriceId = needsPaidTeamSeats ? getTeamSeatPriceId() : undefined;
    if (!planPriceId || (needsPaidTeamSeats && !teamSeatPriceId)) {
      // Masked (never the real value) so this is safe to leave in
      // production logs — tells you exactly which env var is the problem
      // without needing to reproduce with real Stripe keys locally.
      // eslint-disable-next-line no-console
      console.error(
        "[checkout] Billing is not configured yet. — env var check:",
        JSON.stringify({
          plan,
          hasTeamSeats: planDefinition?.hasTeamSeats ?? null,
          STRIPE_SECRET_KEY: maskEnvVar(process.env.STRIPE_SECRET_KEY),
          STRIPE_PRICE_STARTER: maskEnvVar(process.env.STRIPE_PRICE_STARTER),
          STRIPE_PRICE_GROWTH: maskEnvVar(process.env.STRIPE_PRICE_GROWTH),
          STRIPE_PRICE_PROFESSIONAL: maskEnvVar(process.env.STRIPE_PRICE_PROFESSIONAL),
          STRIPE_PRICE_ULTIMATE: maskEnvVar(process.env.STRIPE_PRICE_ULTIMATE),
          STRIPE_PRICE_TEAM_SEAT: maskEnvVar(process.env.STRIPE_PRICE_TEAM_SEAT),
          resolvedPlanPriceId: maskEnvVar(planPriceId),
          resolvedTeamSeatPriceId: maskEnvVar(teamSeatPriceId),
        })
      );
      logApiError("/api/checkout", new Error("Missing Stripe price id env var"), { plan });
      return NextResponse.json(
        { ok: false, error: "Billing is not configured yet." },
        { status: 500 }
      );
    }

    // TEMPORARY diagnostic logging for the "Business signup flow doesn't
    // work end-to-end" investigation — logs the exact resolved checkout
    // shape right before Stripe is called, since this sandbox has no
    // network path to api.stripe.com to reproduce it directly. Safe to
    // remove once confirmed live.
    diagLog(`[checkout-diag] plan=${plan} userId=${user.id} successPath=${successPath} needsPaidTeamSeats=${needsPaidTeamSeats} teamSeatPriceId=${maskEnvVar(teamSeatPriceId)} planPriceId=${maskEnvVar(planPriceId)}`);

    const stripe = createStripeClient();

    // WHAT IS OWED COMES FIRST. A second subscription beside one whose payment is being tried again
    // would be charged, and tomorrow the first one too (lib/billing/problems.ts). Paying it opens
    // everything again, and then the plan is changed as for anybody who pays.
    const owed = await openProblem(supabase, user.id);
    if (owed?.pay_url) return NextResponse.json({ ok: true, url: owed.pay_url });

    // Reuse the Stripe customer already linked to this user (set the first
    // time they ever checked out), or create one and persist its id so
    // every future checkout/portal/webhook call can find it again.
    let customerId = user.user_metadata?.stripe_customer_id as string | undefined;
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: user.email,
        metadata: { supabase_user_id: user.id },
      });
      customerId = customer.id;

      // Merged, not replaced. This wrote `{ ...user.user_metadata,
      // stripe_customer_id }` from a snapshot taken at the top of the
      // request; a Stripe webhook or a team grant landing in that window was
      // erased by it. One key is all this route means to change.
      const merged = await mergeUserMetadata(
        user.id,
        { stripe_customer_id: customerId },
        { context: "/api/checkout" }
      );
      if (!merged) {
        logApiError("/api/checkout", new Error("merge_user_metadata failed"), {
          stage: "persist_customer_id",
        });
      }
    }

    const siteUrl = getSiteUrl();

    // ------------------------------------------------------------------
    // ALREADY SUBSCRIBED? CHANGE THE SUBSCRIPTION, DO NOT SELL A SECOND ONE.
    // ------------------------------------------------------------------
    //
    // This route only ever created Checkout Sessions. A customer on
    // Starter who pressed "Growth" therefore got a SECOND active
    // subscription: billed for both, credited for neither correctly (the
    // webhook re-derives the tier from whichever subscription the event
    // was about), and with no proration for the Starter time they had
    // already paid for.
    //
    // Updating the existing subscription is what makes a plan change
    // possible at all, and the two directions are different operations:
    //   UPGRADE  -> always_invoice now, applied only once that invoice is
    //               paid (pending_if_incomplete): the bigger plan for the
    //               difference, minus credit for the unused remainder.
    //   DOWNGRADE-> nothing changes today. A subscription schedule moves
    //               the subscription to the lower plan when the period
    //               already paid for ends, with no proration: the customer
    //               keeps what they bought until then, and nothing of the
    //               higher plan is credited back after its allowance was
    //               used (lib/billing/plan-change.ts).
    const existingSubscriptionId =
      typeof user.user_metadata?.stripe_subscription_id === "string"
        ? user.user_metadata.stripe_subscription_id
        : "";
    if (existingSubscriptionId) {
      // ONLY "STRIPE DOES NOT KNOW THIS SUBSCRIPTION" FALLS THROUGH. A
      // subscription id Stripe no longer has (deleted in the dashboard,
      // wrong environment) must not block the customer from buying, so a
      // failed retrieve goes on to a normal Checkout Session below. A
      // failure AFTER the subscription is known to be live does not: that
      // customer already pays, and a new session would sell them a second
      // subscription.
      let existing: Awaited<ReturnType<typeof stripe.subscriptions.retrieve>> | null = null;
      try {
        existing = await stripe.subscriptions.retrieve(existingSubscriptionId);
      } catch (err) {
        logApiError("/api/checkout", err, { stage: "update_existing_subscription" });
      }
      const live = existing !== null && (existing.status === "active" || existing.status === "trialing");
      // The plan line, as opposed to the team-seat line.
      const planItem = live ? existing!.items.data.find((item) => getPlanFromPriceId(item.price.id)) : undefined;
      const current = planItem ? getPlanFromPriceId(planItem.price.id) : null;

      if (existing && live && planItem && current) {
        try {
          // A downgrade already waiting at period end is a schedule on the
          // subscription. Anything else this route does has to take it off
          // first: Stripe refuses most direct changes to a scheduled
          // subscription, and choosing a plan is choosing THAT plan.
          const scheduleRef = (existing as unknown as { schedule?: string | { id: string } | null }).schedule;
          const scheduleId = typeof scheduleRef === "string" ? scheduleRef : scheduleRef?.id ?? null;

          if (planItem.price.id === planPriceId) {
            // Choosing the plan already being paid for, while a downgrade
            // waits, means "stay on it": the schedule is released and
            // nothing else changes.
            if (scheduleId) {
              await stripe.subscriptionSchedules.release(scheduleId);
              return NextResponse.json({ ok: true, unchanged: true, downgradeCancelled: true, redirectPath: successPath });
            }
            // Nothing to change. Returned as a success with no url so the
            // client shows "you are already on this plan" rather than
            // bouncing the user through a Stripe page that would create a
            // duplicate subscription.
            return NextResponse.json({ ok: true, unchanged: true, redirectPath: successPath });
          }

          const direction = planChangeDirection({
            fromSlug: current.slug,
            fromInterval: current.interval,
            toSlug: plan,
            toInterval: interval,
          });

          // TWO CLICKS MUST NOT BE TWO CHARGES.
          //
          // `always_invoice` on an upgrade does not schedule anything: it
          // creates a prorated invoice and charges the card there and
          // then. This call had no replay protection of any kind, while
          // the two Stripe calls that were harder to get wrong — the
          // affiliate transfer and the overage invoice item — both had
          // it. A double-submit (two tabs, a retry after a timeout, a
          // client that fires twice) sends two updates that both read the
          // OLD price and both prorate from it.
          //
          // The route's own rate limit does not stop it: ten checkout
          // attempts an hour is the right bound for "stop hammering
          // Stripe" and far too loose for "charge this card once".
          //
          // THE PRIMARY GUARD IS OURS, not Stripe's. consume_rate_limit()
          // is atomic — measured at exactly N of 30 concurrent callers
          // allowed, in rate-limit-atomicity.dbtest.mjs — so one intent
          // gets through and the other is refused, whatever the timing.
          // Two minutes covers a double-submit and expires long before a
          // customer could legitimately want the same change again.
          const changeGuard = await checkRateLimit({
            scope: "subscription_change",
            identifier: `${user.id}:${plan}:${interval}`,
            maxAttempts: 1,
            windowMinutes: 2,
          });
          if (!changeGuard.allowed) {
            // 409, not 429: this is not "too fast", it is "that change is
            // already in flight". The first request is doing the work.
            return NextResponse.json(
              { ok: true, updated: true, alreadyInFlight: true, redirectPath: successPath },
              { status: 409 }
            );
          }

          // THE BACKSTOP, and its limitation stated rather than left to be
          // discovered. A Stripe idempotency key lives for 24 hours, so a
          // key derived only from (subscription, plan, interval) would
          // silently no-op a customer who moved A -> B -> A -> B inside a
          // day: Stripe would replay the first response and the plan would
          // not change while the app reported success. The two-minute
          // bucket keeps the replay window at the size of a double-click.
          // A pair of clicks that straddles a bucket boundary is not
          // deduped HERE — that is what the database guard above is for,
          // and it has no buckets.
          const bucket = Math.floor(Date.now() / 120000);

          if (direction === "downgrade") {
            // AT PERIOD END, WITH NO PRORATION (2026-11-05). This applied at
            // once with create_prorations, which credited the unused part
            // of the higher plan back to the customer after its allowance
            // had already been spent. The plan now stays as bought until
            // the paid period ends; the schedule switches it then.
            const schedule = scheduleId
              ? await stripe.subscriptionSchedules.retrieve(scheduleId)
              : await stripe.subscriptionSchedules.create(
                  { from_subscription: existingSubscriptionId },
                  { idempotencyKey: `sub_schedule:${existingSubscriptionId}:${bucket}` }
                );
            const nowSeconds = Math.floor(Date.now() / 1000);
            const currentPhase =
              schedule.phases.find((p) => p.start_date <= nowSeconds && nowSeconds < p.end_date) ?? schedule.phases[0];
            if (!currentPhase) throw new Error("subscription schedule has no current phase");
            const seatPriceId = getTeamSeatPriceId();
            const phases = scheduledDowngradePhases({
              currentStart: currentPhase.start_date,
              currentEnd: currentPhase.end_date,
              currentItems: existing.items.data.map((item) => ({ price: item.price.id, quantity: item.quantity ?? 1 })),
              currentPlanPriceId: planItem.price.id,
              nextPlanPriceId: planPriceId,
              nextInterval: interval,
              // The paid seat line goes when the lower plan has no paid seats.
              dropPriceIds: !needsPaidTeamSeats && seatPriceId ? [seatPriceId] : [],
              nextMetadata: { supabase_user_id: user.id, plan, interval },
            });
            await stripe.subscriptionSchedules.update(
              schedule.id,
              { end_behavior: "release", proration_behavior: "none", phases },
              { idempotencyKey: `sub_downgrade:${schedule.id}:${plan}:${interval}:${bucket}` }
            );
            const effectiveAt = new Date(currentPhase.end_date * 1000).toISOString();
            diagLog(
              `[checkout-diag] downgrade scheduled id=${existingSubscriptionId} ${current.slug}/${current.interval} -> ${plan}/${interval} at=${effectiveAt}`
            );
            // The webhook moves the tier when Stripe switches the
            // subscription at period end, and the paid renewal resets the
            // balance at the lower plan then. Settings says when, in the
            // reader's language (components/billing/checkout-notice.tsx).
            return NextResponse.json({
              ok: true,
              updated: true,
              scheduled: true,
              effectiveAt,
              redirectPath: "/dashboard/settings?checkout=scheduled",
            });
          }

          // An upgrade replaces any downgrade that was waiting.
          if (scheduleId) await stripe.subscriptionSchedules.release(scheduleId);

          // NO PLAN WITHOUT PAYMENT (ΑΣ-4.3, 2026-10-05). An upgrade is a
          // PENDING update: Stripe applies the new price only once the
          // prorated invoice is paid, and drops the change if it is not.
          // Without it the subscription took the bigger price at once and
          // the invoice was left to be paid later — and the webhook reads
          // the plan from the subscription's price.
          //
          // Stripe refuses `metadata` on a pending update; nothing reads it
          // for the plan (the webhook reads the price).
          const subscriptionUpdate = {
            items: [{ id: planItem.id, price: planPriceId, quantity: 1 }],
            proration_behavior: "always_invoice" as const,
            payment_behavior: "pending_if_incomplete" as const,
            // Stripe otherwise keeps the old anniversary when moving
            // between intervals, which bills a full year on a date the
            // customer has no reason to expect.
            ...(current.interval !== interval ? { billing_cycle_anchor: "now" as const } : {}),
            expand: ["latest_invoice"],
          };

          const updated = await stripe.subscriptions.update(existingSubscriptionId, subscriptionUpdate, {
            idempotencyKey: `sub_update:${existingSubscriptionId}:${plan}:${interval}:${bucket}`,
          });

          // THE PAYMENT DID NOT GO THROUGH YET — most often a bank asking
          // the customer to confirm. The plan has NOT changed (that is the
          // pending update above); the customer is sent to Stripe's own
          // page for that invoice to finish paying, and the change applies
          // when they do. Unpaid, Stripe expires it and nothing changes.
          if (updated.pending_update) {
            const invoice = updated.latest_invoice;
            const payUrl =
              invoice && typeof invoice === "object" && typeof invoice.hosted_invoice_url === "string"
                ? invoice.hosted_invoice_url
                : null;
            diagLog(
              `[checkout-diag] subscription update pending payment id=${existingSubscriptionId} -> ${plan}/${interval}`
            );
            if (payUrl) return NextResponse.json({ ok: true, pendingPayment: true, url: payUrl });
            return NextResponse.json(
              // A code, not a sentence: components/billing/subscribe-button.tsx
              // shows pricing.paymentPending in the reader's language.
              { ok: false, code: "payment_pending" },
              { status: 402 }
            );
          }

          diagLog(
            `[checkout-diag] subscription updated id=${existingSubscriptionId} ${current.slug}/${current.interval} -> ${plan}/${interval} direction=${direction}`
          );
          // The webhook (customer.subscription.updated) owns the tier and
          // the credits from here — the same path a renewal takes, so a
          // plan change and a renewal cannot diverge.
          return NextResponse.json({ ok: true, updated: true, redirectPath: successPath });
        } catch (err) {
          // The customer has a live subscription, so this is NOT the
          // fall-through case: a second Checkout Session here would sell
          // them a second subscription. Refused, and nothing changed.
          logApiError("/api/checkout", err, { stage: "change_existing_subscription" });
          return NextResponse.json({ ok: false, code: "plan_change_failed" }, { status: 502 });
        }
      }
    }

    // Stripe's own "Add promotion code" field (allow_promotion_codes) and a
    // pre-applied discount (discounts) are mutually exclusive on a Checkout
    // Session — a code typed in the signup flow resolves to a Stripe
    // promotion_code id and pre-applies it; with no code, fall back to
    // letting Stripe show its own entry field, same as before this existed.
    let discounts: { promotion_code: string }[] | undefined;
    if (discountCode) {
      const matches = await stripe.promotionCodes.list({
        code: discountCode,
        active: true,
        limit: 1,
      });
      const promo = matches.data[0];
      if (promo) {
        discounts = [{ promotion_code: promo.id }];
      }
      // An unrecognized code is ignored rather than failing checkout — the
      // user can still enter it manually via allow_promotion_codes below.
    }

    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: customerId,
      ...(discounts ? { discounts } : { allow_promotion_codes: true }),
      line_items: [
        { price: planPriceId, quantity: 1 },
        ...(teamSeatPriceId
          ? [
              {
                price: teamSeatPriceId,
                quantity: 0,
                adjustable_quantity: { enabled: true, minimum: 0, maximum: 50 },
              },
            ]
          : []),
      ],
      success_url: `${siteUrl}${successPath}`,
      cancel_url: `${siteUrl}/pricing?checkout=cancelled`,
      metadata: { supabase_user_id: user.id, plan, interval },
      subscription_data: {
        metadata: { supabase_user_id: user.id, plan, interval },
      },
    });

    diagLog(`[checkout-diag] session created id=${session.id} url=${session.url ? "present" : "MISSING"} success_url=${session.success_url}`);

    if (!session.url) {
      logApiError("/api/checkout", new Error("Checkout session has no url"), { plan });
      return NextResponse.json(
        { ok: false, error: "Could not start checkout. Please try again." },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true, url: session.url });
  } catch (err) {
    logApiError("/api/checkout", err);
    return NextResponse.json(
      { ok: false, error: "Could not start checkout. Please try again." },
      { status: 500 }
    );
  }
}
