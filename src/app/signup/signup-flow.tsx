"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useTranslations, useLocale } from "next-intl";
import { backTo } from "@/lib/nav/after-sign-in";
import { Check, ChevronLeft, X } from "lucide-react";
import { getErrorMessage } from "@/lib/get-error-message";
import { isPasswordStrong } from "@/lib/password-strength";
import {
  PLANS,
  CURRENCY_SYMBOL,
  TEAM_SEAT_PRICE,
  isPaidPlanSlug,
  type Plan,
  type PlanSlug,
} from "@/lib/billing/plans";
import { PasswordInput } from "@/components/ui/password-input";
import { PasswordStrengthChecklist } from "@/components/auth/password-strength-checklist";
import { GeneratePasswordButton } from "@/components/auth/generate-password-button";
import { LoginSplash } from "@/components/auth/login-splash";
import { cleanAsk, keepAsk } from "@/lib/landing/first-ask";
import { Earth } from "@/components/brand/earth";
import { SocialAuthButtons } from "@/components/auth/social-auth-buttons";
import { COUNTRIES } from "@/lib/countries";
import { formatNumber } from "@/lib/format-number";

const FIELD_CLASS =
  "w-full rounded-card border border-border bg-input px-3 py-2.5 text-sm text-foreground outline-none transition-colors duration-150 focus:border-foreground/40";

type Step = 1 | 2;

// Same capability set the /pricing comparison table checks — condensed to a
// quick-scan ✓/✗ list under each plan card here instead of a full table row
// per capability. Only real, server-enforced capabilities go here (see
// lib/billing/plans.ts's PlanCapabilities comment) — things like chat
// memory and data export aren't plan-gated anywhere in the app, so they're
// deliberately not listed as a differentiator here either.
// THE ROWS ARE DERIVED, NOT LISTED. What stood here was seven entries
// written beside the code that rendered them, as English string
// literals, and the owner read the result off production on 2026-09-19:
// "every plan shows THE SAME list of 7 features… Free says it has Team
// collaboration. IT DOES NOT." The data was right and the ✕ saying so
// was `text-muted/50` — 2.25:1 on this panel, measured — so seven rows
// read as seven ticks. See lib/billing/plan-capability-rows.ts.

// New accounts start on plan selection instead of being asked to upgrade
// afterward. A ?plan=<slug> query param (used by pricing page's per-plan
// buttons and the team-invite email, which always passes plan=free) skips
// straight to step 2 with that plan pre-selected — read from
// window.location instead of useSearchParams() so this page doesn't need a
// Suspense boundary, same pattern as login-form.tsx's ?mode= handling.
/** What one plan card shows: a catalog row id and the cell for this
 *  plan. Built on the server — see page.tsx for why it cannot be built
 *  here. */
export type PlanCapabilityRows = Record<
  string,
  { id: string; cell: { type: "check" | "cross" | "unlimited" } | { type: "value"; text: string } }[]
>;

