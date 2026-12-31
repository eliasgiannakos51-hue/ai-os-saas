// Every route, in a production build: does it load, is it clean, does it
// fit on a phone?
//
// The three failures this catches are the ones that reach a user before
// anyone notices. A 500 on a route nobody clicks in review. An
// unresolved i18n key rendering its own dotted path as body text. A page
// that scrolls sideways at 375px, which on a phone makes the layout feel
// broken even when every element is present.
//
// Deliberately NOT in the build gate. `next build` runs test:unit, and a
// suite that needs a port, a browser and a writable node_modules is not a
// gate — it is a coin flip. That mistake already cost one Vercel deploy.
// This lives in `npm run test:prod` and runs after a build, not inside
// one; billing-coverage.test.mjs asserts no *.test.mjs can bind a port.
//
// Run: node scripts/tests/routes-smoke.prodtest.mjs
import http from "node:http";
import { spawn } from "node:child_process";
// Needles resolved out of the locale the page says it is in, rather than
// typed in English. This file already opens a Greek context further down;
// before this, the design section asserted "Animated gradient" against a
// screen whose language it never asked about.
import { quoteForSelector, uiRe, uiTextStrict } from "./lib/ui-text.mjs";

let pass = 0,
  fail = 0;
function check(name, actual, expected) {
  const a = JSON.stringify(actual),
    e = JSON.stringify(expected);
  if (a === e) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    fail++;
    console.log(`  FAIL  ${name}\n        expected ${e}\n        actual   ${a}`);
  }
}
function checkTrue(name, cond, detail) {
  check(name, Boolean(cond), true);
  if (!cond && detail !== undefined) console.log(`        ${detail}`);
}

const USER = {
  id: "00000000-0000-4000-8000-000000000001",
  aud: "authenticated",
  role: "authenticated",
  email: "owner@example.com",
  email_confirmed_at: "2026-01-01T00:00:00Z",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  app_metadata: { provider: "email", providers: ["email"] },
  // Free by default, because most of this file checks what a brand-new
  // account sees. Section 4 raises it: Deep Research is Starter-and-above,
  // so on a free account that page renders an upgrade wall and "the
  // examples are missing" would be a true statement about the wrong
  // screen. Asserting a feature is discoverable requires an account that
  // can reach the feature.
  user_metadata: {},
  identities: [],
};

/** Swapped in for the sections that need a paying account. */
function setPlan(tier) {
  USER.user_metadata = tier ? { subscription_tier: tier } : {};
}

// --- a local stand-in for the Supabase project ------------------------
// GoTrue's /auth/v1/user plus PostgREST table reads. Every table answers
// with an empty result unless named, which is all the dashboard layout
// needs to render its shell.
const TABLE_ROWS = {
  user_credits: [{ user_id: USER.id, credits_remaining: 500, credits_total: 500 }],
  // All Tools drew no square while `all-tools-tiles` was off. That switch
  // was removed on 2026-10-22 (the owner's critical message: nothing
  // behind a verified-working switch should be invisible) — the page now
  // always renders the squares and group headings this run reads below.
};

const supaHits = [];
const supa = http.createServer((req, res) => {
  // CORS — the same headers scripts/lib/prod-harness.mjs sends, and for
  // the same reason it wrote down after losing hours to it.
  //
  // This file has its OWN stand-in Supabase; it predates the shared
  // harness and never got the lesson the shared one learned. The page and
  // this server are on different ports, so any BROWSER-side Supabase call
  // is cross-origin. /dashboard/settings and /dashboard/team read
  // notification_settings and notification_preferences from the browser,
  // Chromium blocked the preflight, and this file reported two console
  // errors on two pages that were behaving perfectly — every run, for as
  // long as nobody ran it. Real Supabase sends these headers; a stand-in
  // that does not is not standing in for it.
  res.setHeader("Access-Control-Allow-Origin", req.headers.origin ?? "*");
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "authorization, x-client-info, apikey, content-type, x-supabase-api-version, prefer, accept-profile, content-profile, range"
  );
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  res.setHeader("Access-Control-Expose-Headers", "content-range, x-supabase-api-version");
  res.setHeader("Access-Control-Max-Age", "600");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    supaHits.push(`${req.method} ${req.url}`);
    const url = new URL(req.url, "http://x");
    const json = (code, data) => {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify(data));
    };
    if (url.pathname === "/auth/v1/user") return json(200, USER);
    if (url.pathname.startsWith("/auth/v1/")) return json(200, { user: USER, session: null });
    if (url.pathname.startsWith("/rest/v1/")) {
      const table = url.pathname.slice("/rest/v1/".length);
      const rows = TABLE_ROWS[table] ?? [];
      // COUNTS COME BACK IN A HEADER, not in the body — and a stand-in
      // that skips it does not merely answer less, it answers WRONG.
      // supabase-js reports `count: null` when Content-Range is absent,
      // and dashboard/mission/page.tsx reads exactly that as a degraded
      // session: it then renders "please reload" instead of the mission
      // list, so an assertion about anything on that page was being made
      // against an error screen. The page was right; the fake was not.
      if ((req.headers.prefer ?? "").includes("count=")) {
        res.writeHead(200, {
          "Content-Type": "application/json",
          "Content-Range": rows.length > 0 ? `0-${rows.length - 1}/${rows.length}` : `*/0`,
        });
        return res.end(JSON.stringify(req.method === "HEAD" ? null : rows));
      }
      // PostgREST returns a bare object (not an array) for .single()
      const single = (req.headers.accept ?? "").includes("vnd.pgrst.object");
      if (single) return rows[0] ? json(200, rows[0]) : json(406, { message: "no rows" });
      return json(200, rows);
    }
    json(200, {});
  });
});
// A FIXED port, because NEXT_PUBLIC_* values are inlined into the server
// and middleware bundles by `next build` — they are not read at start
// time. The build below has to bake in the same URL this server listens
// on, which is also why this file builds rather than reusing an existing
// .next: a build made against the real project would send middleware's
// getUser() to the real Supabase.
const SUPA_PORT = 54329;
await new Promise((r) => supa.listen(SUPA_PORT, "127.0.0.1", r));
const SUPA_URL = `http://127.0.0.1:${SUPA_PORT}`;

// A session cookie in the exact shape @supabase/ssr writes and reads.
// supabase-js derives the cookie name from the URL's first hostname
// label (`sb-${hostname.split(".")[0]}-auth-token`), so for 127.0.0.1
// that is literally "127".
const PROJECT_REF = "127";
// Well-formed JWTs. supabase-js parses the access token locally to read
// its expiry before it will call the server with it, so an opaque string
// makes it drop the session and report "not logged in" without any
// network call at all. The signature is never checked here — getUser()
// always verifies against the auth server, which is the stand-in above.
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const nowSec = Math.floor(Date.now() / 1000);
const jwt = (claims) =>
  `${b64u({ alg: "HS256", typ: "JWT" })}.${b64u(claims)}.test-signature`;
const ANON_KEY = jwt({ iss: "supabase", ref: PROJECT_REF, role: "anon", iat: 1, exp: 2000000000 });
const SERVICE_KEY = jwt({ iss: "supabase", ref: PROJECT_REF, role: "service_role", iat: 1, exp: 2000000000 });
const session = {
  access_token: jwt({
    sub: USER.id,
    aud: "authenticated",
    role: "authenticated",
    email: USER.email,
    iat: nowSec,
    exp: nowSec + 3600,
  }),
  token_type: "bearer",
  expires_in: 3600,
  expires_at: nowSec + 3600,
  refresh_token: "test-refresh-token",
  user: USER,
};
const AUTH_COOKIE = {
  name: `sb-${PROJECT_REF}-auth-token`,
  value: "base64-" + Buffer.from(JSON.stringify(session)).toString("base64url"),
};

