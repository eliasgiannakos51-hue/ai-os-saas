// A stand-in Supabase project: GoTrue's /auth/v1/user plus PostgREST reads.
//
// Shared by the PWA audit and the PWA asset generator, which both need a
// signed-in app on a real production build. It lives here rather than
// being copied into each because the two must agree on the cookie shape —
// @supabase/ssr derives the cookie name from the URL's first hostname
// label, so a generator that got that wrong would silently screenshot the
// login page instead of the dashboard.
import http from "node:http";

const b64u = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (claims) => `${b64u({ alg: "HS256", typ: "JWT" })}.${b64u(claims)}.test-signature`;

/** The switches of the owner-approved tool screens (src/lib/flags/flags.ts). */
export const APPROVED_STAGES = ["slides-stage", "document-stage", "posts-stage", "analyze-stage", "research-stage", "games-stage", "connect-stage", "coding-stage", "translate-stage", "image-stage", "video-stage", "film-stage", "audio-stage", "avatar-stage", "edit-stage", "meeting-stage", "stuff-stage", "projects-stage", "rebuild-stage", "apps-stage", "site-stage", "chat-stage", "skills-stage", "sheets-stage"];

/** Every switch that starts at «the owner and the test account», and was added after most of the walks were written. */
export const CLOSED_UNLESS_SAID = [...APPROVED_STAGES, "editor-shell", "next-models", "business-profile", "fair-credits", "client-link", "morning", "waiting-list", "public-api", "online-shop", "posts-month", "meeting-outcome", "sales-board", "next-months", "import-file", "trade-log", "goal-measure", "week-note", "made-from", "memory-care", "ready-answers", "shared-templates", "second-step", "card-desk", "receipt-photo", "campaign", "self-knowledge", "view-link", "own-helpers", "meeting-contact", "listen-doc", "research-sources", "goals-today", "finance-month", "dashboard-live", "board-out", "private-chat", "backtest", "business-today", "team-space", "goal-dates", "sales-drafts", "chat-apps", "read-scan", "made-check", "coding-helpers", "voice-sight", "research-parallel", "evening-note", "help-desk", "content-check"];
/**
 * The switches a walk spoke of, and every other one closed: what a CUSTOMER has. Nearly every walk signs its user in as the test
 * account, to whom a switch that nobody spoke of is open; so each new screen quietly took the place of the one that the
 * walk was written for. A walk about the switches themselves puts AS_THEY_START among its rows (scripts/tests/lib/first-audience.mjs). Forty-eight of the walks were red on the night of 2027-01-01, and this was the cause of many.
 */
export const withTheRestClosed = (rows) => rows.some((r) => r?.key === "as-they-start") ? rows.filter((r) => r.key !== "as-they-start") : [...rows, ...CLOSED_UNLESS_SAID.filter((key) => !rows.some((r) => r?.key === key)).map((key) => ({ key, audience: "off" }))];

export const MOCK_USER = {
  id: "00000000-0000-4000-8000-000000000001",
  aud: "authenticated",
  role: "authenticated",
  email: "owner@example.com",
  email_confirmed_at: "2026-01-01T00:00:00Z",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  app_metadata: { provider: "email", providers: ["email"] },
  user_metadata: {},
  identities: [],
};

/** The cookie that somebody is signed in with. A walk with several people at once gives each browser its own, and answers /auth/v1/user by the token's `sub` (scripts/tests/team-together.prodtest.mjs). */
export function cookieFor(user) {
  const nowSec = Math.floor(Date.now() / 1000);
  const session = {
    access_token: jwt({ sub: user.id, aud: "authenticated", role: "authenticated", email: user.email, iat: nowSec, exp: nowSec + 3600 }),
    token_type: "bearer",
    expires_in: 3600,
    expires_at: nowSec + 3600,
    refresh_token: "test-refresh-token",
    user,
  };
  return { name: "sb-127-auth-token", value: "base64-" + Buffer.from(JSON.stringify(session)).toString("base64url") };
}