export function SignupFlow({ capabilityRows }: { capabilityRows: PlanCapabilityRows }) {
  const router = useRouter();
  const t = useTranslations("auth.signup");
  const locale = useLocale();
  const tPricing = useTranslations("pricing");

  const [step, setStep] = useState<Step>(1);
  const [selectedPlan, setSelectedPlan] = useState<PlanSlug>("free");
  // "Business" isn't a real plan slug (see lib/billing/plans.ts — team
  // collaboration is a Professional+ capability, not a 7th tier), so this
  // doesn't add a new PlanSlug. Picking it just aliases selectedPlan to
  // "professional" (the cheapest team-capable plan) and remembers the
  // intent, so checkout can route straight into team setup afterward —
  // same "Set Up Team" concept /pricing already has, now reachable during
  // signup itself instead of only after the fact.
  const [wantsTeamSetup, setWantsTeamSetup] = useState(false);
  // Where to send Stripe's checkout success redirect once this brand-new
  // account's own checkout call (below) completes — read from ?successPath=
  // so SubscribeButton's 401-redirect-to-signup path (see
  // components/billing/subscribe-button.tsx) can carry a caller-specific
  // destination (e.g. the "Set Up Team" pricing card sending new signups
  // straight to /dashboard/team) through account creation. Falls back to
  // the existing default when absent, so every other entry into signup is
  // unaffected.
  const [successPath, setSuccessPath] = useState<string | undefined>(undefined);
  // Somebody who was asked into a team and has no account yet comes back to that link (lib/nav/after-sign-in.ts).
  const [nextPath, setNextPath] = useState<string | undefined>(undefined);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [country, setCountry] = useState("");
  const [discountCode, setDiscountCode] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  // Set when the account exists and a confirmation link is on its way
  // (lib/auth/confirm-email.ts): nobody is signed in until it is followed.
  const [checkEmail, setCheckEmail] = useState(false);
  const [ask, setAsk] = useState("");

  // Enterprise is Contact Sales only (custom pricing, no Stripe price to
  // self-serve checkout with) — never selectable here.
  const selectablePlans = PLANS.filter((p) => p.slug !== "enterprise");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const planParam = params.get("plan");
    if (planParam && selectablePlans.some((p) => p.slug === planParam)) {
      setSelectedPlan(planParam as PlanSlug);
      setStep(2);
    }
    // What was written on the front page is shown here and kept for after the welcome (lib/landing/first-ask.ts).
    const askParam = cleanAsk(params.get("ask"));
    if (askParam) { setAsk(askParam); keepAsk(askParam); }
    setNextPath(backTo(params.get("next")));
    const successPathParam = params.get("successPath");
    if (successPathParam) {
      setSuccessPath(successPathParam);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Logs the EXACT raw HTTP response — status + body text — before any
  // JSON.parse runs, then parses it. If a report says the UI shows a raw
  // "{}" string, this is what proves (or disproves) whether that came from
  // the network layer itself rather than from how the parsed object was
  // later handled.
  async function readRawResponse(res: Response, label: string): Promise<unknown> {
    const rawText = await res.text();
    try {
      return JSON.parse(rawText);
    } catch (parseErr) {
      // eslint-disable-next-line no-console
      console.error(`${label} — response body was not valid JSON`, {
        status: res.status,
        rawBody: rawText,
        parseError: parseErr instanceof Error ? parseErr.message : String(parseErr),
      });
      throw new Error(
        `Server returned an unexpected response (status ${res.status}). Please try again.`
      );
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!termsAccepted) {
      setError(t("mustAgreeToTerms"));
      return;
    }
    if (!isPasswordStrong(password)) {
      setError(t("passwordRequirementsNotMet"));
      return;
    }

    setLoading(true);
    try {
      const signupRes = await fetch("/api/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          termsAccepted,
          country: country || undefined,
          inviteCode: inviteCode.trim() || undefined,
          // Where the confirmation link lands: someone who chose a paid plan
          // resumes on the pricing page, signed in, and starts checkout
          // there themselves — nothing charges on arrival.
          next: isPaidPlanSlug(selectedPlan) ? "/pricing" : (nextPath ?? "/dashboard/overview"),
        }),
      });
      const signupData = (await readRawResponse(signupRes, "/api/signup")) as {
        ok?: boolean;
        error?: unknown;
        confirmEmail?: boolean;
      };
      if (!signupRes.ok || !signupData.ok) {
        // eslint-disable-next-line no-console
        console.error("/api/signup returned error:", signupData.error);
        setError(getErrorMessage(signupData.error, "Signup failed."));
        return;
      }

      // THE ADDRESS FIRST (NEEDS 22). The account exists; the session and,
      // for a paid plan, checkout follow the link in the mail.
      if (signupData.confirmEmail) {
        setCheckEmail(true);
        return;
      }

      // Free plan: no Stripe involved, straight to the dashboard.
      if (!isPaidPlanSlug(selectedPlan)) {
        setAuthenticated(true);
        return;
      }

      // Paid plan: the account already exists at this point — now start
      // Stripe Checkout for it. This depends on the STRIPE_PRICE_* env vars
      // documented in src/lib/billing/price-ids.ts / the README's Billing
      // section; /api/checkout returns "Billing is not configured yet." if
      // they aren't set.
      const checkoutRes = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plan: selectedPlan,
          discountCode: discountCode.trim() || undefined,
          // Same successPath the pricing page's "Set Up Team" button uses
          // (see components/billing/subscribe-button.tsx), so picking
          // Business here lands the new account straight on team setup
          // instead of the plain dashboard overview.
          successPath: successPath ?? (wantsTeamSetup ? "/dashboard/team?setup=success" : "/dashboard/overview"),
        }),
      });
      const checkoutData = (await readRawResponse(checkoutRes, "/api/checkout")) as {
        ok?: boolean;
        error?: unknown;
        url?: string;
      };
      if (!checkoutRes.ok || !checkoutData.ok || !checkoutData.url) {
        // eslint-disable-next-line no-console
        console.error("/api/checkout returned error:", checkoutData.error);
        setError(
          getErrorMessage(
            checkoutData.error,
            "Your account was created, but checkout couldn't start. You can subscribe from Settings."
          )
        );
        return;
      }

      window.location.href = checkoutData.url;
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("Signup flow threw:", err);
      setError(getErrorMessage(err, t("failed")));
    } finally {
      setLoading(false);
    }
  }

  function goToDashboard() {
    router.push(nextPath ?? "/dashboard/overview");
    router.refresh();
  }

  if (authenticated) {
    return <LoginSplash onDone={goToDashboard} />;
  }

  if (checkEmail) {
    return (
      <main className="flex min-h-screen items-center justify-center overflow-x-hidden bg-background px-4">
        <div className="w-full max-w-md text-center">
          <div className="mb-6 flex items-center justify-center">
            <Earth variant="large" px={160} label="Ionexa" />
          </div>
          <div className="rounded-card bg-panel p-6">
            <h1 className="text-lg font-semibold text-foreground">{t("checkEmailTitle")}</h1>
            <p className="mt-3 text-sm text-muted">{t("checkEmailBody", { email })}</p>
          </div>
        </div>
      </main>
    );
  }

  const plan = PLANS.find((p) => p.slug === selectedPlan);

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-x-hidden bg-background px-4 py-10">
      <div className={`relative z-10 w-full ${step === 1 ? "max-w-3xl" : "max-w-md"}`}>
        <div className="mb-8 text-center">
          <div className="mb-4 flex items-center justify-center">
            <Earth variant="large" px={160} label="Ionexa" />
          </div>
          <h1 className="text-2xl font-bold text-foreground">
            {step === 1 ? t("chooseYourPlan") : t("createYourAccount")}
          </h1>
          {ask && <p data-testid="signup-ask" className="mx-auto mt-3 max-w-md text-sm text-muted">{t("buildIntent", { text: ask })}</p>}
        </div>

        <div className="mx-auto mb-8 max-w-xs">
          <div className="flex items-center gap-2">
            <div className="h-1 flex-1 rounded-full bg-button" />
            <div className={`h-1 flex-1 rounded-full ${step >= 2 ? "bg-button" : "bg-border"}`} />
          </div>
          <p className="mt-2 text-center text-xs text-muted">{t("step", { step })}</p>
        </div>

        {step === 1 && (
          <div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {selectablePlans.map((p) => {
                const selected = p.slug === selectedPlan;
                return (
                  <button
                    key={p.slug}
                    type="button"
                    onClick={() => {
                      setSelectedPlan(p.slug);
                      setWantsTeamSetup(false);
                    }}
                    aria-pressed={selected && !wantsTeamSetup}
                    className={`relative flex flex-col items-start rounded-card border p-4 text-start transition-all duration-150 ${
                      selected && !wantsTeamSetup
                        ? "border-foreground/40 bg-foreground/[0.04]"
                        : "border-border bg-panel hover:border-foreground/40"
                    }`}
                  >
                    {p.highlighted && (
                      <span className="absolute -top-2.5 end-3 inline-flex items-center rounded-full bg-button px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-button-ink">
                        {t("mostPopular")}
                      </span>
                    )}
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-foreground">{p.name}</span>
                      {selected && <Check className="h-4 w-4 shrink-0 text-foreground" aria-hidden="true" />}
                    </div>
                    <p className="mt-1 text-lg font-bold text-foreground">
                      {typeof p.price === "number" ? `${CURRENCY_SYMBOL}${p.price}` : tPricing("custom")}
                      {typeof p.price === "number" && p.price > 0 && (
                        <span className="text-xs font-normal text-muted">{tPricing("perMonth")}</span>
                      )}
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      {p.monthlyCredits === "custom"
                        ? tPricing("features.customCredits")
                        : tPricing("features.creditsPerMonth", { count: p.monthlyCredits })}
                    </p>

                    {/* ONE LIST, generated from the plans. It used to be
                        two: seven hand-written rows with a ✓/✕, then the
                        plan's own marketing features underneath, which
                        repeated part of the first list in different words
                        ("Website & Automation Builder" above, "Website &
                        Automation Builder access" below). */}
                    <ul className="mt-3 w-full space-y-1.5 border-t border-border pt-3">
                      {(capabilityRows[p.slug] ?? []).map((row) => {
                        const included = row.cell.type !== "cross";
                        return (
                          <li
                            key={row.id}
                            // ITEMS-START AND WRAPPING, not truncate. Two
                            // of these labels are a full sentence
                            // ("Αρχεία καταγραφής για ιστότοπους,
                            // εφαρμογές, εικόνες και βίντεο") and at
                            // 390px a truncated row tells the reader
                            // nothing at all — which is the same failure
                            // as the invisible ✕, one step along.
                            className={`flex items-start gap-1.5 text-[11px] leading-snug ${
                              included ? "text-foreground/80" : "text-muted"
                            }`}
                          >
                            {included ? (
                              <Check className="mt-0.5 h-3 w-3 shrink-0 text-success" aria-hidden="true" />
                            ) : (
                              /* NOT text-muted/50. At half opacity this
                                 glyph is 2.25:1 against the panel in dark
                                 and 2.35:1 in light — below the 3:1 WCAG
                                 asks of a non-text graphic, and against a
                                 tick at 9.58:1. Full muted is 5.34:1 and
                                 7.73:1. */
                              <X className="mt-0.5 h-3 w-3 shrink-0 text-muted" aria-hidden="true" />
                            )}
                            <span className="min-w-0 flex-1">{tPricing(`rows.${row.id}`)}</span>
                            {row.cell.type === "value" && (
                              <span className="shrink-0 font-semibold text-foreground">{row.cell.text}</span>
                            )}
                            {row.cell.type === "unlimited" && (
                              <span className="shrink-0 font-semibold text-foreground">
                                {tPricing("values.unlimited")}
                              </span>
                            )}
                            <span className="sr-only">
                              {included ? tPricing("values.yes") : tPricing("values.no")}
                            </span>
                          </li>
                        );
                      })}
                    </ul>

                  </button>
                );
              })}

              {/* "Business" — same option /pricing offers via its Business
                  card + "Set Up Team" flow, now reachable during signup
                  itself instead of only after the fact. Not a 7th plan
                  slug (see wantsTeamSetup's own comment above): selecting
                  it aliases selectedPlan to "professional" and remembers
                  the intent so checkout can route straight into team
                  setup. Lives as the 6th card in the SAME grid as the 5
                  real plans (so on lg's 3-column layout it lands directly
                  beside Ultimate, same row) with matching size/structure —
                  a first-class choice from the start, not a secondary
                  add-on underneath.

                  data-deploy-check below is a TEMPORARY, invisible-in-UI
                  marker (renders into the HTML attribute, unlike a JSX
                  comment) — proves whether a given deployment is actually
                  running this exact commit. View-source (or curl) the
                  live /signup page and search for
                  "deploy-check-business-grid-v2"; if it's absent, that
                  deployment predates this fix and isn't a code bug —
                  remove this attribute once verified. See /pricing's own
                  Business card for the same pattern used earlier. */}
              <button
                type="button"
                data-deploy-check="deploy-check-business-grid-v2"
                onClick={() => {
                  setSelectedPlan("professional");
                  setWantsTeamSetup(true);
                }}
                aria-pressed={wantsTeamSetup}
                className={`relative flex flex-col items-start rounded-card border p-4 text-start transition-all duration-150 ${
                  wantsTeamSetup
                    ? "border-foreground/40 bg-foreground/[0.04]"
                    : "border-border bg-panel hover:border-foreground/40"
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">
                    {tPricing("businessTitle")}
                  </span>
                  {wantsTeamSetup && (
                    <Check className="h-4 w-4 shrink-0 text-foreground" aria-hidden="true" />
                  )}
                </div>
                <p className="mt-1 text-lg font-bold text-foreground">
                  +{CURRENCY_SYMBOL}
                  {TEAM_SEAT_PRICE}
                  <span className="text-xs font-normal text-muted">{tPricing("perMonth")}</span>
                </p>
                <p className="mt-1 text-xs text-muted">{tPricing("businessSubtitle")}</p>

                <p className="mt-3 w-full border-t border-border pt-3 text-[11px] text-foreground/80">
                  {tPricing("businessCardDescription", {
                    price: `${CURRENCY_SYMBOL}${TEAM_SEAT_PRICE}`,
                  })}
                </p>

                <ul className="mt-3 w-full space-y-1.5 border-t border-border pt-3">
                  {[
                    tPricing("businessFeatureBase"),
                    tPricing("businessFeatureFullAccess"),
                    tPricing("businessFeatureFreeOnUltimate"),
                    tPricing("businessFeatureManage"),
                  ].map((feature) => (
                    <li
                      key={feature}
                      className="flex items-start gap-1.5 text-[11px] text-foreground/80"
                    >
                      <Check className="mt-0.5 h-3 w-3 shrink-0 text-success" aria-hidden="true" />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setStep(2)}
              className="cta-amber mt-6 inline-flex min-h-[44px] w-full items-center justify-center rounded-card px-4 py-2.5 text-sm font-semibold text-button-ink"
            >
              {t("continue")}
            </button>

            <p className="mt-4 text-center text-xs text-muted">
              {t("alreadyHaveAccount")}{" "}
              <Link href={nextPath ? `/login?next=${encodeURIComponent(nextPath)}` : "/login"} className="text-foreground underline underline-offset-2">
                {t("logIn")}
              </Link>
            </p>
          </div>
        )}

        {step === 2 && (
          <div className="surface">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="mb-4 inline-flex items-center gap-1 text-xs text-muted transition-colors duration-150 hover:text-foreground"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              {wantsTeamSetup ? tPricing("businessTitle") : (plan?.name ?? "Free")} plan — {t("change")}
            </button>

            {/* Social sign-in always creates a FREE account (see
                app/auth/callback/route.ts's bootstrap): a paid plan needs a
                Stripe Checkout session, which needs an account to attach a
                customer to, so it can only ever happen after the account
                exists. That's the same ordering the email/password path
                uses — it just runs both steps back-to-back in
                handleSubmit. A social signup that picked a paid plan
                therefore lands on Free and upgrades from Settings > Billing,
                rather than being silently charged or silently downgraded. */}
            <SocialAuthButtons next={nextPath} />

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="email" className="mb-1 block text-xs text-muted">
                  {t("email")}
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={FIELD_CLASS}
                  placeholder="you@domain.com"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label htmlFor="password" className="block text-xs text-muted">
                    {t("password")}
                  </label>
                  <GeneratePasswordButton onGenerate={setPassword} />
                </div>
                <PasswordInput
                  id="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={FIELD_CLASS}
                  placeholder="••••••••"
                />
                <div className="mt-2">
                  <PasswordStrengthChecklist password={password} />
                </div>
              </div>

              <div>
                <label htmlFor="country" className="mb-1 block text-xs text-muted">
                  {t("country")}
                </label>
                <select
                  id="country"
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className={FIELD_CLASS}
                >
                  <option value="">{t("countryPlaceholder")}</option>
                  {COUNTRIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="discountCode" className="mb-1 block text-xs text-muted">
                  {t("discountCode")}
                </label>
                <input
                  id="discountCode"
                  type="text"
                  autoComplete="off"
                  value={discountCode}
                  onChange={(e) => setDiscountCode(e.target.value)}
                  className={FIELD_CLASS}
                  placeholder={t("discountCodePlaceholder")}
                />
              </div>

              <div>
                <label htmlFor="inviteCode" className="mb-1 block text-xs text-muted">
                  {t("inviteCode")}
                </label>
                <input
                  id="inviteCode"
                  type="text"
                  autoComplete="off"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  className={FIELD_CLASS}
                  placeholder={t("inviteCodePlaceholder")}
                />
              </div>

              <label className="flex items-start gap-2.5 text-xs text-muted">
                <input
                  type="checkbox"
                  required
                  checked={termsAccepted}
                  onChange={(e) => setTermsAccepted(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded-item border-border bg-input text-foreground accent-foreground outline-none focus:ring-2 focus:ring-foreground/40"
                />
                <span>
                  {t("agreeTerms")}{" "}
                  <Link
                    href="/terms"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-foreground underline underline-offset-2"
                  >
                    {t("termsOfService")}
                  </Link>{" "}
                  {t("and")}{" "}
                  <Link
                    href="/privacy"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-foreground underline underline-offset-2"
                  >
                    {t("privacyPolicy")}
                  </Link>
                </span>
              </label>

              {error && (
                <p className="rounded-card border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={loading || !termsAccepted || !isPasswordStrong(password)}
                className="cta-amber inline-flex min-h-[44px] w-full items-center justify-center rounded-card px-4 py-2.5 text-sm font-semibold text-button-ink disabled:opacity-50"
              >
                {loading
                  ? t("working")
                  : isPaidPlanSlug(selectedPlan)
                    ? t("continueToPayment")
                    : t("createAccount")}
              </button>
            </form>
          </div>
        )}
      </div>
    </main>
  );
}