// --- the production server --------------------------------------------
// Claim a free port by binding one and releasing it, rather than
// hardcoding: a leftover `next start` from an earlier run silently holds
// the port and serves its OWN, older build, which looks exactly like the
// app being broken.
const PORT = await new Promise((resolve) => {
  const probe = http.createServer();
  probe.listen(0, "127.0.0.1", () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});
const env = {
  ...process.env,
  NODE_ENV: "production",
  PORT: String(PORT),
  NEXT_PUBLIC_SUPABASE_URL: SUPA_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
  NEXT_PUBLIC_SITE_URL: `http://127.0.0.1:${PORT}`,
};

// A real `next build`, into its own output directory.
//
// This has to build rather than reuse the existing .next, because Next
// INLINES every NEXT_PUBLIC_* value into the server and middleware
// bundles at build time — they are not read when the server starts. A
// build made against .env.local would send middleware's getUser() to the
// real Supabase project no matter what is set here, which is exactly why
// the first run of this test redirected to /login without the stand-in
// server ever being contacted.
// Values already present in process.env win over .env.local (@next/env
// never overrides an inherited variable), so the stand-in URL and keys
// above are what get inlined.
console.log("running `next build` (production build, not a dev server) ...");
const build = spawn("npx", ["next", "build"], { env, stdio: ["ignore", "pipe", "pipe"] });
let buildLog = "";
build.stdout.on("data", (d) => (buildLog += d));
build.stderr.on("data", (d) => (buildLog += d));
const buildCode = await new Promise((r) => build.on("close", r));
if (buildCode !== 0) {
  console.log("  FAIL  next build failed\n" + buildLog.slice(-3000));
  supa.close();
  process.exit(1);
}
console.log("build ok — starting `next start`");

const server = spawn("npx", ["next", "start", "-p", String(PORT)], {
  env,
  stdio: ["ignore", "pipe", "pipe"],
  detached: true,
});
let serverLog = "";
server.stdout.on("data", (d) => (serverLog += d));
server.stderr.on("data", (d) => (serverLog += d));

async function waitForServer() {
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/login`, { signal: AbortSignal.timeout(2000) });
      if (r.ok) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

function cleanup() {
  try {
    // KILL THE GROUP, NOT THE HANDLE. `npx next start` is npx -> sh ->
    // next-server. SIGKILL to the npx handle leaves the grandchild alive,
    // reparented to init, still holding its port and serving its build.
    // Measured across one full survey of the suite: thirteen orphaned
    // next-server processes, the oldest 41 minutes old. `detached: true`
    // on the spawn puts the whole tree in its own group so this reaches
    // all of it. Enforced by scripts/tests/prodtest-hygiene.test.mjs.
    try {
      process.kill(-server.pid, "SIGKILL");
    } catch {
      server.kill("SIGKILL");
    }
  } catch {
    /* already gone */
  }
  supa.close();
}

const up = await waitForServer();
if (!up || /EADDRINUSE|Failed to start server/.test(serverLog)) {
  console.log("  FAIL  production server did not start\n" + serverLog.slice(-2000));
  cleanup();
  process.exit(1);
}
console.log(`production server up on :${PORT} (next start, NODE_ENV=production)`);

// /help is public on purpose: half the questions it answers ("what does it
// cost", "is my data safe", "what is this") are asked before anyone signs
// up, and an answer you need an account to read is not an answer.
// THREE COPIES OF THIS LIST, AND ALL THREE WERE MISSING /cookies —
// a page that has existed since 2026-08-08 and is linked from the
// landing footer, checked by none of the three prodtests that check
// "every public route". /acceptable-use, /ai-transparency and /contact
// were missing for the better reason that they did not exist; they do
// now, and lib/footer-links.ts is the list they come from.
// scripts/tests/legal-pages.test.mjs asserts that every entry there has
// a route on disk; this asserts that the route actually answers.
const PUBLIC_ROUTES = [
  "/", "/pricing", "/help", "/terms", "/privacy", "/cookies",
  "/acceptable-use", "/ai-transparency", "/contact",
  "/login", "/signup", "/roadmap",
];
// /onboarding is authenticated but lives OUTSIDE /dashboard on purpose —
// it has no sidebar, because the one thing it is for is getting real
// data in and one true sentence back out. Listed here so the smoke test
// covers it like any other signed-in page.
const DASHBOARD_ROUTES = [
  "/dashboard",
  "/dashboard/overview",
  "/dashboard/chat",
  "/dashboard/create",
  "/dashboard/website-builder",
  "/dashboard/mission",
  "/dashboard/documents",
  "/dashboard/favorites",
  "/dashboard/timeline",
  "/dashboard/memory",
  "/dashboard/marketplace",
  "/dashboard/settings",
  "/dashboard/team",
  "/dashboard/affiliate",
  "/dashboard/reflection",
  "/dashboard/agents",
  "/dashboard/published",
  "/dashboard/integrations",
  "/dashboard/files",
  "/dashboard/deep-research",
  "/onboarding",
  "/dashboard/apps",
  "/dashboard/images",
  "/dashboard/videos",
  "/dashboard/coding",
  "/dashboard/campaigns",
  "/dashboard/data-analysis",
  "/dashboard/presentations",
  "/dashboard/posts",
  "/dashboard/websites",
  "/dashboard/product-workflow",
  "/dashboard/trading-workflow",
];

// The routes a new user actually lands on first, plus the two the
// reported "the start is crooked on mobile" complaint points at.
const TOUCH_ROUTES = [
  "/dashboard",
  "/dashboard/overview",
  "/onboarding",
  "/dashboard/create",
  "/dashboard/chat",
  "/dashboard/agents",
  "/dashboard/settings",
];

const { chromium } = await import("playwright");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/opt/pw-browsers/chromium" });

// An unresolved next-intl key renders as its own dotted path. Matching
// VISIBLE TEXT rather than raw HTML avoids flagging class names and
// data attributes, which contain dots legitimately.
const KEY_RE = /^[a-z][a-zA-Z0-9]*(\.[a-zA-Z][a-zA-Z0-9]*){2,}$/;

async function inspect(context, route) {
  const page = await context.newPage();
  const errors = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  let status = 0;
  try {
    const res = await page.goto(`http://127.0.0.1:${PORT}${route}`, {
      waitUntil: "networkidle",
      timeout: 25000,
    });
    status = res?.status() ?? 0;
  } catch (err) {
    await page.close();
    return { status: 0, errors: [`navigation failed: ${err.message}`], keys: [], overflow: null, overflowTablet: null, landedOn: route };
  }
  const landedOn = new URL(page.url()).pathname;

  const keys = await page.evaluate((pattern) => {
    const re = new RegExp(pattern);
    const out = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const text = node.textContent?.trim() ?? "";
      if (text && re.test(text)) out.push(text);
    }
    return [...new Set(out)].slice(0, 5);
  }, KEY_RE.source);

  // MEASURED AT TWO WIDTHS, and the second one is why.
  //
  // This check used to run at 375px only, and 375px was fine — so every
  // route passed while the dashboard header overflowed the viewport by up
  // to 190px between 640px and 1023px. That is a tablet, or a desktop
  // window at half screen. The visible symptom was reported three times as
  // "the Publish bar is squeezed to the left"; the publish dialog was
  // rebuilt twice on that report and was never the cause. Sampling one
  // width and calling the layout checked is what let it survive.
  //
  // 768px is the width where the sidebar appears while the header still
  // carries its full-width controls — the worst case, not an arbitrary
  // second sample.
  // FOUR WIDTHS NOW, and each one earns its place: 375 is a phone, 768 is
  // the tablet width the publish bug lived at, 1024 is a small laptop or a
  // half-screen window, 1280 is the desktop everything was designed on.
  //
  // AND IT NAMES THE ELEMENT. "scrollWidth 565 > 375" tells you a page is
  // broken and nothing about where to look; the publish bug was reported
  // three times and the dialog was rebuilt twice because nobody could see
  // which node was doing it.
  const measure = async (width, height) => {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(250);
    // A NAVIGATION UNDER THE MEASUREMENT IS NOT A REASON TO END THE RUN.
    // page.evaluate throws "Execution context was destroyed" when the page
    // navigates while it is evaluating — a redirect, a client-side push,
    // a late router.replace. Uncaught, that killed the process here and
    // at the touch-target loop, and every section after the crash never
    // ran. Retried once against the settled page, then reported.
    try {
      return await measureOnce();
    } catch (err) {
      if (!/Execution context was destroyed|Target closed/.test(String(err?.message ?? err))) throw err;
      await page.waitForLoadState("domcontentloaded").catch(() => {});
      await page.waitForTimeout(400);
      return measureOnce();
    }
    function measureOnce() {
    return page.evaluate(() => {
      const clientWidth = document.documentElement.clientWidth;
      const scrollWidth = document.documentElement.scrollWidth;

      // WHAT ACTUALLY PUSHES THE PAGE WIDE. An element sticking out
      // inside an overflow-x:auto container is a scrollable region doing
      // its job, not a defect — so any node with a scrolling or clipping
      // ancestor is skipped, and only the DEEPEST remaining offenders are
      // named. Reporting <body> would be true and useless.
      const describe = (el) => {
        const id = el.id ? `#${el.id}` : "";
        const cls = (typeof el.className === "string" ? el.className : "")
          .split(/\s+/).filter(Boolean).slice(0, 3).map((c) => `.${c}`).join("");
        const testid = el.getAttribute("data-testid");
        const text = (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
        return `${el.tagName.toLowerCase()}${id}${testid ? `[data-testid=${testid}]` : ""}${cls}${text ? ` "${text}"` : ""}`;
      };
      const contained = (el) => {
        for (let node = el.parentElement; node; node = node.parentElement) {
          const style = getComputedStyle(node);
          if (/(auto|scroll|hidden|clip)/.test(style.overflowX)) return true;
        }
        return false;
      };
      const offenders = [];
      for (const el of Array.from(document.querySelectorAll("body *"))) {
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        if (rect.right <= clientWidth + 1) continue;
        const style = getComputedStyle(el);
        if (style.position === "fixed" && style.visibility === "hidden") continue;
        if (contained(el)) continue;
        offenders.push({ node: describe(el), right: Math.round(rect.right), depth: (() => {
          let d = 0;
          for (let n = el.parentElement; n; n = n.parentElement) d++;
          return d;
        })() });
      }
      // Deepest first: the innermost node is the one to fix.
      offenders.sort((a, b) => b.depth - a.depth || b.right - a.right);

      // Touch targets, measured rather than assumed. Anything the user
      // is meant to press that is under 44px in either direction.
      const small = [];
      for (const el of Array.from(document.querySelectorAll("button, a[href], [role=button], select"))) {
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        if (getComputedStyle(el).visibility === "hidden") continue;
        if (rect.height >= 44 && rect.width >= 44) continue;
        small.push(`${describe(el)} ${Math.round(rect.width)}x${Math.round(rect.height)}`);
      }
      return { scrollWidth, clientWidth, offenders: offenders.slice(0, 4), small };
    });
    }
  };
  const byWidth = {};
  for (const [width, height] of [[375, 800], [768, 1024], [1024, 800], [1280, 900]]) {
    byWidth[width] = await measure(width, height);
  }
  const overflow = byWidth[375];
  const overflowTablet = byWidth[768];

  // Noise that is not a defect in this environment: the stand-in Supabase
  // returns empty rows, and favicon/asset 404s are not route failures.
  // "Failed to fetch RSC payload ... Falling back to browser navigation"
  // is this harness's own noise, not a page defect: Next prefetches every
  // sidebar link, and closing the page between routes aborts whatever is
  // still in flight. Next then falls back to a normal navigation, which
  // is the graceful path — a user never sees it. Filtered by that exact
  // signature rather than by "fetch", so a genuine failed request on the
  // page still fails the route.
  // REACT #310 IS NOT EXCLUDED ANY MORE. It was, by signature, from issue
  // #61 until 2026-10-04, when its cause was found: a dashboard page that
  // redirected from its server component, after the page had started
  // streaming, so the redirect reached the router as a navigation racing
  // its prefetches. Those redirects are decided in proxy.ts now
  // (lib/nav/early-redirects.ts; scripts/tests/early-redirects.test.mjs),
  // and 300 loads of hook-order.repro.mjs gave 0. A #310 here is a real
  // failure again.
  const real = errors.filter(
    (e) =>
      !/favicon|Failed to load resource|net::ERR_/i.test(e) &&
      !/Failed to fetch RSC payload[\s\S]*Falling back to browser navigation/i.test(e)
  );
  await page.close();
  return { status, errors: real, keys, overflow, overflowTablet, byWidth, landedOn };
}


console.log("\n== 1. public routes (logged out) ==");
const anon = await browser.newContext({ viewport: { width: 1280, height: 900 } });
for (const route of PUBLIC_ROUTES) {
  const r = await inspect(anon, route);
  check(`${route}: 200`, r.status, 200);
  check(`${route}: no console errors`, r.errors, []);
  check(`${route}: no unresolved i18n keys`, r.keys, []);
  // ALL FOUR WIDTHS, and the failure NAMES the node.
  //
  // Two widths was already one more than this file started with, and the
  // reason is on the record: measuring 375 alone let the dashboard header
  // overflow by up to 190px between 640 and 1023, reported three times as
  // "the Publish bar is squeezed to the left" while the publish dialog —
  // which was never the cause — got rebuilt twice. Sampling is how that
  // survived; 1024 and 1280 were still unsampled until now.
  //
  // "scrollWidth 565 > 375" says a page is broken and nothing about where
  // to look, so the offending element is printed with its deepest node
  // first.
  for (const width of [375, 768, 1024, 1280]) {
    const m = r.byWidth?.[width];
    checkTrue(
      `${route}: no horizontal overflow @${width}px (${m?.scrollWidth}/${m?.clientWidth})`,
      m && m.scrollWidth <= m.clientWidth + 1,
      (m?.offenders ?? []).map((o) => `${o.node} → right edge ${o.right}px`).join("\n        ")
    );
  }
}
// ---------------------------------------------------------------------
// THE BOUNDARY, DRIVEN RATHER THAN READ.
//
// Section 2 below adds AUTH_COOKIE and asserts every dashboard route
// answers 200 and does not bounce to /login. Nothing anywhere asserted
// the other direction: that WITHOUT the cookie it does bounce. The whole
// auth boundary — one redirect in src/app/dashboard/layout.tsx, one
// matcher in src/proxy.ts — was verified by reading source, by
// page-auth-boundary.test.mjs, which is a text scan however careful it
// is. A regex cannot tell you that Next.js actually ran the layout.
//
// This is the same request a stranger makes: no cookie, real production
// build, real middleware, real server components. A 200 here with the
// dashboard rendered is the failure that matters, and it is the one no
// static check can see.
console.log("\n== 1b. dashboard routes WITHOUT a session ==");
for (const route of DASHBOARD_ROUTES) {
  const r = await inspect(anon, route);
  checkTrue(
    `${route}: a stranger lands on /login`,
    r.landedOn === "/login",
    `landed on ${r.landedOn} with status ${r.status} — this route served a dashboard page to a request carrying no session`
  );
}
await anon.close();