/**
 * Starts the stand-in on a FIXED port.
 *
 * Fixed, because `next build` INLINES every NEXT_PUBLIC_* value into the
 * server and middleware bundles — they are not read at start time, so the
 * URL baked into the build has to be the one this listens on.
 */
export async function startMockSupabase({ port: askedPort = 54341, tableRows = {}, handle = null } = {}) {
  // ONE PORT FOR EVERY FILE, WHEN ASKED (2026-12-24). The browser-side
  // Supabase address is baked into the build, so a .next built by one
  // prodtest calls THAT file's mock port. With MOCK_SUPABASE_PORT set, every
  // file's mock answers on the same port and one build serves all of them
  // (SKIP_BUILD=1 after the first). Unset, each file keeps its own port.
  const port = Number(process.env.MOCK_SUPABASE_PORT) || askedPort;
  const rowsFor = {
    user_credits: [{ user_id: MOCK_USER.id, credits_remaining: 500, credits_total: 500 }],
    // Without this row dashboard/overview redirects to /onboarding, and
    // anything asserted (or screenshotted) afterwards is the wrong screen.
    user_onboarding: [{ user_id: MOCK_USER.id, completed_at: "2026-01-02T00:00:00Z", skipped_at: null }],
    ...tableRows,
  };

  const hits = [];
  const server = http.createServer((req, res) => {
    // CORS, as the real project answers it. Pages that read from the
    // BROWSER (the chat thread loads its messages client-side) call this
    // stand-in from another port; without these headers every such read
    // failed with "Failed to fetch" and the screen showed an error the
    // real deployment never does (found 2026-10-03 by
    // scripts/tests/design-part2.prodtest.mjs). Server-side reads are
    // unaffected — they do not ask.
    res.setHeader("Access-Control-Allow-Origin", req.headers.origin ?? "*");
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Headers", req.headers["access-control-request-headers"] ?? "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, PUT, DELETE, OPTIONS, HEAD");
    res.setHeader("Access-Control-Expose-Headers", "Content-Range");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      return res.end();
    }
    let body = "";
    // The bytes as they came, too: `body` is decoded as text, which is
    // right for JSON and wrong for an uploaded PDF or picture.
    // scripts/tests/chat-attachments-edges.prodtest.mjs and
    // scripts/tests/image-studio-edges.prodtest.mjs store uploads from
    // `raw` and serve them back to the routes that read them.
    const chunks = [];
    req.on("data", (c) => {
      chunks.push(c);
      body += c;
    });
    req.on("end", () => {
      hits.push(`${req.method} ${req.url}`);
      const url = new URL(req.url, "http://x");
      const json = (code, data) => {
        res.writeHead(code, { "Content-Type": "application/json" });
        res.end(JSON.stringify(data));
      };
      // A TEST'S OWN ANSWERS, asked first. The Image tool's prodtest signs
      // and serves pictures from the ai-images bucket this way; everything
      // it does not answer falls through to the stand-in below.
      // The switches are the one table that is finished here even when the test answers it itself: a walk names the ones it is
      // about, and the rest are closed (withTheRestClosed above).
      if (handle && req.method === "GET" && url.pathname === "/rest/v1/feature_flags") {
        const write = res.end.bind(res);
        res.end = (out) => {
          res.end = write;
          let rows = null;
          try { rows = JSON.parse(String(out ?? "")); } catch {}
          return write(Array.isArray(rows) ? JSON.stringify(withTheRestClosed(rows)) : out);
        };
      }
      if (handle && handle({ req, res, url, body, raw: Buffer.concat(chunks), json })) return;
      // updateUser({ data }) is a PUT here, and GoTrue MERGES `data` into
      // user_metadata. Kept, so a preference the app writes on the
      // account (src/app/api/nav/recent-tools/route.ts pins a tool there)
      // is what the next page reads, as it is in production.
      if (url.pathname === "/auth/v1/user" && req.method === "PUT") {
        let data = null;
        try { data = JSON.parse(body || "{}").data ?? null; } catch {}
        if (data && typeof data === "object") MOCK_USER.user_metadata = { ...(MOCK_USER.user_metadata ?? {}), ...data };
        return json(200, MOCK_USER);
      }
      if (url.pathname === "/auth/v1/user") return json(200, MOCK_USER);
      if (url.pathname.startsWith("/auth/v1/")) return json(200, { user: MOCK_USER, session: null });
      if (url.pathname.startsWith("/rest/v1/")) {
        const table = url.pathname.slice("/rest/v1/".length).split("?")[0];
        // A HOLD ON CREDITS, as the real one answers it, for a walk that is about something else: with no answer a customer's press was
        // refused as «no credits», and the walks went around it by signing in as the owner, who is charged nothing and who has every new
        // screen. A walk about money answers these itself (scripts/tests/lib/stage-app.mjs).
        if (table === "rpc/reserve_credits") return json(200, [{ reservation_id: "stand-in-hold", available: rowsFor.user_credits?.[0]?.credits_remaining ?? 0 }]);
        if (table === "rpc/settle_reservation" || table === "rpc/release_reservation") return json(200, null);
        let rows = rowsFor[table] ?? [];
        // THE EDITOR LAYOUT IS OFF HERE UNLESS A TEST SAYS OTHERWISE.
        // "editor-shell" (src/lib/flags/flags.ts) starts at 'staff', and
        // nearly every prodtest signs its user in as staff
        // (TEST_ACCOUNT_EMAILS) to open the tool it tests — so without
        // this, each of them would silently be measuring the new layout
        // instead of the shell everybody else gets, which is the one they
        // were written against. A test that wants the new layout puts its
        // own "editor-shell" row in `feature_flags`
        // (scripts/tests/editor-shell.prodtest.mjs does). Goes when the
        // switch goes to 'everyone' and the old shell is deleted.
        // The approved screens (2027-01-01) the same, for the same reason:
        // scripts/tests/lib/stage-app.mjs turns them on for its own files.
        if (table === "feature_flags") rows = withTheRestClosed(rows);
        // Counts come back in a HEADER. supabase-js reports count:null when
        // Content-Range is absent, and pages read that as a degraded
        // session — so omitting it does not answer less, it answers wrong.
        if ((req.headers.prefer ?? "").includes("count=")) {
          res.writeHead(200, {
            "Content-Type": "application/json",
            "Content-Range": rows.length > 0 ? `0-${rows.length - 1}/${rows.length}` : `*/0`,
          });
          return res.end(JSON.stringify(req.method === "HEAD" ? null : rows));
        }
        const single = (req.headers.accept ?? "").includes("vnd.pgrst.object");
        if (single) return rows[0] ? json(200, rows[0]) : json(406, { message: "no rows" });
        return json(200, rows);
      }
      json(200, {});
    });
  });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));

  // supabase-js derives the cookie name from the URL's first hostname
  // label (`sb-${hostname.split(".")[0]}`), so for 127.0.0.1 that is "127".
  const projectRef = "127";
  // Well-formed JWTs: supabase-js parses the access token locally to read
  // its expiry BEFORE it will call the server, so an opaque string makes it
  // drop the session and report "not logged in" with no network call.
  const anonKey = jwt({ iss: "supabase", ref: projectRef, role: "anon", iat: 1, exp: 2000000000 });
  const serviceKey = jwt({ iss: "supabase", ref: projectRef, role: "service_role", iat: 1, exp: 2000000000 });
  return {
    url: `http://127.0.0.1:${port}`,
    anonKey,
    serviceKey,
    hits,
    authCookie: cookieFor(MOCK_USER),
    close: () => server.close(),
  };
}
