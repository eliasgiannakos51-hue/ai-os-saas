import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { diagLog } from "@/lib/diag";
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, SUPPORTED_LOCALES } from "@/i18n/constants";
import { NextResponse, type NextRequest } from "next/server";
import { signInSearch } from "@/lib/nav/after-sign-in";
import { PERMANENT_MOVES, onboardingRedirectTarget, teamRedirectTarget } from "@/lib/nav/early-redirects";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { isSuspended } from "@/lib/auth/suspension";
import { SECOND_STEP_PAGE, beforeTheCode, needsSecondStep, secondFactor } from "@/lib/auth/second-step";
import { crossSiteVerdict } from "@/lib/security/cross-site";
import { contentDomain, requestHost, routeContentHost } from "@/lib/publishing/content-origin";

export async function proxy(request: NextRequest) {
  // PUBLISHED SITES AND APPS ON A DOMAIN OF THEIR OWN, when one is set
  // (PUBLISHED_SITE_DOMAIN; lib/publishing/content-origin.ts). Decided
  // first, before any session is read: nothing on that domain is the app,
  // so there is no session there to read, and a site's page is rewritten
  // to the /s/ route that serves it. Unset, this returns null for every
  // request and nothing below changes.
  const content = routeContentHost(
    requestHost(request.headers),
    request.nextUrl.pathname,
    contentDomain(process.env.PUBLISHED_SITE_DOMAIN)
  );
  if (content) {
    if (content.kind === "rewrite") {
      const url = request.nextUrl.clone();
      url.pathname = content.pathname;
      return NextResponse.rewrite(url);
    }
    if (content.kind === "pass") return NextResponse.next();
    return new NextResponse("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }

  // NO x-pathname HEADER. One was set here for a single deploy, so the
  // root layout could trim the message catalogue per path. It could not:
  // a shared layout is not re-rendered across client-side navigations, so
  // the slice chosen for /login was still in force on /dashboard/overview
  // and the sidebar rendered its own key names. Reverted with the layout;
  // see app/layout.tsx.
  const requestHeaders = request.headers;

  // A WRITE TO THE API FROM ANOTHER SITE (2026-11-05 review, A5). Asked
  // first, before the session lookup it would otherwise pay for: a
  // browser's cross-site POST to /api/* is refused here, whichever route
  // it names, except the few that other sites reach on purpose
  // (lib/security/cross-site.ts, which lists them with their reasons).
  if (
    crossSiteVerdict({
      method: request.method,
      pathname: request.nextUrl.pathname,
      secFetchSite: request.headers.get("sec-fetch-site"),
      origin: request.headers.get("origin"),
      ownHosts: [
        request.headers.get("x-forwarded-host"),
        request.headers.get("host"),
        request.nextUrl.host,
        process.env.NEXT_PUBLIC_SITE_URL,
      ],
    }) === "refuse"
  ) {
    return NextResponse.json({ ok: false, code: "cross_site_refused" }, { status: 403 });
  }

  let response = NextResponse.next({
    request: { headers: requestHeaders },
  });

  // TEMPORARY diagnostic logging for the "Mission Control/Timeline data
  // disappears on refresh" investigation — logs whether this request's
  // session cookie needed a refresh (session/auth-token-expiry hypothesis
  // from that investigation). Only fires for /dashboard routes so it
  // doesn't spam every asset/API request. Safe to remove once confirmed
  // live; see dashboard/mission/page.tsx and next.config.mjs for the rest
  // of this investigation's logging + the staleTimes fix.
  const isDashboardPath = request.nextUrl.pathname.startsWith("/dashboard");
  let cookieRefreshHappened = false;

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          cookieRefreshHappened = true;
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request: { headers: requestHeaders } });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
    error: middlewareUserError,
  } = await supabase.auth.getUser();

  if (isDashboardPath) {
    diagLog(`[middleware-diag] ${request.nextUrl.pathname} at ${new Date().toISOString()} -> user=${
        user?.id ?? "null"
      } error=${middlewareUserError?.message ?? "none"} cookieRefreshed=${cookieRefreshHappened}`);
  }

  // ------------------------------------------------------------------
  // The account's language, pushed onto the cookie next-intl reads.
  // ------------------------------------------------------------------
  // i18n/request.ts resolves the locale from the NEXT_LOCALE cookie and
  // nothing else, because it runs on EVERY server render and an auth round
  // trip there would be a network call per page. This middleware already
  // pays for exactly one getUser() per request, so the account's stored
  // preference is free to read right here — and writing it back onto the
  // cookie is what makes the setting an account setting rather than a
  // per-browser one. A new phone, a new browser, or cleared site data all
  // arrive with no cookie and get the right language on the FIRST render.
  //
  // The account wins over a differing cookie, deliberately. Changing the
  // language on the laptop has to change it on the phone, which it cannot
  // do if a stale cookie outranks the stored value. Both selectors write
  // the account first and the cookie second (lib/locale-preference.ts), so
  // the two only ever disagree when the account is the newer of the two.
  //
  // Nothing happens for a signed-out visitor, or for an account that has
  // never picked a language: their cookie is the only opinion in the
  // system and it is left exactly as it is.
  const preferredLocale = user?.user_metadata?.preferred_locale;
  if (
    typeof preferredLocale === "string" &&
    (SUPPORTED_LOCALES as readonly string[]).includes(preferredLocale) &&
    request.cookies.get(LOCALE_COOKIE)?.value !== preferredLocale
  ) {
    // Two writes, and both are needed. The request cookie is what THIS
    // render sees (the response is rebuilt from the mutated headers, the
    // same trick setAll() above uses); the response cookie is what the
    // browser keeps for the next request.
    request.cookies.set(LOCALE_COOKIE, preferredLocale);
    const rebuilt = NextResponse.next({ request: { headers: requestHeaders } });
    // Carry over anything setAll() already wrote — rebuilding the response
    // from scratch would drop a rotated Supabase refresh token, which is
    // the exact failure DEFECT 1 below documents.
    response.cookies.getAll().forEach((cookie) => rebuilt.cookies.set(cookie));
    response = rebuilt;
    response.cookies.set(LOCALE_COOKIE, preferredLocale, {
      path: "/",
      maxAge: LOCALE_COOKIE_MAX_AGE,
      sameSite: "lax",
    });
  }

  const isAuthRoute =
    request.nextUrl.pathname.startsWith("/login") ||
    request.nextUrl.pathname.startsWith("/signup");
  const isDashboardRoute = request.nextUrl.pathname.startsWith("/dashboard");

  // DEFECT 1 (fixed here): both redirects below used to return a FRESH
  // NextResponse.redirect(), which does not carry the cookies that
  // setAll() wrote onto `response` moments earlier.
  //
  // Why that loses data rather than just logging someone out: Supabase
  // ROTATES refresh tokens. When getUser() above refreshes an expired
  // access token, the old refresh token is spent server-side and a new
  // pair is written to `response`. If the request then redirects, that
  // response is discarded and the browser keeps the OLD, now-spent
  // cookies. The next request presents a refresh token Supabase has
  // already retired, the refresh fails, and the session silently
  // degrades to anonymous — at which point every RLS-scoped query
  // returns ZERO ROWS WITH NO ERROR, which is exactly what "my missions
  // disappeared" looks like from the outside.
  //
  // Copying the cookies onto the redirect keeps the rotation chain
  // intact across every response path, not just the pass-through one.
  function withRefreshedCookies(redirect: NextResponse): NextResponse {
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    return redirect;
  }

  if (!user && isDashboardRoute) {
    const url = request.nextUrl.clone();
    url.search = signInSearch(request.nextUrl);
    url.pathname = "/login";
    return withRefreshedCookies(NextResponse.redirect(url));
  }

  // A SUSPENDED ACCOUNT (2026-11-05 review, A1; lib/auth/suspension.ts).
  // The ban refuses the next sign-in and the next refresh; this refuses
  // the access token that is still alive, which can be up to an hour. Read
  // from app_metadata (only the service role writes it) and from the ban
  // itself, on the user getUser() just returned — no extra round trip.
  // Every API call is refused by code; pages go to /suspended.
  if (user && isSuspended(user)) {
    const path = request.nextUrl.pathname;
    if (path.startsWith("/api/")) {
      return withRefreshedCookies(NextResponse.json({ ok: false, code: "account_suspended" }, { status: 403 }));
    }
    if (isDashboardRoute || path.startsWith("/onboarding")) {
      const url = request.nextUrl.clone();
      url.pathname = "/suspended";
      url.search = "";
      return withRefreshedCookies(NextResponse.redirect(url));
    }
  }

  // AN ADDRESS NOT YET PROVED (NEEDS 22, lib/auth/confirm-email.ts). An
  // account opened with a password has no session until its link is
  // followed; this is the second wall, for a session that exists anyway
  // (a sign-in the Supabase project let through). Pages go to
  // /verify-email; API calls are refused by code — except the two that
  // exist to get out of this state, and sign-out.
  if (user && !user.email_confirmed_at) {
    const path = request.nextUrl.pathname;
    const isApi = path.startsWith("/api/");
    const exempt =
      path.startsWith("/api/auth/resend-confirmation") ||
      path.startsWith("/auth/") ||
      path === "/verify-email";
    if (!exempt && isApi) {
      return withRefreshedCookies(
        NextResponse.json({ ok: false, code: "email_not_confirmed" }, { status: 403 })
      );
    }
    if (!exempt && (isDashboardRoute || path.startsWith("/onboarding"))) {
      const url = request.nextUrl.clone();
      url.pathname = "/verify-email";
      url.search = "";
      return withRefreshedCookies(NextResponse.redirect(url));
    }
  }

  // A SECOND CODE, WHERE ITS PERSON ASKED FOR ONE (docs/QUEUE.md SA3, lib/auth/second-step.ts). The password alone is not enough for that
  // account: pages go to the code, API calls are refused by name. The session is read only for an account that has a factor, and only for its
  // level: getUser() above has just checked it.
  if (user && secondFactor(user)) {
    const path = request.nextUrl.pathname;
    const { data } = await supabase.auth.getSession();
    if (needsSecondStep(user, data.session?.access_token) && !beforeTheCode(path)) {
      if (path.startsWith("/api/")) {
        return withRefreshedCookies(NextResponse.json({ ok: false, code: "second_step_needed" }, { status: 403 }));
      }
      if (isDashboardRoute || isAuthRoute || path.startsWith("/onboarding")) {
        const url = request.nextUrl.clone();
        const next = signInSearch(request.nextUrl);
        url.pathname = SECOND_STEP_PAGE;
        url.search = next;
        return withRefreshedCookies(NextResponse.redirect(url));
      }
    }
  }

  // REDIRECTS DECIDED HERE, NOT IN THE PAGE (issue #61, React #310).
  // A dashboard page that redirects has already started streaming
  // (app/dashboard/loading.tsx), so its redirect reaches the browser as a
  // client-side navigation racing the router's prefetches — the crash.
  // Answered here it is a plain HTTP redirect. lib/nav/early-redirects.ts
  // has the measurement; the pages keep the same check as a fallback.
  if (user && isDashboardRoute) {
    const moved = PERMANENT_MOVES[request.nextUrl.pathname];
    if (moved) {
      const url = request.nextUrl.clone();
      url.pathname = moved;
      return withRefreshedCookies(NextResponse.redirect(url, 308));
    }
    if (request.nextUrl.pathname === "/dashboard/team") {
      const target = teamRedirectTarget({
        isAdmin: isAdminEmail(user.email),
        userMetadata: user.user_metadata,
        setupParam: request.nextUrl.searchParams.get("setup"),
        joinParam: request.nextUrl.searchParams.get("join"),
      });
      if (target) {
        const url = request.nextUrl.clone();
        url.pathname = target;
        url.search = "";
        return withRefreshedCookies(NextResponse.redirect(url));
      }
    }
    // One extra read, on Home only — the page runs the same one, and the
    // alternative is the crash on the first screen a new account sees.
    if (request.nextUrl.pathname === "/dashboard/overview") {
      const { data, error } = await supabase
        .from("user_onboarding")
        .select("completed_at, skipped_at")
        .eq("user_id", user.id)
        .maybeSingle();
      const target = onboardingRedirectTarget({ error, state: data });
      if (target) {
        const url = request.nextUrl.clone();
        url.pathname = target;
        url.search = "";
        return withRefreshedCookies(NextResponse.redirect(url));
      }
    }
  }

  if (user && isAuthRoute) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard/overview";
    return withRefreshedCookies(NextResponse.redirect(url));
  }

  return response;
}

export const config = {
  matcher: [
    // Every request that isn't a static asset runs the auth check above,
    // which includes a Supabase getUser() round trip. Anything that is
    // fetched by a browser or an email client rather than navigated to
    // belongs in this exclusion list — .webmanifest was missing, so the
    // manifest fetch (which Next serves with crossorigin=use-credentials,
    // i.e. WITH cookies) paid for a full auth round trip on every cold
    // load. The same omission is what made the old extensionless
    // /email-logo route run middleware on every image fetch from every
    // inbox; that route is gone and its replacement is a real .png.
    // `s/` — published sites (V3 Task 2). These are served to the public
    // web with no session at all: the route reads through the service-role
    // client and never touches a cookie. Running the auth middleware on
    // them would add a Supabase getUser() round trip to every page view by
    // every anonymous visitor of every customer's site — the single
    // highest-traffic path in the product paying for a session lookup
    // whose result is discarded. Excluded for that reason, not to skip a
    // check: there is no check to skip.
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|s/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|webmanifest)$).*)",
  ],
};