console.log("\n== 2. dashboard routes (logged in) ==");
const authed = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await authed.addCookies([
  { ...AUTH_COOKIE, domain: "127.0.0.1", path: "/", httpOnly: false, secure: false, sameSite: "Lax" },
]);
for (const route of DASHBOARD_ROUTES) {
  const r = await inspect(authed, route);
  check(`${route}: 200`, r.status, 200);
  // A silent redirect to /login is the failure mode that makes every
  // other assertion on this route pass while proving nothing.
  checkTrue(`${route}: did not bounce to /login`, r.landedOn !== "/login", `landed on ${r.landedOn}`);
  check(`${route}: no console errors`, r.errors, []);
  check(`${route}: no unresolved i18n keys`, r.keys, []);
  // ALL FOUR WIDTHS, and the failure NAMES the node.
  //
  // Two widths was already one more than this file started with, and the
  // reason is on the record: measuring 375 alone let the dashboard header
  // overflow by up to 190px between 640 and 1023, reported three times as
  // "the Publish bar is squeezed to the left" while the publish dialog —
  // which was never the cause — got rebuilt twice. Sampling is how that
  // survived; 1024 and 1280 were still unsampled until now.
  //
  // "scrollWidth 565 > 375" says a page is broken and nothing about where
  // to look, so the offending element is printed with its deepest node
  // first.
  for (const width of [375, 768, 1024, 1280]) {
    const m = r.byWidth?.[width];
    checkTrue(
      `${route}: no horizontal overflow @${width}px (${m?.scrollWidth}/${m?.clientWidth})`,
      m && m.scrollWidth <= m.clientWidth + 1,
      (m?.offenders ?? []).map((o) => `${o.node} → right edge ${o.right}px`).join("\n        ")
    );
  }
}
// A route returning 200 says the page rendered. It does not say the
// controls on it are FINDABLE, which is the thing that was actually
// reported: "the image upload exists but nobody sees it", "there is no
// AI indication anywhere". Both of those would pass every assertion
// above. So the two screens carrying new, must-be-noticed controls are
// checked for what a user would look at, in the production build, at
// phone width.
console.log("\n== 3. new controls are actually visible (production build, 375px) ==");
{
  // ON A PLAN THAT CAN OPEN THE PAGE, and this section spent sixteen days
  // not being on one.
  //
  // It was written 2026-08-31, when Build a site was free on every plan.
  // On 2026-09-12 the feature catalog gave it a Starter minimum
  // (b9e05d5a, "a ✕ on the pricing page that refused nothing"), and from
  // that commit this section has been photographing an Upgrade Required
  // panel and reporting that the design controls are missing. They are
  // not missing: they are behind a wall the account was never given the
  // plan to pass, and every one of its seven assertions was true of the
  // wall and false of the feature.
  //
  // THE FREE ACCOUNT IS CHECKED FIRST, on purpose. A section that only
  // sets a paid plan would go back to reporting on a wall the day the
  // minimum changes again, and say nothing. So: free sees the wall, paid
  // sees the controls, and the two cannot both be satisfied by one state.
  const page = await authed.newPage();
  await page.setViewportSize({ width: 375, height: 812 });

  setPlan(null);
  await page.goto(`http://127.0.0.1:${PORT}/dashboard/website-builder`, {
    waitUntil: "networkidle",
    timeout: 45000,
  });
  checkTrue(
    "a free account is stopped by the plan wall, not by a missing control",
    (await page.locator('a[href^="/pricing#plan-"]').count()) > 0
  );

  setPlan("starter");
  await page.goto(`http://127.0.0.1:${PORT}/dashboard/website-builder`, {
    waitUntil: "networkidle",
    timeout: 45000,
  });
  checkTrue(
    "...and a paid one is not",
    (await page.locator('a[href^="/pricing#plan-"]').count()) === 0
  );

  // The shell's photo control is the field's «+», labelled with what the
  // photos are for (dashboard.toolShell.site.photosAttach), where the old
  // form had a paragraph (imageIntro) above its upload button.
  checkTrue(
    "the upload control explains what it is for",
    (await page.locator(`[aria-label=${quoteForSelector(await uiTextStrict(page, "dashboard.toolShell.site.photosAttach"))}]`).count()) > 0
  );

  // THE DESIGN CONTROLS ARE HIDDEN FROM THE COMPOSER ON PURPOSE: the owner
  // asked for Design and Pages to leave it (0bb43e1d, 2026-11-17), and this
  // section went on clicking a button that is no longer shown — red on
  // every push since, which hid every other red behind it. It is skipped,
  // said out loud, until the option is visible again; then it runs as it was.
  const designShown = await page.locator('[data-testid="site-design"]').isVisible();
  if (!designShown) {
    console.log("  SKIPPED  design controls: hidden from the composer on purpose (owner, 0bb43e1d, 2026-11-17)");
  } else {
    // The design controls sit behind the shell's «Design» option since the
    // shell became the only Site page (2026-10-23); the old form showed them
    // open. The same controls, one press away.
    await page.locator('[data-testid="site-design"]').click();
    const visible = async (selector) => {
      const el = page.locator(selector).first();
      return (await el.count()) > 0 && (await el.isVisible());
    };
    /** The same, for a needle resolved out of the page's own locale. */
    const visibleText = async (key) => {
      const el = page.getByText(await uiRe(page, key)).first();
      return (await el.count()) > 0 && (await el.isVisible());
    };
    const hasText = async (tag, key, suffix = "") =>
      `${tag}:has-text(${quoteForSelector(await uiTextStrict(page, key))})${suffix}`;

    checkTrue("design section heading is on screen", await visible(await hasText("h3", "dashboard.websiteBuilder.design.title")));
    checkTrue("a primary colour picker is on screen", await visible('input[type="color"]'));
    const colourInputs = await page.locator('input[type="color"]').count();
    check("both primary and secondary colour pickers exist", colourInputs, 2);
    checkTrue("background options are on screen", await visible(await hasText("button", "dashboard.websiteBuilder.design.backgrounds.gradient")));
    checkTrue('"You choose" is the default background', await visible(
        await hasText('button[aria-pressed="true"]', "dashboard.websiteBuilder.design.backgrounds.auto")
      ));
    // aria-disabled, NOT disabled, and the difference is the feature.
    //
    // A `disabled` button cannot be tapped, so it cannot say WHY it is
    // unavailable — and "My own photo" with nothing uploaded has exactly
    // one useful thing to do: explain that a photo has to be uploaded
    // first (design-controls.tsx sets chipNote on the press). This check
    // named the attribute that would have made that impossible, so it went
    // red against the better behaviour.
    //
    // CHECKED AS BEHAVIOUR TOO. An attribute alone is a promise; pressing
    // it and finding it still unselected is the promise kept.
    {
      const own = page.locator(
        await hasText("button", "dashboard.websiteBuilder.design.backgrounds.own-photo", '[aria-disabled="true"]')
      );
      checkTrue('"My own photo" is offered but not usable with nothing uploaded', (await own.count()) > 0);
      if ((await own.count()) > 0) {
        // force: true, because Playwright treats aria-disabled as "not
        // enabled" and will not click it at all — it retried for thirty
        // seconds and timed out. A browser has no such rule: aria-disabled
        // is advisory, the click is dispatched, and React's handler runs,
        // which is the whole point of choosing it over `disabled`. Forcing
        // reproduces what a thumb does; waiting reproduces Playwright.
        await own.first().click({ force: true });
        check(
          "...and pressing it does not select it",
          await own.first().getAttribute("aria-pressed"),
          "false"
        );
        checkTrue(
          "...it says why instead",
          await visibleText("dashboard.websiteBuilder.design.ownPhotoNeedsUpload")
        );
      }
    }

    // The controls must actually DO something — one that renders and is
    // inert is exactly the failure this section exists to catch.
    //
    // `fill()`, not a hand-dispatched Event. Setting .value from script and
    // dispatching an event does not reach a React onChange: React's value
    // tracker sees no change and swallows it. That is a property of the
    // test technique, not of the app, and using it would have produced a
    // failure that says nothing about whether a real click works.
    await page.locator('input[type="color"]').first().fill("#1d4ed8");
    check(
      "picking a colour fills the paired hex field",
      await page.locator(`input[aria-label="${await uiTextStrict(page, "dashboard.websiteBuilder.design.primary")} (hex)"]`).inputValue(),
      "#1d4ed8"
    );

    // ...and the other direction: typing a hex drives the swatch.
    await page.locator(`input[aria-label="${await uiTextStrict(page, "dashboard.websiteBuilder.design.secondary")} (hex)"]`).fill("#f59e0b");
    check(
      "typing a hex drives the colour swatch",
      await page.locator('input[type="color"]').nth(1).inputValue(),
      "#f59e0b"
    );

    // A background chip really selects.
    await page
      .locator(await hasText("button", "dashboard.websiteBuilder.design.backgrounds.gradient"))
      .first()
      .click();
    checkTrue(
      "choosing a background marks it selected",
      (await page
        .locator(
          await hasText('button[aria-pressed="true"]', "dashboard.websiteBuilder.design.backgrounds.gradient")
        )
        .count()) > 0
    );
  }

  // THE PLAN GOES BACK, or every section after this one silently runs as
  // a paying customer and stops measuring what it says it measures.
  setPlan(null);
  await page.close();
}

{
  const page = await authed.newPage();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`http://127.0.0.1:${PORT}/dashboard/deep-research`, {
    waitUntil: "networkidle",
    timeout: 45000,
  });
  // EU AI Act art. 50 — the notice has to be READABLE, not present.
  // Deep Research renders it above a finished report; with no report on
  // this stand-in account, what is assertable here is that the page
  // carries the translated string rather than a raw key.
  const body = await page.locator("body").innerText();
  checkTrue("no raw i18n key leaks into Deep Research", !/common\.aiGenerated/.test(body));
  await page.close();
}

// -------------------------------------------------------------------
console.log("\n== 4. every AI box says what it accepts, and what it will not do ==");
// -------------------------------------------------------------------
// The reported failure was not a broken control: a tester came away
// believing this product was "several LLMs in one, cheaper", and others
// asked where to paste their API key. That is what an empty box which
// accepts anything teaches. So each AI surface is opened in the
// production build and checked for the two things that answer it — three
// pressable examples, and one line saying what it will not do.
//
// At 375px, because a chip row that wraps into a wall of text on a phone
// is not the same feature as one that reads as three options.
{
  // Growth, so every surface below is actually reachable. Restored at the
  // end of the block so nothing after it inherits a paid account.
  setPlan("growth");
  const SURFACES = [
    { name: "createStudio", url: "/dashboard/create", input: "#studio-input" },
    { name: "mission", url: "/dashboard/mission", input: "#mission-goal", open: "New Mission" },
    // Deep Research is the shell for everybody since 2026-10-23: three
    // examples on its empty landing that SEND at once (not chips that fill a
    // box), and a line under the field with what has been used this month.
    { name: "research", url: "/dashboard/deep-research", input: "textarea", shell: true },
    // NO CHIPS ON PURPOSE since MASTER 14.2 (2026-10-07): the empty Chat
    // is the earth, the greeting and the field (src/lib/ai/example-prompts.ts,
    // NO_CHIPS_ON_SCREEN). Visited all the same, to see that none came back.
    { name: "chat", url: "/dashboard/chat", input: "textarea", noChips: true },
  ];
  for (const surface of SURFACES) {
    const page = await authed.newPage();
    await page.setViewportSize({ width: 375, height: 812 });
    try {
      await page.goto(`http://127.0.0.1:${PORT}${surface.url}`, { waitUntil: "networkidle", timeout: 45000 });
      if (surface.open) {
        const opener = page.getByRole("button", { name: surface.open });
        if ((await opener.count()) > 0) {
          await opener.first().click();
          await page.waitForTimeout(400);
        }
      }
      if (surface.shell) {
        const shellChips = page.locator('[data-testid="tool-shell-example"]');
        const shellCount = await shellChips.count();
        checkTrue(`${surface.name}: 3-4 examples are on the page (${shellCount})`, shellCount >= 3 && shellCount <= 4);
        const composerText = (await page.locator('[data-testid="tool-shell"] form').first().innerText().catch(() => "")).trim();
        checkTrue(`${surface.name}: the limits line is readable ("${composerText.replace(/\s+/g, " ").slice(-46)}")`, /\d/.test(composerText));
        if (shellCount > 0) {
          const wanted = (await shellChips.first().innerText()).trim();
          await shellChips.first().click();
          await page.waitForTimeout(400);
          const thread = await page.locator('[data-testid="tool-shell-thread"]').innerText().catch(() => "");
          checkTrue(`${surface.name}: clicking an example sends it into the conversation ("${wanted.slice(0, 36)}")`, thread.includes(wanted));
        }
        const shellOverflow = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
        checkTrue(`${surface.name}: no horizontal overflow at 375px (${shellOverflow.scrollWidth}/${shellOverflow.clientWidth})`, shellOverflow.scrollWidth <= shellOverflow.clientWidth + 1);
        continue;
      }
      const chips = page.locator(`[data-testid="examples-${surface.name}"] [data-testid="ai-example"]`);
      const count = await chips.count();
      if (surface.noChips) {
        checkTrue(`${surface.name}: no examples on the page, on purpose (${count})`,
          count === 0 && (await page.locator('[data-testid="ai-example"]').count()) === 0);
        continue;
      }
      if (count === 0) {
        // WHAT THE PAGE ACTUALLY SHOWED. "0 examples" has three very
        // different causes — the surface is behind a toggle, the account
        // cannot reach the feature at all, or the chips genuinely are not
        // rendered — and only the page can say which.
        console.log(`        page said: ${(await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 300)}`);
      }
      checkTrue(`${surface.name}: 3-4 examples are on the page (${count})`, count >= 3 && count <= 4);

      const limits = page.locator(`[data-testid="examples-${surface.name}"] [data-testid="ai-limits"]`);
      const limitsText = ((await limits.count()) > 0 ? await limits.first().innerText() : "").trim();
      checkTrue(`${surface.name}: the limits line is readable ("${limitsText.slice(0, 46)}")`, limitsText.includes("·"));

      // The whole point: pressing one fills the box the user then sends.
      if (count > 0) {
        const wanted = (await chips.first().innerText()).trim();
        const box = page.locator(surface.input).first();
        // The page is drawn by the server before its script runs, and a press in
        // that moment is lost: on a slow runner it was (2026-12-31, the same
        // commit green in the run beside it). So it is pressed again, as a
        // person would; a chip that never fills the box is still red.
        let filled = "";
        for (let press = 0; press < 3 && filled !== wanted; press++) {
          await box.fill("");
          await chips.first().click();
          await page.waitForFunction(([sel, want]) => (document.querySelector(sel)?.value ?? "").trim() === want, [surface.input, wanted], { timeout: 2000 }).catch(() => {});
          filled = (await box.inputValue()).trim();
        }
        checkTrue(`${surface.name}: clicking an example fills the input ("${filled.slice(0, 36)}")`, filled === wanted);
      }

      // A chip row must not push the page sideways on a phone.
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      checkTrue(
        `${surface.name}: no horizontal overflow at 375px (${overflow.scrollWidth}/${overflow.clientWidth})`,
        overflow.scrollWidth <= overflow.clientWidth + 1
      );
    } finally {
      await page.close();
    }
  }
  setPlan(null);
}

