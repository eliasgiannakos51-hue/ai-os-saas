"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { getErrorMessage } from "@/lib/get-error-message";
import { PasswordInput } from "@/components/ui/password-input";
import { LoginSplash } from "@/components/auth/login-splash";
import { SocialAuthButtons } from "@/components/auth/social-auth-buttons";
import { Earth } from "@/components/brand/earth";

/** The one `next` this form follows: IOWork's connect link with its code. */
const IOWORK_PAIR_NEXT = /^\/dashboard\/iowork\?pair=[A-Za-z0-9-]{4,16}$/;

export function LoginForm() {
  const router = useRouter();
  const t = useTranslations("auth.login");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resetSuccess, setResetSuccess] = useState(false);
  /** Set when the Web Share target bounced an unauthenticated share here. */
  const [sharePrompt, setSharePrompt] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);

  // WHAT SENT SOMEBODY HERE, said out loud — V4.6 #11.3.
  //
  // Three routes redirect to this page with a reason attached and this
  // effect read exactly one of them. auth/callback/route.ts appends
  // `?error=` on all three of its failure paths (the provider's own
  // error, a missing code, a failed exchange) and share/route.ts appends
  // `?shared=1` when somebody shares a file into an app they are not
  // signed in to. Both landed on a plain login form: the OAuth attempt
  // that just failed looked like a page that had simply reloaded, and
  // the shared file looked like it had been thrown away.
  //
  // THE PROVIDER'S STRING IS NOT RENDERED, and there is ONE sentence for
  // every value. `?error=` can carry whatever the identity provider chose
  // to put in it, and a crafted link can carry anything at all. React
  // would escape it, so this is not about injection — it is that
  // "missing_code" is not a message to a person.
  //
  // One sentence rather than three, deliberately: the app generates
  // `missing_code` and `oauth_failed`, and a reader can do exactly the
  // same thing about either — try again, or use email and password. A
  // branch whose arms say the same thing is a branch that cannot be
  // wrong and cannot be right, and the first draft of this block had
  // one.
  // Where to go after signing in: the overview, or — only this exact shape —
  // back to IOWork's one-press connect with its code (proxy.ts sets it).
  const [nextPath, setNextPath] = useState<string | undefined>(undefined);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const next = params.get("next");
    if (next && IOWORK_PAIR_NEXT.test(next)) setNextPath(next);
    if (params.get("reset") === "success") {
      setResetSuccess(true);
    }
    if (params.has("error")) {
      setError(t("oauthFailed"));
    }
    if (params.has("shared")) {
      setSharePrompt(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      // Routed through /api/auth/login (server-side) instead of calling
      // supabase.auth.signInWithPassword directly — see that route's file
      // comment for why: repeated-failed-attempt rate limiting can only
      // be a real security boundary when enforced server-side. The
      // session cookie is set via this fetch's own Set-Cookie response
      // headers (applied to the browser's cookie store automatically,
      // same-origin), which is what goToDashboard's router.refresh()
      // below actually needs — a fresh server render re-reads those
      // cookies directly, independent of this component's own client-side
      // supabase instance.
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        // eslint-disable-next-line no-console
        console.error("Login error:", data?.error);
        // A right password on an address not yet proved: a new link has
        // been sent (api/auth/login), and the reader is told so. A 429
        // (too many failed attempts, by IP or by account — ΑΣ2-1.2) is
        // said in the reader's own language too: without this branch,
        // getErrorMessage would read the route's own English sentence
        // straight off data.error and show it untranslated.
        setError(
          data?.code === "email_not_confirmed"
            ? t("emailNotConfirmed")
            : data?.code === "rate_limited"
              ? t("rateLimited")
              : getErrorMessage(data?.error, t("failed"))
        );
        return;
      }

      // New-device security email (see api/auth/device-check) — best-effort,
      // must never block getting into the dashboard.
      try {
        await fetch("/api/auth/device-check", { method: "POST" });
      } catch (deviceCheckErr) {
        // eslint-disable-next-line no-console
        console.error("Device check failed:", deviceCheckErr);
      }

      setAuthenticated(true);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("Login threw:", err);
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

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-x-hidden bg-background px-4">
      <div className="relative z-10 w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="mb-4 flex items-center justify-center">
            <Earth variant="large" px={160} label="Ionexa" />
          </div>
          <h1 className="text-2xl font-bold text-foreground">{t("welcomeBack")}</h1>
        </div>

        {resetSuccess && (
          <p className="mb-4 rounded-card border border-success/40 bg-success/10 px-3 py-2 text-center text-xs text-success">
            {t("resetSuccess")}
          </p>
        )}

        {sharePrompt && (
          <p className="mb-4 rounded-card border border-border bg-panel px-3 py-2 text-center text-xs text-muted">
            {t("sharedSignInFirst")}
          </p>
        )}

        <div className="surface">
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
                className="w-full rounded-card border border-border bg-input px-3 py-2.5 text-sm text-foreground outline-none transition-colors duration-150 focus:border-foreground/40"
                placeholder="you@domain.com"
              />
            </div>

            <div>
              <label htmlFor="password" className="mb-1 block text-xs text-muted">
                {t("password")}
              </label>
              <PasswordInput
                id="password"
                required
                minLength={6}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-card border border-border bg-input px-3 py-2.5 text-sm text-foreground outline-none transition-colors duration-150 focus:border-foreground/40"
                placeholder="••••••••"
              />
            </div>

            {error && (
              <p className="rounded-card border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="cta-amber inline-flex min-h-[44px] w-full items-center justify-center rounded-card px-4 py-2.5 text-sm font-semibold text-button-ink disabled:opacity-50"
            >
              {loading ? t("working") : t("logIn")}
            </button>
          </form>
        </div>

        <p className="mt-4 text-center text-xs text-muted">
          {t("noAccount")}{" "}
          <Link href="/signup" className="text-foreground underline underline-offset-2">
            {t("signUp")}
          </Link>
        </p>

        <p className="mt-2 text-center text-xs text-muted">
          <Link href="/forgot-password" className="text-foreground underline underline-offset-2">
            {t("forgotPassword")}
          </Link>
        </p>
      </div>
    </main>
  );
}