// -------------------------------------------------------------------
console.log("\n== 5. the sidebar reads as Greek to a Greek user ==");
// -------------------------------------------------------------------
// SHOT IN GREEK ON PURPOSE. The fault this locks down is invisible in an
// English render: sidebar-label-keys.ts mapped four group headings and
// five item labels that sidebar-nav.ts does not use, so Workspace,
// Build, Business, Strategy, Files, Deep Research, Published Sites,
// Websites and Integrations printed raw English in all ten locales —
// with correct translations sitting unreachable beside them.
//
// It also checks the other half of the same problem: a page filed under
// "Build" that builds nothing now says so where the user can read it.
{
  const greek = await browser.newContext({
    viewport: { width: 1280, height: 1000 },
    locale: "el-GR",
  });
  await greek.addCookies([
    { ...AUTH_COOKIE, domain: "127.0.0.1", path: "/", httpOnly: false, secure: false, sameSite: "Lax" },
    { name: "NEXT_LOCALE", value: "el", domain: "127.0.0.1", path: "/", httpOnly: false, secure: false, sameSite: "Lax" },
  ]);
  const page = await greek.newPage();
  await page.goto(`http://127.0.0.1:${PORT}/dashboard/coding`, { waitUntil: "networkidle", timeout: 45000 });

  // Open every collapsed group so the whole nav is measurable at once.
  //
  // VISIBLE ONES ONLY, and that qualifier is not defensive coding — it
  // is the fix for a real timeout. The sidebar gained a phone-only strip
  // carrying the language selector and the theme toggle (`sm:hidden`,
  // because on a phone there was otherwise no way to change the
  // language at all). Its language button also carries
  // aria-expanded="false", so at this 1280px viewport this loop found a
  // fourth control, tried to click something with display:none, and
  // spent thirty seconds in "element is not visible" before throwing —
  // taking the whole prodtest down after 359 green checks.
  //
  // The intent here is "open the collapsed GROUPS so the whole nav can
  // be read", and a control the reader cannot see is not part of the nav
  // being read. Filtering on aria-label would have been narrower and
  // more brittle: the next hidden disclosure added to the sidebar would
  // break this again.
  for (const button of await page.locator("aside button[aria-expanded]").all()) {
    if (!(await button.isVisible())) continue;
    if ((await button.getAttribute("aria-expanded")) === "false") {
      await button.click();
      await page.waitForTimeout(80);
    }
  }
  await page.waitForTimeout(300);

  const aside = page.locator("aside").first();
  // innerText returns the CSS-TRANSFORMED text, and the group headings
  // carry `uppercase`. Greek uppercasing also drops the tonos by
  // typographic rule, so "Χώρος εργασίας" comes back as
  // "ΧΩΡΟΣ ΕΡΓΑΣΙΑΣ" — comparing the raw strings fails on a page that is
  // perfectly correct. Both sides are folded the same way instead.
  const fold = (text) =>
    text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  const navText = await aside.innerText();
  const foldedNav = fold(navText);
  await aside.screenshot({ path: "/tmp/ionexa-sidebar-el.png" });

  // THE GROUP HEADINGS LIVE ON /dashboard/tools NOW. On 2026-10-02 the
  // owner approved the short rail (a256ac96): New, All tools, Recent,
  // Settings. The grouped list, with its headings, moved unchanged to
  // app/dashboard/tools/page.tsx through the same sidebarGroups(). This
  // section went on counting headings in the rail and failed in CI on
  // every push after that ("at least four headings actually rendered in
  // Greek (2)") — the property had moved, not broken. So the headings are
  // read where they are drawn, and the rail is still held to "never
  // English".
  const toolsPage = await greek.newPage();
  await toolsPage.goto(`http://127.0.0.1:${PORT}/dashboard/tools`, { waitUntil: "networkidle", timeout: 45000 });
  const listText = await toolsPage.locator("main").first().innerText();
  const foldedList = fold(listText);
  await toolsPage.close();
  checkTrue("the tools list rendered something to read", listText.trim().length > 200, listText.slice(0, 200));

  // DERIVED FROM THE CONFIG, NOT TYPED OUT — and it took a stale run to
  // make that point.
  //
  // This block used to name eight group headings and nine item labels as
  // literals: Workspace, Build, Tracking, Business, Strategy, Files,
  // Deep Research, Integrations, Published Sites, plus four renames.
  // V4.6 #3 consolidated the sidebar down to four groups, and the eight
  // assertions went on failing against a sidebar that was perfectly
  // correct — for as long as nobody ran the file. Nothing runs the
  // prodtests automatically, so "for as long as nobody ran it" was the
  // whole time.
  //
  // The property is unchanged and is the one worth having: a Greek user
  // must see Greek, every label must resolve, and no English filing
  // category may leak through. It is now read out of
  // lib/sidebar-label-keys.ts and messages/el.json, so a rename moves
  // both sides at once and this can only fail when the RENDER is wrong.
  const { readFileSync: readSrc } = await import("node:fs");
  const elMessages = JSON.parse(readSrc("messages/el.json", "utf8"));
  const keySrc = readSrc("src/lib/sidebar-label-keys.ts", "utf8");
  const mapOf = (name) => {
    const body = keySrc.slice(keySrc.indexOf(`export const ${name}`));
    const inner = body.slice(body.indexOf("{") + 1, body.indexOf("};"));
    return [...inner.matchAll(/^\s*"?([A-Za-z][A-Za-z0-9 &'-]*)"?\s*:\s*"([\w.]+)"/gm)]
      .map((m) => [m[1], m[2]]);
  };
  const headings = mapOf("GROUP_HEADING_KEYS");
  const items = mapOf("ITEM_LABEL_KEYS");
  // THE FLOORS FIRST. An empty map agrees with any sidebar at all.
  checkTrue(`the heading map was parsed (${headings.length})`, headings.length >= 4, keySrc.slice(0, 200));
  checkTrue(`the item map was parsed (${items.length})`, items.length >= 5, "");

  // TWO NAMESPACES, and getting them the wrong way round is how the first
  // version of this block reported four correct headings as missing:
  // GROUP_HEADING_KEYS resolves under sidebar.groups, ITEM_LABEL_KEYS
  // under sidebar.items.
  const greekIn = (ns) => (key) =>
    key.split(".").reduce((o, k) => (o == null ? undefined : o[k]), elMessages.sidebar?.[ns] ?? {});
  const greekHeading = greekIn("groups");
  const greekItem = greekIn("items");

  // A HEADING MAY LEGITIMATELY BE ABSENT, and five of them now are.
  //
  // GROUP_HEADING_KEYS is the DECLARED list. Connect, Business,
  // Engineering, Verify and Personal are entirely notBuilt — every item
  // in them is a position with no page — so lib/sidebar-visibility.ts
  // drops the whole group and its heading with it. That is the rule
  // working, and demanding the heading render was this check asserting
  // the opposite of the product's own rule.
  //
  // SAME SHAPE AS THE ITEM LOOP BELOW, for the same reason it has it:
  // one assertion, never a branch with a `true` in it. What may never
  // happen is the ENGLISH filing category showing instead of the Greek.
  let headingsShown = 0;
  for (const [english, key] of headings) {
    const word = greekHeading(key);
    checkTrue(`heading "${english}" has Greek in messages/el.json (${key})`, typeof word === "string" && word.length > 0, String(word));
    if (typeof word !== "string") continue;
    const shown = foldedList.includes(fold(word));
    if (shown) headingsShown++;
    const englishIn = (text) => new RegExp(`\\b${english}\\b`).test(text);
    checkTrue(
      `heading "${english}" is either "${word}" or absent — never English (rail and /dashboard/tools)`,
      (shown || !englishIn(listText)) && (foldedNav.includes(fold(word)) || !englishIn(navText)),
      listText.slice(0, 400)
    );
  }
  // AND THE FLOOR UNDER IT — but NOT `headingsShown`. That counter is
  // GROUP_HEADING_KEYS (the sidebar RAIL's own six-of-eleven groups:
  // Make/Ask/Run/See/Organise/Settings), which only looked like the
  // right measure for /dashboard/tools because some of its Greek words
  // happen to collide with lib/nav/all-tools.ts's ALL_TOOLS_GROUPS
  // (make→Φτιάξε, ask→Ρώτα, organise→Οργάνωσε, business→Επιχείρηση all
  // match by coincidence). /dashboard/tools has rendered through
  // ALL_TOOLS_GROUPS, not sidebarGroups(), since the six-group regroup
  // of 2026-10-22 — this comment block's own claim above ("moved
  // unchanged to app/dashboard/tools/page.tsx through the same
  // sidebarGroups()") is the stale half of that move. The removal of
  // Finance/Sales/Trading on 2026-10-22 emptied the business group,
  // which is how the coincidence broke: "Επιχείρηση" stopped rendering,
  // headingsShown dropped from 4 to 3, and a check that was never
  // actually measuring ALL_TOOLS_GROUPS went red for the right reason
  // measured the wrong way.
  //
  // So: read the REAL group keys from ALL_TOOLS_GROUPS and their REAL
  // Greek words from dashboard.tools.groups, and count against those.
  // "Absent is allowed" is satisfied by a sidebar that renders no
  // headings at all, which is the vacuity shape gate-vacuity.test.mjs
  // caught in this very block once already; the floor is set below the
  // six declared groups so adding one does not break it, and above zero
  // so an empty page cannot pass. A group with no visible item (today:
  // business, until Finance/Sales/Trading's replacement lands) legitimately
  // renders no heading — same "absent is allowed" rule as above.
  const groupsSrc = readSrc("src/lib/nav/all-tools.ts", "utf8");
  // The final grid's five groups, in the one array that names them
  // (ALL_TOOLS_GROUP_ORDER), not a pattern that matched the old shape.
  const allToolsGroupKeys = [...(groupsSrc.match(/ALL_TOOLS_GROUP_ORDER[^=]*=\s*\[([^\]]*)\]/)?.[1] ?? "").matchAll(/"([a-zA-Z]+)"/g)].map((m) => m[1]);
  // === 5 -> >= 5 on 2026-10-25, and this line is why the comment above it
  // is worth reading: it already said "the floor is set below the six
  // declared groups so adding one does not break it", while the code under
  // it demanded exactly five. "learn" became the sixth group on 2026-10-24
  // (4e38749a) and this assertion was written the same day (4d551cc3), so
  // the browser smoke has been red on every push since — green gates said
  // nothing, because a prodtest is not part of `npm run gates`.
  checkTrue(`ALL_TOOLS_GROUPS keys were parsed (${allToolsGroupKeys.length})`, allToolsGroupKeys.length >= 5, groupsSrc.slice(0, 200));
  let allToolsHeadingsShown = 0;
  for (const key of allToolsGroupKeys) {
    const word = elMessages.dashboard?.tools?.groups?.[key];
    if (typeof word !== "string" || !word) continue;
    if (foldedList.includes(fold(word))) allToolsHeadingsShown++;
  }
  checkTrue(
    `at least four of ALL_TOOLS_GROUPS' own headings actually rendered in Greek on /dashboard/tools (${allToolsHeadingsShown})`,
    allToolsHeadingsShown >= 4,
    listText.slice(0, 400)
  );
  for (const [english, key] of items) {
    const word = greekItem(key);
    if (typeof word !== "string" || !word) {
      checkTrue(`item "${english}" has Greek in messages/el.json (${key})`, false, String(word));
      continue;
    }
    // An item may legitimately be hidden for this account (owner-only,
    // plan-gated). What may never happen is the ENGLISH showing instead.
    // ONE assertion, not a branch with a `true` in it: scripts/tests/
    // gate-vacuity.test.mjs caught that shape here — a check written so
    // that it cannot go red is not a check.
    const shown = foldedNav.includes(fold(word));
    const english_leaked = new RegExp(`\\b${english}\\b`).test(navText);
    checkTrue(
      `item "${english}" is either "${word}" or absent — never English`,
      shown || !english_leaked,
      `shown=${shown} englishInNav=${english_leaked} :: ${navText.slice(-300)}`
    );
  }
  // And nothing unresolved anywhere in it.
  checkTrue("no raw sidebar key leaks into the nav", !/sidebar\.items\./.test(navText), navText.slice(0, 300));

  // THE MAIN LANDMARK, checked before anything is read out of it.
  //
  // This block used to open with `page.locator("main h1").first().innerText()`
  // and that call THREW after a 30-second timeout, killing the process
  // and taking every section below it with it. Not a flake: there is no
  // <main> on this page. The dashboard layout does not provide one —
  // only route-skeleton.tsx, build-module-page.tsx, chat-workspace.tsx
  // and document-editor.tsx render one — so every bespoke dashboard page
  // is missing the landmark a screen reader skips to and a "skip to
  // content" link needs a target for.
  //
  // The check now NAMES that instead of dying of it, and reads the
  // heading from the document rather than from a landmark that may not
  // be there.
  const mainCount = await page.locator("main").count();
  checkTrue(
    `/dashboard/coding has a <main> landmark (found ${mainCount})`,
    mainCount >= 1,
    "no <main> means no skip-to-content target and no landmark to navigate by"
  );

  // THE HEADING AND THE SIDEBAR AGREE. This is the assertion that would
  // have caught renaming one and not the other.
  const heading = (await page.locator("h1").first().innerText()).trim();
  // "Αιτήματα κώδικα" WAS the heading. /dashboard/coding stopped being a
  // CRUD form for describing code somebody else would write and became a
  // workspace that writes it — the label is "Κώδικας με AI" now, in the
  // sidebar, the heading and the tab. Three assertions here still named
  // the old one, and one of them asserted that the page says it "does not
  // write code", which is the opposite of what the module now does. That
  // sentence survives only as the empty state of the old tracking table
  // (messages/el.json: emptyCoding).
  //
  // Read from messages/el.json rather than typed out, so the next rename
  // moves both at once.
  const codingLabel = elMessages.sidebar?.items?.coding;
  checkTrue(`the sidebar names this page in Greek ("${codingLabel}")`, typeof codingLabel === "string" && codingLabel.length > 0, String(codingLabel));
  checkTrue(`the page heading is Greek too ("${heading}")`, fold(heading) === fold(String(codingLabel)), `${heading} vs ${codingLabel}`);
  checkTrue("...and matches what the sidebar calls it", foldedNav.includes(fold(heading)), `${heading} not in nav`);

  // WHAT IT DOES AND DOES NOT DO moved off the standing screen on
  // 2026-10-22 (the owner's critical message) and into the "?" beside
  // the name — lib/help-tips.ts's `coding` entry, read through the "?"
  // the same way Chat's own "?" is read. The sentence is still there;
  // it is reached by a press now, not printed above the field.
  await page.screenshot({ path: "/tmp/ionexa-coding-el.png" });
  const main = await page.locator(mainCount >= 1 ? "main" : "body").innerText();
  await page.locator('[data-testid="help-tip-coding"]').click();
  const helpTipText = await page.locator('[role="dialog"]').innerText();
  checkTrue(
    "the AI Coding page states what it does and does not do, behind the \"?\"",
    /Δεν εκτελεί κώδικα/.test(helpTipText) || /δεν κάνει/.test(helpTipText),
    helpTipText.replace(/\s+/g, " ").slice(0, 300)
  );
  checkTrue("no raw i18n key leaks into it", !/module\.empty/.test(main));

  // THE BROWSER TAB, in Greek. It was the last piece of English on an
  // otherwise translated screen, and the piece that survives the page
  // being scrolled away or buried behind twenty other tabs.
  const tabTitle = await page.title();
  checkTrue(`the tab title is Greek ("${tabTitle}")`, fold(tabTitle).includes(fold(String(codingLabel))), tabTitle);

  // THE SWITCHES, LOOKED AT. Their hit area was grown from 24px to 44 by
  // padding the box and clipping the background back to the content
  // box — the track must still paint at its original size, so this is
  // measured rather than assumed.
  await page.goto(`http://127.0.0.1:${PORT}/dashboard/settings`, { waitUntil: "networkidle", timeout: 45000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: "/tmp/ionexa-settings-el.png", fullPage: false });
  const track = await page.evaluate(() => {
    const el = document.querySelector("button.rounded-full.w-11, button[class*='w-11'][class*='rounded-full']");
    if (!el) return null;
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return {
      hit: `${Math.round(box.width)}x${Math.round(box.height)}`,
      paddingY: style.paddingTop,
      clip: style.backgroundClip,
    };
  });
  checkTrue(`a switch has a 44px hit area (${track?.hit})`, track?.hit === "44x44", JSON.stringify(track));
  // THE OUTCOME, NOT THE TECHNIQUE.
  //
  // This used to assert `background-clip: content-box`, which was how the
  // 44px target was reached at the time: vertical padding to grow the hit
  // area, the clip to keep the visible track small. It is now simply 44px
  // tall (paddingY 0, clip border-box) and the assertion failed on a
  // switch that meets the requirement perfectly — it was checking which
  // CSS route was taken, not whether a thumb can hit it.
  //
  // What replaces it is broader than what it replaced: EVERY switch on
  // the page, not the first one, and the requirement itself (WCAG 2.5.8)
  // rather than one implementation of it.
  const switches = await page.evaluate(() =>
    Array.from(document.querySelectorAll("button[role=switch], button.rounded-full[class*='w-11']"))
      .map((el) => {
        const b = el.getBoundingClientRect();
        return { w: Math.round(b.width), h: Math.round(b.height), label: (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40) };
      })
      .filter((s) => s.w > 0 && s.h > 0)
  );
  checkTrue(`the page has switches to measure (${switches.length})`, switches.length >= 1, JSON.stringify(switches));
  const smallSwitches = switches.filter((s) => s.h < 44 || s.w < 44);
  checkTrue(
    "every switch is at least 44x44, however that is achieved",
    smallSwitches.length === 0,
    JSON.stringify(smallSwitches)
  );

  await page.close();
  await greek.close();
}

// -------------------------------------------------------------------
console.log("\n== 6. touch targets on a phone ==");
// -------------------------------------------------------------------
// 44px is the size a finger actually hits. The app already knows this —
// its own buttons use `min-h-[44px] sm:min-h-0`, which is 44 on a phone
// and smaller once there is a mouse — so anything under it at 375px is a
// control that missed the pattern rather than a deliberate choice.
//
// Reported per route with the element NAMED, because "12 targets are too
// small" is not something anyone can act on.
{
  const bySize = new Map();
  const skippedRoutes = [];
  // A WEDGED PAGE MUST NOT HANG THE RUN. page.evaluate has no timeout of
  // its own: on 2026-10-04 (run of d0acaed6, deployment trigger) this
  // section printed its heading and then nothing for twenty minutes, until
  // the job's 25-minute cap cancelled it — no route named, no verdict. The
  // push-triggered run of the same commit took 8 minutes and passed. Each
  // step that can wait forever now has a deadline, and a route that misses
  // it is reported below by name and fails "every route was actually
  // measured", which is the honest outcome, instead of taking the job down
  // silently.
  const withDeadline = (promise, ms, what) =>
    Promise.race([
      promise,
      new Promise((_, reject) => setTimeout(() => reject(new Error(`${what} did not return in ${ms / 1000}s`)), ms)),
    ]);
  for (const route of TOUCH_ROUTES) {
    const page = await authed.newPage();
    try {
      await page.setViewportSize({ width: 375, height: 800 });
      await page.goto(`http://127.0.0.1:${PORT}${route}`, { waitUntil: "networkidle", timeout: 45000 });
      await page.waitForTimeout(250);
      // A PAGE THAT NAVIGATES MID-MEASUREMENT MUST NOT KILL THE RUN.
      // page.evaluate throws "Execution context was destroyed" when the
      // page navigates under it — a redirect, a client-side push. That
      // threw here, uncaught, and took every section after this one with
      // it. Reported as a skipped route instead.
      let small;
      try {
        small = await withDeadline(page.evaluate(() => {
        const out = [];
        for (const el of Array.from(document.querySelectorAll("button, a[href], [role=button], select"))) {
          const rect = el.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) continue;
          if (getComputedStyle(el).visibility === "hidden") continue;
          if (rect.height >= 44) continue;
          const id = el.id ? `#${el.id}` : "";
          const testid = el.getAttribute("data-testid");
          const label = (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 28);
          out.push(`${el.tagName.toLowerCase()}${id}${testid ? `[${testid}]` : ""} "${label}" ${Math.round(rect.width)}x${Math.round(rect.height)}`);
        }
        return out;
        }), 20000, "measuring the page");
      } catch (err) {
        skippedRoutes.push(`${route}: ${String(err.message ?? err).slice(0, 80)}`);
        small = [];
      }
      if (small.length) bySize.set(route, small);
    } finally {
      await withDeadline(page.close(), 10000, "closing the page").catch((err) =>
        skippedRoutes.push(`${route}: ${String(err.message ?? err).slice(0, 80)}`)
      );
    }
  }
  // A SKIPPED ROUTE IS NOT A PASSING ROUTE. If measuring stops working
  // for most of the list, "0 targets under 32px" means nothing.
  if (skippedRoutes.length) {
    console.log(`        skipped ${skippedRoutes.length}: ${skippedRoutes.join(" | ")}`);
  }
  checkTrue(
    `every route was actually measured (${TOUCH_ROUTES.length - skippedRoutes.length}/${TOUCH_ROUTES.length})`,
    skippedRoutes.length === 0,
    skippedRoutes.join("\n        ")
  );
  const total = [...bySize.values()].reduce((n, list) => n + list.length, 0);
  console.log(`        ${total} targets under 44px tall across ${bySize.size}/${TOUCH_ROUTES.length} routes`);
  for (const [route, list] of bySize) {
    console.log(`        ${route}: ${list.length}`);
    for (const item of list.slice(0, 6)) console.log(`          - ${item}`);
  }
  // A HARD FLOOR, not the full 44. Raising every 36px control to 44 in one
  // change would relayout most of the app; what is asserted here is the
  // size below which a control is not reliably hittable at all, so the
  // number can be tightened toward 44 without the gate ever going
  // backwards.
  const tiny = [...bySize.entries()].flatMap(([route, list]) =>
    list.filter((item) => Number(item.match(/x(\d+)$/)?.[1] ?? 99) < 32).map((item) => `${route} ${item}`)
  );
  checkTrue(`no control under 32px tall on a phone (${tiny.length})`, tiny.length === 0, tiny.slice(0, 10).join("\n        "));
}

await authed.close();

// ---------------------------------------------------------------------
// /pricing — the quantitative limits, in a real browser, in Greek.
//
// The build gate (scripts/tests/combined-ceiling.test.mjs) proves each
// number is READ FROM the module that enforces it and that every label
// exists in ten locales. It cannot prove the page renders them, and the
// difference is not academic: the first browser run of this check found
// two English sentences and one English word ("/seat") that every
// source-side i18n gate in the repo structurally could not see.
//
// Public page, so no auth — a fresh context with the locale cookie the
// app actually reads (src/i18n/request.ts is cookie-based, not
// header-based; setting accept-language alone renders English).
{
  const ctx = await browser.newContext({ locale: "el" });
  await ctx.addCookies([
    { name: "NEXT_LOCALE", value: "el", url: `http://127.0.0.1:${PORT}` },
  ]);
  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${PORT}/pricing`, {
    waitUntil: "networkidle",
    timeout: 45000,
  });
  const main = await page.locator("main").innerText();

  // Every enforced per-plan number, as the server would refuse it.
  for (const [what, values] of Object.entries({
    "free chat": ["15", "43", "107", "215", "430"],
    "deep research": ["2", "10", "50", "200"],
    files: ["20", "100", "500"],
    storage: ["500 MB", "2 GB", "10 GB", "50 GB"],
    "published sites": ["1", "3", "10", "30"],
  })) {
    const missing = values.filter((v) => !main.includes(v));
    checkTrue(`/pricing shows every ${what} limit (${values.join(", ")})`, missing.length === 0);
    if (missing.length) console.log(`        missing: ${missing.join(", ")}`);
  }

  // Greek page, Greek copy. Three or more consecutive English words is a
  // literal somebody forgot; brand names are shorter than that.
  const english = [...main.matchAll(/(?:^|[^\p{L}])([A-Za-z]{3,}(?: [a-z]{3,}){2,})/gu)].map((m) => m[1]);
  checkTrue("no English sentence survives in the Greek pricing page", english.length === 0);
  if (english.length) console.log(`        ${english.join(" | ")}`);
  checkTrue("…and the row labels really are translated", /Αποθηκευτικός χώρος/.test(main));
  checkTrue("…including the per-seat price", /θέση/.test(main) && !/\/seat/.test(main));

  // THE COOKIE BANNER, which renders on every public page in every locale
  // and was hardcoded English in all ten. Checked here rather than in its
  // own file because it is already on screen: the banner is what the
  // /pricing scan above kept tripping over.
  {
    const banner = page.locator("div.fixed.inset-x-0.bottom-0").first();
    checkTrue("the cookie banner is visible on a public page", await banner.isVisible());
    const collapsed = await banner.innerText();
    checkTrue("the banner summary is Greek", /Χρησιμοποιούμε cookies/.test(collapsed));
    checkTrue("the banner's Accept button is Greek", collapsed.includes("Αποδοχή"));
    // Expanded is where the bulk of the English lived — three paragraphs
    // of cookie detail that no source-side i18n gate could see.
    await banner.locator("button").first().click();
    await page.waitForTimeout(350);
    const expanded = await banner.innerText();
    checkTrue("the banner detail is Greek", /Απαραίτητο cookie συνεδρίας/.test(expanded));
    const bannerEnglish = expanded.match(/[A-Za-z]{3,}(?: [a-z]{3,}){2,}/);
    checkTrue("no English sentence survives in the banner", bannerEnglish === null);
    if (bannerEnglish) console.log(`        ${bannerEnglish[0]}`);
    // The two policy links are rich-text tags inside one message, so they
    // must still come out as real anchors rather than as literal markup.
    const hrefs = await banner
      .locator("a")
      .evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    checkTrue(
      "both policy links survive rich-text rendering",
      hrefs.includes("/cookies") && hrefs.includes("/privacy")
    );
  }

  // 375 is where the seven-column table would break the page if it were
  // not scrolling inside its own container. 768 is where a publish bug
  // once hid between the two widths everyone tests.
  for (const width of [375, 414, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(120);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    checkTrue(`/pricing does not scroll horizontally at ${width}px (overflow ${overflow}px)`, overflow <= 1);
  }
  await page.close();
  await ctx.close();
}

// ---------------------------------------------------------------------
// BATCH A1 — THE ARIA LABELS, IN THE REAL DOM.
//
// 22 icon-only controls carried an English aria-label. There is no visible
// word beside any of them: for someone on a screen reader the aria-label
// IS the button, so "Send", "Close menu" and "Command palette" were the
// whole interface, in English, on a Greek page.
//
// The source-side gate (i18n-coverage.test.mjs §1d) proves no aria-label
// is a literal any more. It CANNOT prove the key resolves: next-intl
// renders the dotted path when a key is missing and fails nothing, so
// `aria-label={t("toggleMenu")}` against a missing key makes a screen
// reader read out "common.toggleMenu". Only the rendered document answers
// that, which is what this section reads.
//
// TWO LOCALES, ON PURPOSE. Greek is what the app is used in; French is the
// control. The Help Centre's landmark used to be the hardcoded Greek word
// "Κατηγορίες" — identical to what a correct Greek translation produces —
// so a Greek-only assertion would pass on the OLD code too. The French run
// is what makes it mean "this came from the catalogue".
//
// MEASURED RED BEFORE IT WAS TRUSTED. Run against the pre-A1 build this
// section reported 10 failures with the English still in the document:
//
//   /help (fr) landmark          "Κατηγορίες"        (hardcoded Greek)
//   language switcher dismiss    "Close"
//   settings section-jump        "Jump to section"
//   account menu                 "Account menu"
//   command palette dialog       "Command palette"
//   chat send                    "Send"
//   /dashboard/settings @375px   ["Toggle menu", null, "Γλώσσα",
//                                 "Εναλλαγή σε ανοιχτό θέμα",
//                                 "Ειδοποιήσεις", null, "Account menu"]
//
// That last line is the whole defect in one list: two English labels
// sitting between three Greek ones, in the same header, on the same page.
console.log("\n== 7. every aria-label is translated in the browser (A1) ==");
{
  // The 22 English strings that shipped. Nothing rendered in a non-English
  // locale may equal any of them.
  const SHIPPED_ENGLISH = new Set([
    "Jump to section", "Send", "Dismiss suggestion", "Command palette",
    "Toggle menu", "Close menu", "Account menu", "Close", "Cancel",
    "Loading", "Dismiss", "Quick Start templates", "Previous page",
    "Next page", "Install Ionexa", "Toggle stack trace",
  ]);
  // A key that did not resolve renders as its own dotted path.
  const UNRESOLVED = /^[a-z][A-Za-z]*(\.[A-Za-z]+){1,}$/;

  const localeCtx = async (code) => {
    const ctx = await browser.newContext({ locale: code, viewport: { width: 1280, height: 900 } });
    await ctx.addCookies([{ name: "NEXT_LOCALE", value: code, url: `http://127.0.0.1:${PORT}` }]);
    return ctx;
  };
  const ariaLabels = (page) =>
    page.locator("[aria-label]").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  // Runs on every page this section opens, not just the ones with a named
  // assertion — the point is that NO aria-label anywhere is English or a
  // raw key, including ones nobody thought to name.
  const sweep = async (page, where) => {
    const labels = await ariaLabels(page);
    const english = labels.filter((l) => SHIPPED_ENGLISH.has(l.trim()));
    const raw = labels.filter((l) => UNRESOLVED.test(l.trim()));
    check(`${where}: no aria-label is one of the 22 English strings`, english, []);
    check(`${where}: no aria-label is an unresolved key`, raw, []);
    return labels;
  };

  // --- the Help Centre landmark, in French: the control ---------------
  {
    const ctx = await localeCtx("fr");
    const page = await ctx.newPage();
    await page.goto(`http://127.0.0.1:${PORT}/help`, { waitUntil: "networkidle", timeout: 45000 });
    check(
      "/help landmark is French, not the hardcoded Greek it used to be",
      await page.locator("nav[aria-label]").first().getAttribute("aria-label"),
      "Catégories"
    );
    await sweep(page, "/help (fr)");
    await page.close();
    await ctx.close();
  }

  // --- public, Greek: the language selector's own dismiss target ------
  const el = await localeCtx("el");
  {
    const page = await el.newPage();
    await page.goto(`http://127.0.0.1:${PORT}/help`, { waitUntil: "networkidle", timeout: 45000 });
    check(
      "/help landmark is Greek",
      await page.locator("nav[aria-label]").first().getAttribute("aria-label"),
      "Κατηγορίες"
    );
    // Opening the switcher is what mounts the full-screen dismiss button —
    // an element with no text, no size on screen and nothing but its label.
    // The control bar moved to logical offsets (end-3), so this selector had
// to move with it. A live DOM selector pinned to a physical class is the
// quietest way a browser test starts matching nothing and reporting it as
// a product failure.
    await page.locator("div.fixed.end-3.top-3 button").first().click();
    await page.waitForTimeout(200);
    check(
      "the language switcher's dismiss target is labelled in Greek",
      await page.locator("button.fixed.inset-0").first().getAttribute("aria-label"),
      "Κλείσιμο"
    );
    await sweep(page, "/help (el)");
    await page.close();
  }
  await el.close();

  // --- the dashboard, Greek, signed in --------------------------------
  const elAuthed = await browser.newContext({ locale: "el", viewport: { width: 1280, height: 900 } });
  await elAuthed.addCookies([
    { name: "NEXT_LOCALE", value: "el", url: `http://127.0.0.1:${PORT}` },
    { ...AUTH_COOKIE, domain: "127.0.0.1", path: "/", httpOnly: false, secure: false, sameSite: "Lax" },
  ]);
  {
    const page = await elAuthed.newPage();

    await page.goto(`http://127.0.0.1:${PORT}/dashboard/settings`, {
      waitUntil: "networkidle",
      timeout: 45000,
    });
    check(
      "settings section-jump landmark is Greek",
      await page.locator("main nav[aria-label]").first().getAttribute("aria-label"),
      "Μετάβαση σε ενότητα"
    );
    check(
      "the account menu button is Greek",
      await page.locator('header button[aria-expanded]').last().getAttribute("aria-label"),
      "Μενού λογαριασμού"
    );
    await sweep(page, "/dashboard/settings (el)");

    // Ctrl+K is the palette's own shortcut — the dialog's aria-label is the
    // only name it has, since its heading is a search input.
    await page.keyboard.press("Control+k");
    await page.waitForTimeout(250);
    check(
      "the command palette dialog is named in Greek",
      await page.locator('[role="dialog"]').first().getAttribute("aria-label"),
      "Παλέτα εντολών"
    );
    await page.keyboard.press("Escape");

    // The composer's submit button is an arrow glyph and nothing else.
    await page.goto(`http://127.0.0.1:${PORT}/dashboard/chat`, {
      waitUntil: "networkidle",
      timeout: 45000,
    });
    check(
      "the chat send button is Greek",
      await page.locator('form button[type="submit"]').first().getAttribute("aria-label"),
      "Αποστολή"
    );
    await sweep(page, "/dashboard/chat (el)");

    // Both menu controls only exist below md, which is where a phone user
    // meets them — and where the whole navigation depends on them.
    //
    // /dashboard/settings, NOT /dashboard/overview: overview redirects to
    // /onboarding for an account with no onboarding row (page.tsx:96),
    // which is exactly what this stand-in serves — and /onboarding has its
    // own chrome with no TopNav at all. The first run of this check asked
    // overview for a header button and got an empty list, which reads as
    // "the button is gone" when it is really "wrong page". Asserting the
    // landed URL is what keeps that misreading from coming back.
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`http://127.0.0.1:${PORT}/dashboard/settings`, {
      waitUntil: "networkidle",
      timeout: 45000,
    });
    check(
      "…and the mobile run is on a page that has the top nav",
      new URL(page.url()).pathname,
      "/dashboard/settings"
    );
    const headerButtons = await page
      .locator("header button")
      .evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
    check("the mobile menu button is Greek @375px", headerButtons.includes("Εναλλαγή μενού"), true);
    if (!headerButtons.includes("Εναλλαγή μενού")) {
      console.log(`        header buttons: ${JSON.stringify(headerButtons)}`);
    }
    // Clicked by POSITION, not by the Greek label: on a regression the
    // label is the thing that is wrong, and a selector built out of it
    // would hang for 30s and take the rest of this suite down with it
    // instead of reporting. MenuButton is the first control in the header.
    await page.locator("header button").first().click();
    await page.waitForTimeout(300);
    const drawerButtons = await page
      .locator("aside button")
      .evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")).filter(Boolean));
    check("the open drawer's close button is Greek @375px", drawerButtons.includes("Κλείσιμο μενού"), true);
    if (!drawerButtons.includes("Κλείσιμο μενού")) {
      console.log(`        drawer buttons: ${JSON.stringify(drawerButtons)}`);
    }
    await sweep(page, "/dashboard/settings @375 (el)");

    await page.close();
  }
  await elAuthed.close();
}

// ---------------------------------------------------------------------
// BATCH A2 — THE IDEAS MODULE, END TO END, IN GREEK.
//
// Ideas is the app's landing screen (/dashboard) and the one module that
// predates the shared module system, so it carried its own private copy of
// every string the other thirteen get from `module`: the search box, the
// CSV button, the empty state, all eight field labels, all eight
// placeholders, the card prefixes, the timestamp and the delete
// confirmation. Fifty-two strings, all English, on the first screen after
// login.
//
// THE FORM IS OPENED, not just loaded. Every field label and placeholder
// in this module lives behind the "New Idea" button — a check that only
// visits the page proves nothing about the half of the module a user
// actually types into.
console.log("\n== 8. the Ideas module is Greek end to end (A2) ==");
{
  const ctx = await browser.newContext({ locale: "el", viewport: { width: 1280, height: 900 } });
  await ctx.addCookies([
    { name: "NEXT_LOCALE", value: "el", url: `http://127.0.0.1:${PORT}` },
    { ...AUTH_COOKIE, domain: "127.0.0.1", path: "/", httpOnly: false, secure: false, sameSite: "Lax" },
  ]);
  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${PORT}/dashboard`, { waitUntil: "networkidle", timeout: 45000 });

  check("the Ideas heading is Greek", await page.locator("main h1").first().innerText(), "Ιδέες");
  const closed = await page.locator("main").innerText();
  // THE PROPERTY, NOT THE SENTENCE. This asserted "Δεν έχεις ιδέες ακόμα",
  // a string that is no longer anywhere in messages/el.json — the empty
  // state was rewritten. What matters is that whatever it says is Greek
  // and resolved, which is what is checked now: no Latin sentence, no raw
  // key. A snapshot of the copy goes stale on every rewrite; this does not.
  checkTrue(
    "the empty state carries no unresolved key",
    !/moduleData\.|module\.empty|sidebar\.items\./.test(closed),
    closed.slice(0, 200)
  );
  checkTrue(
    "the empty state has no English sentence in it",
    !/\b(You have no|Nothing here yet|Get started|No ideas)\b/i.test(closed),
    closed.slice(0, 200)
  );
  checkTrue("the search box is Greek", (await page.locator('main input[type="text"]').first().getAttribute("placeholder")) === "Αναζήτηση...");
  checkTrue("the CSV button is Greek", closed.includes("Εξαγωγή CSV"));

  // Open the form: eight labels and eight placeholders that no page-load
  // check can see.
  await page.getByRole("button", { name: "Νέα ιδέα" }).click();
  await page.waitForTimeout(250);
  const open = await page.locator("main").innerText();
  for (const label of [
    "Όνομα",
    "Πελάτης",
    "Πρόβλημα",
    "Ανταγωνιστές",
    "Μέγεθος αγοράς",
    "Βαθμολογία (0-100)",
    "Πρώτη λειτουργική έκδοση",
    "Ετυμηγορία",
  ]) {
    checkTrue(`the "${label}" field label is Greek`, open.includes(label));
  }
  const placeholders = await page
    .locator("main input, main textarea")
    .evaluateAll((els) => els.map((e) => e.getAttribute("placeholder")).filter(Boolean));
  for (const ph of [
    "όνομα ιδέας",
    "ο πελάτης-στόχος",
    "ποιο πρόβλημα λύνει;",
    "γνωστοί ανταγωνιστές",
    "π.χ. TAM 2 δισ. $",
    "βαθμολογία",
    "πώς μοιάζει η πρώτη έκδοση;",
    "π.χ. προχωράμε / ακύρωση / παρακολούθηση",
  ]) {
    checkTrue(`the "${ph}" placeholder is Greek`, placeholders.includes(ph));
  }
  checkTrue("the submit button is Greek", open.includes("Αποθήκευση"));

  // Same instrument the /pricing check uses: three or more consecutive
  // English words is a literal somebody forgot. Placeholders are pulled in
  // separately because innerText does not include them.
  const scanned = `${open}\n${placeholders.join("\n")}`;
  const english = [...scanned.matchAll(/(?:^|[^\p{L}])([A-Za-z]{3,}(?: [a-z]{3,}){2,})/gu)].map((m) => m[1]);
  check("no English sentence survives anywhere in the Ideas module", english, []);

  await page.screenshot({ path: "/tmp/ionexa-a2-ideas-el.png", fullPage: false });
  await page.close();
  await ctx.close();
}

// ---------------------------------------------------------------------
// BATCH A3 — CHAT, MEMORY AND CREATE, IN GREEK.
//
// The three screens with the highest visit count in the app. Chat's empty
// state is the first thing a new account reads, and it was a paragraph of
// English under a Greek sidebar.
//
// The conversation list's date headers are checked separately below,
// because they were never text in a component at all: they were an
// English string union produced by lib/chat/group-conversations.ts and
// rendered as data. No JSX scanner can see that shape, and check-i18n.js
// cannot either — the words never appeared in messages/*.json to be
// compared against.
console.log("\n== 9. Chat, Memory and Create are Greek (A3) ==");
{
  const ctx = await browser.newContext({ locale: "el", viewport: { width: 1280, height: 900 } });
  await ctx.addCookies([
    { name: "NEXT_LOCALE", value: "el", url: `http://127.0.0.1:${PORT}` },
    { ...AUTH_COOKIE, domain: "127.0.0.1", path: "/", httpOnly: false, secure: false, sameSite: "Lax" },
  ]);
  const page = await ctx.newPage();

  const textAndPlaceholders = async () => {
    const text = await page.locator("main, aside").allInnerTexts();
    const ph = await page
      .locator("input, textarea")
      .evaluateAll((els) => els.map((e) => e.getAttribute("placeholder")).filter(Boolean));
    return `${text.join("\n")}\n${ph.join("\n")}`;
  };

  // ---- Chat -----------------------------------------------------------
  await page.goto(`http://127.0.0.1:${PORT}/dashboard/chat`, {
    waitUntil: "networkidle",
    timeout: 45000,
  });
  const chat = await textAndPlaceholders();
  checkTrue("the composer placeholder is Greek", chat.includes("Γράψε στο Ionexa..."));
  // THIS CHECK HAS NOW BEEN WRITTEN THREE WAYS IN THREE DAYS, which is
  // worth saying out loud because each version was true when it was
  // written and false a day later.
  //
  //   2026-10-05: «Νέα συνομιλία» and «Καμία συνομιλία ακόμα.» had to
  //     be ON this screen — they were the drawer's, the conversation
  //     list that lived inside Chat.
  //   2026-10-16: the owner took the conversations out of the sidebar,
  //     the drawer went with them, and the check became the ABSENCE of
  //     both.
  //   2026-10-17: the owner asked for the list back, inside Chat and
  //     behind a [◧] — «Στο Chat πατάω [◧] και ανοίγουν οι συνομιλίες
  //     μου στο πλάι». So «Νέα συνομιλία» is a button in the title row
  //     again, and the list is one press away rather than on arrival.
  //
  // WHAT IS CHECKED HERE IS THE ARRIVAL STATE, which is the only thing
  // a smoke test that never presses anything can honestly claim: the
  // button is there and the conversations are NOT, because the column
  // is closed until somebody opens it. The pressing half — open, close,
  // remembered, on a phone, in two languages — is
  // scripts/tests/sidebar-chats.prodtest.mjs §1b, which is a prodtest
  // and does not run on every push.
  // SCOPED TO <main>: the aside is read into `chat` too, and three of
  // the strings this section is about are now also the rail's own
  // words. The Chat SCREEN is what these two are claims about.
  const chatMain = (await page.locator("main").allInnerTexts()).join("\n");
  checkTrue("«Νέα συνομιλία» is in the chat's title row", chatMain.includes("Νέα συνομιλία"), chatMain.slice(0, 200));
  checkTrue("...and the conversations are not open until they are asked for",
    !chatMain.includes("Καμία συνομιλία ακόμα."), chatMain.slice(0, 200));
  // THE EMPTY CHAT GREETS (MASTER 14.2, 2026-10-07): the earth, the
  // hour's greeting and the field. The greeting depends on the hour, so
  // any of the three Greek ones, read from messages/el.json; and the
  // title and the Mentor Mode chip that used to be here are not.
  const { readFileSync: readMessages } = await import("node:fs");
  const chatGreetings = Object.values(JSON.parse(readMessages("messages/el.json", "utf8")).promise.greeting);
  checkTrue("the empty-state greeting is Greek", chatGreetings.some((g) => chat.includes(g)), chatGreetings.join(" / "));
  // `chatMain` ABOVE, AND THAT IS WHY IT EXISTS. `chat` is main AND
  // aside, and the sidebar's first row is now «Ionexa Συνομιλία» —
  // the same words this check is about. Read together, a correct page
  // failed on 2026-10-17: the rail naming the place is not the Chat
  // screen wearing its old heading.
  checkTrue("...and the old title and the Mentor Mode chip are not on it",
    !chatMain.includes("Ionexa Συνομιλία") && !chatMain.includes("Λειτουργία μέντορα"), chatMain.slice(0, 200));
  // The empty-state BODY was pinned to "Ρώτησε ό,τι θέλεις", which the
  // copy no longer says. The five above are labels on controls and are
  // stable; a body paragraph is prose and will be rewritten again. So the
  // body is checked for the property instead of the sentence.
  checkTrue(
    "the chat empty state carries no unresolved key",
    !/chat\.[a-z]+\.[a-z]/i.test(chat),
    chat.slice(0, 200)
  );
  await page.screenshot({ path: "/tmp/ionexa-a3-chat-el.png" });

  // ---- Chats, where the conversations went ----------------------------
  // The two strings above did not stop mattering, they moved. This is
  // the screen that owns them now, and it is read in the same pass so
  // the Greek is proved where it is drawn rather than assumed from the
  // message file.
  await page.goto(`http://127.0.0.1:${PORT}/dashboard/chats`, {
    waitUntil: "networkidle",
    timeout: 45000,
  });
  const chats = await textAndPlaceholders();
  for (const [what, needle] of [
    ["the page heading", "Συνομιλίες"],
    ["the search box", "Αναζήτηση στις συνομιλίες σου"],
    ["the empty conversation list", "Καμία συνομιλία ακόμα."],
  ]) {
    checkTrue(`Chats: ${what} is Greek`, chats.includes(needle), chats.slice(0, 200));
  }
  checkTrue("Chats: no unresolved key on the page", !/\b(dashboard|sidebar)\.[a-z]+\.[a-z]/i.test(chats), chats.slice(0, 200));

  // ---- Memory ---------------------------------------------------------
  // AI Memory is Starter-and-above (memory/page.tsx gates it on
  // planMeetsMinimum). The stand-in account is free, so the first run of
  // this check read the upgrade notice and reported the search box as
  // untranslated — the search box was never on the page. The plan lives in
  // the auth user's metadata, so it is raised here, for this section, and
  // put back straight after.
  USER.user_metadata = { subscription_tier: "starter" };
  await page.goto(`http://127.0.0.1:${PORT}/dashboard/memory`, {
    waitUntil: "networkidle",
    timeout: 45000,
  });
  const memory = await textAndPlaceholders();
  USER.user_metadata = {};
  checkTrue(
    "the memory search placeholder is Greek",
    memory.includes("Ψάξε σε ό,τι έχεις καταγράψει..."),
    memory.slice(0, 200)
  );
  checkTrue(
    "the memory empty state is Greek",
    memory.includes("Δεν έχεις καταγράψει τίποτα ακόμα"),
    memory.slice(0, 200)
  );

  // ---- Create ---------------------------------------------------------
  // NOT asserted in the browser, and the reason is worth writing down
  // rather than quietly dropping: CreateChat's heading and subtitle are
  // behind `showHeading`, and the single caller in the whole repo
  // (overview/page.tsx:448) passes showHeading={false}. The two strings
  // are translated — a default-true prop that no caller sets is one edit
  // away from rendering — but claiming a browser verified them would be a
  // claim about markup that never mounts. /dashboard/create renders
  // CreateStudio, a different component entirely.
  const create = "";

  const english = [
    ...`${chat}\n${memory}\n${create}`.matchAll(/(?:^|[^\p{L}])([A-Za-z]{3,}(?: [a-z]{3,}){2,})/gu),
  ].map((m) => m[1]);
  check("no English sentence survives in Chat or Memory", english, []);

  await page.close();
  await ctx.close();
}

// The four conversation-list headers, rendered from real rows. The
// stand-in serves none, so they are exercised through the pure function
// that produces them rather than asserted as "absent from an empty list" —
// which would pass whatever the labels said.
{
  const { loadTs } = await import("./load-ts.mjs");
  const { readFileSync } = await import("node:fs");
  const { groupConversationsByDate } = await loadTs("src/lib/chat/group-conversations.ts");
  const el = JSON.parse(readFileSync("messages/el.json", "utf8"));
  // CALENDAR DAYS, NOT HOUR OFFSETS — and the difference is a two-hour
  // window every night in which this test failed.
  //
  // The fixture seeded "yesterday" as `now - 26h`. groupConversationsByDate
  // buckets by CALENDAR DAY (startOfDay comparisons), so 26 hours ago is
  // yesterday only when the clock has passed 02:00 — before that it lands
  // on the day before yesterday and the "yesterday" group is empty, so the
  // labels come back as [groupToday, groupOlder] and this goes red.
  //
  // Observed exactly that way: run 10f45ad at 23:42 UTC passed, run
  // f973729 at 00:16 UTC failed, with no change to either the fixture or
  // the grouping between them. A test that fails between midnight and 2am
  // is not flaky in the sense of "sometimes" — it is wrong, on a schedule.
  //
  // Anchored to the day boundary so every hour of the day gives the same
  // answer: midday yesterday is yesterday whatever time it is now.
  const now = Date.now();
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const middayOf = (daysAgo) =>
    new Date(startOfToday.getTime() - (daysAgo - 0.5) * 86400e3).toISOString();
  const labels = groupConversationsByDate([
    { id: "a", title: "x", created_at: new Date(now).toISOString(), is_pinned: false },
    { id: "b", title: "y", created_at: middayOf(1), is_pinned: false },
    { id: "c", title: "z", created_at: middayOf(17), is_pinned: false },
  ]).map((g) => g.label);
  check("the date headers are keys, not English", labels, [
    "groupToday",
    "groupYesterday",
    "groupOlder",
  ]);
  const missing = [...labels, "groupPinned"].filter(
    (k) => typeof el.dashboard.chat[k] !== "string"
  );
  check("…and every one of them resolves in Greek", missing, []);
}

// ---------------------------------------------------------------------
// THE GENERIC MODULES, IN GREEK.
//
// Twenty modules shared one registry that held their names and ~90 field
// labels as English STRINGS, rendered through `{field.label}` and
// `title={module.title}`. Expressions, not literals — so no JSX scanner
// could see them, and the words never reached messages/*.json for
// check-i18n.js to compare. Every module page, its form, its record cards
// and its filter dropdown were English in all ten languages.
//
// The form is OPENED here for the same reason batch A2 opened Ideas': the
// labels only exist once the form is on screen, and a check that merely
// loads the page proves nothing about the half a user types into.
// Opens the module's own "New <module>" form, reporting what it saw if it
// cannot find it — a silent miss here reads as "the labels are English".
async function openModuleForm(page) {
  const buttons = page.locator("main button");
  const labels = await buttons.evaluateAll((els) => els.map((e) => e.textContent?.trim() ?? ""));
  const index = labels.findIndex((l) => /^(Νέο|Νέα|Νέος)\s/.test(l));
  checkTrue(`the module's own create button is on the page`, index >= 0, JSON.stringify(labels));
  if (index < 0) return false;
  await buttons.nth(index).click();
  await page.waitForTimeout(400);
  return true;
}

console.log("\n== 10. the generic modules are Greek (lib/modules.ts) ==");
{
  const ctx = await browser.newContext({ locale: "el", viewport: { width: 1280, height: 900 } });
  await ctx.addCookies([
    { name: "NEXT_LOCALE", value: "el", url: `http://127.0.0.1:${PORT}` },
    { ...AUTH_COOKIE, domain: "127.0.0.1", path: "/", httpOnly: false, secure: false, sameSite: "Lax" },
  ]);
  const page = await ctx.newPage();

  // FOUR MODULES USED TO HAVE TWO NAMES EACH — the sidebar said CRM,
  // Knowledge, Marketing and Website Plans while the page heading said
  // Sales, Research, Content and Websites. One key each now, so the two
  // are the same string by construction; this reads both off the rendered
  // page rather than trusting that.
  // THE EXPECTED NAME COMES FROM THE CONFIG, not from this file.
  //
  // These four were typed out as "Πωλήσεις", "Έρευνα", "Περιεχόμενο" and
  // "Ιστότοποι". Three of the routes left the sidebar in the V4.6
  // consolidation and websites was renamed to "Σχέδια ιστότοπων", so all
  // four assertions failed against a product that is internally
  // consistent — the page and the nav DO read the same key, which is the
  // property this block exists to check. It was asserting a snapshot of
  // the names instead.
  const { readFileSync: readCfg } = await import("node:fs");
  const elMsg = JSON.parse(readCfg("messages/el.json", "utf8"));
  const cfgSrc = readCfg("src/lib/modules.ts", "utf8") + readCfg("src/lib/build-modules.ts", "utf8");
  const modules = [...cfgSrc.matchAll(/slug:\s*"([a-z-]+)"[\s\S]{0,400}?titleKey:\s*"sidebar\.items\.(\w+)"/g)]
    .map((m) => [`/dashboard/${m[1]}`, elMsg.sidebar?.items?.[m[2]]])
    .filter(([, name]) => typeof name === "string" && name.length > 0);
  // checkTrue, not check: this file has BOTH, and check() is
  // (name, actual, expected). Passing it a boolean and a message
  // compares `true` with a JSON string and fails on a parse that
  // worked perfectly — 17 modules found, reported as a failure.
  checkTrue(`the module config was parsed (${modules.length})`, modules.length >= 4, JSON.stringify(modules.slice(0, 3)));
  for (const [route, expected] of modules.slice(0, 6)) {
    await page.goto(`http://127.0.0.1:${PORT}${route}`, { waitUntil: "networkidle", timeout: 45000 });
    const heading = (await page.locator("h1").first().innerText().catch(() => "(no h1)")).trim();
    check(`${route}: the page heading is Greek`, heading, expected);
    // A module may legitimately have left the sidebar — three of these
    // did. What may never happen is the nav and the page disagreeing.
    const navLink = await page
      .locator(`aside a[href="${route}"]`)
      .first()
      .innerText()
      .catch(() => "(not in sidebar)");
    // Same shape, same reason: one assertion that can fail, rather than a
    // branch whose other arm asserts `true`.
    checkTrue(
      `${route}: the sidebar either calls it "${expected}" or does not list it`,
      navLink === "(not in sidebar)" || navLink.trim() === expected,
      `sidebar says ${JSON.stringify(navLink.trim())}, page says ${JSON.stringify(expected)}`
    );
  }

  // One module opened end to end: labels, placeholders, select options.
  await page.goto(`http://127.0.0.1:${PORT}/dashboard/sales`, {
    waitUntil: "networkidle",
    timeout: 45000,
  });
  // Scoped to MAIN. The first "Νέο …" button in the document is the top
  // nav's "Νέο Project", so an unscoped role query clicked that instead,
  // never opened the form, and reported five field labels as untranslated
  // that were never on the page.
  // NOT /^(Νέο)\b/. JavaScript's \b is an ASCII word boundary: "ο" is not
  // an ASCII word character, so there is no boundary between it and the
  // following space and the pattern never matches. The same \b trap this
  // project has now hit twice on Greek text.
  await openModuleForm(page);
  await page.waitForTimeout(400);
  const formText = await page.locator("main").innerText();
  for (const label of ["Όνομα επαφής", "Βαθμολογία", "Πρώτο email", "Email παρακολούθησης", "Επόμενα βήματα"]) {
    checkTrue(`/dashboard/sales: the "${label}" field label is Greek`, formText.includes(label));
  }

  // A select whose STORED values stay English while the display is Greek —
  // the distinction the FieldConfig comment is about. Websites' status
  // field is the one with options.
  //
  // Websites is minPlanSlug "starter" (lib/build-modules.ts), and the
  // stand-in account is free, so the first run of this check found an
  // upgrade notice with no buttons at all and reported the options as
  // missing. Raised for these three assertions and put back after.
  USER.user_metadata = { subscription_tier: "starter" };
  await page.goto(`http://127.0.0.1:${PORT}/dashboard/websites`, {
    waitUntil: "networkidle",
    timeout: 45000,
  });
  // NOT /^(Νέο)\b/. JavaScript's \b is an ASCII word boundary: "ο" is not
  // an ASCII word character, so there is no boundary between it and the
  // following space and the pattern never matches. The same \b trap this
  // project has now hit twice on Greek text.
  await openModuleForm(page);
  await page.waitForTimeout(400);
  const options = await page
    .locator("main select option")
    .evaluateAll((els) => els.map((e) => ({ value: e.getAttribute("value"), text: e.textContent?.trim() })));
  const planned = options.find((o) => o.value === "planned");
  checkTrue("the stored option value is still English", planned?.value === "planned");
  check("…while what the user reads is Greek", planned?.text, "προγραμματισμένο");

  USER.user_metadata = {};
  const modulesText = `${formText}\n${await page.locator("main").innerText()}`;
  const english = [...modulesText.matchAll(/(?:^|[^\p{L}])([A-Za-z]{3,}(?: [a-z]{3,}){2,})/gu)].map((m) => m[1]);
  check("no English sentence survives in a generic module page", english, []);

  await page.screenshot({ path: "/tmp/ionexa-modules-el.png" });
  await page.close();
  await ctx.close();
}

// ---------------------------------------------------------------------
// CANCELLING, IN THE BROWSER, IN GREEK.
//
// The source test (subscription-cancel.test.mjs) proves the route uses
// cancel_at_period_end and that the survey cannot gate the button. It
// cannot prove the button is REACHABLE — the whole complaint about cancel
// flows is that the control exists and nobody can find it. So this opens
// Settings as a subscribed account and counts the clicks.
console.log("\n== 11. cancelling is one click away, in the user's language ==");
{
  // A subscribed account: hasSubscription is derived from
  // stripe_customer_id, and stripe_subscription_id is what the routes act
  // on. loadSubscriptionState() cannot reach Stripe from here and returns
  // null by design, which is the "no cancellation pending" state — exactly
  // the state in which the button must be visible.
  USER.user_metadata = { subscription_tier: "growth", stripe_customer_id: "cus_test", stripe_subscription_id: "sub_test" };
  const ctx = await browser.newContext({ locale: "el", viewport: { width: 375, height: 812 } });
  await ctx.addCookies([
    { name: "NEXT_LOCALE", value: "el", url: `http://127.0.0.1:${PORT}` },
    { ...AUTH_COOKIE, domain: "127.0.0.1", path: "/", httpOnly: false, secure: false, sameSite: "Lax" },
  ]);
  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${PORT}/dashboard/settings`, {
    waitUntil: "networkidle",
    timeout: 45000,
  });

  const cancelButton = page.getByRole("button", { name: "Ακύρωση συνδρομής" });
  checkTrue("the cancel button is on the settings page at 375px", await cancelButton.isVisible());
  // Beside "Manage billing", not inside it: a cancel control that requires
  // leaving for Stripe's hosted portal first is the thing being avoided.
  checkTrue(
    "…next to Manage billing, not behind it",
    await page.getByRole("button", { name: "Διαχείριση Χρέωσης" }).isVisible().catch(() => false)
  );

  // ONE click opens the confirmation. Not a wizard.
  await cancelButton.click();
  await page.waitForTimeout(250);
  // BY ITS NAME, NOT ITS CLASSES. This was `div.rounded-xl.border…`, and
  // design D.8 mapped every radius onto the design's three — the panel
  // was still there and this locator timed out (CI, 2026-10-04).
  const panelRoot = page.locator('main [data-testid="cancel-subscription-panel"]').first();
  const panel = await panelRoot.innerText();
  for (const [what, needle] of [
    ["access end", "μέχρι το τέλος της περιόδου"],
    ["credits", "Τα credits που σου μένουν"],
    ["data", "Δεν διαγράφεται τίποτα"],
    ["reversible", "Μπορείς να την επαναφέρεις"],
  ]) {
    checkTrue(`the ${what} fact is stated before the decision, in Greek`, panel.includes(needle));
  }

  // The survey is on screen and nothing is preselected, and the confirm
  // button is enabled with no answer given — the skippable case.
  // Scoped to the panel: Settings also holds the theme and accessibility
  // toggles, which are legitimately aria-pressed="true" and made an
  // unscoped count report two preselected survey answers that do not exist.
  const pressed = await panelRoot
    .locator("button[aria-pressed]")
    .evaluateAll((els) => els.map((e) => e.getAttribute("aria-pressed")));
  check("no survey answer is preselected", pressed.filter((p) => p === "true").length, 0);
  const confirm = page.getByRole("button", { name: "Ακύρωση της συνδρομής" });
  checkTrue("the confirm button is enabled without answering the survey", await confirm.isEnabled());

  // And there is a way back that is not the browser's back button.
  checkTrue("…and a way to keep the subscription", await page.getByRole("button", { name: "Να τη διατηρήσω" }).isVisible());

  const english = [...panel.matchAll(/(?:^|[^\p{L}])([A-Za-z]{3,}(?: [a-z]{3,}){2,})/gu)].map((m) => m[1]);
  // Scoped to the panel for the same reason: the first run flagged
  // "Need more credits this month" from buy-credits.tsx, which is real
  // untranslated English on this page but is NOT this feature — it is
  // already counted in the 1c bare-text ratchet and is reported as a
  // separate finding rather than hidden inside this assertion.
  check("no English sentence survives in the cancel panel", english, []);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  checkTrue(`the panel does not scroll sideways at 375px (overflow ${overflow}px)`, overflow <= 1);

  await page.screenshot({ path: "/tmp/ionexa-cancel-el.png" });
  await page.close();
  await ctx.close();
  USER.user_metadata = {};
}

await browser.close();
cleanup();

console.log(`\n${fail === 0 ? "ALL PASS" : "FAILURES"}: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
