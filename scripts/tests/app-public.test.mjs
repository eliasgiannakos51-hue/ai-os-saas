#!/usr/bin/env node
/*
 * AN APP AT A PUBLIC ADDRESS, WITH ITS OWN VISITORS (numbers 169 and 172
 * of the owner's list; 2026-12-20).
 *
 * The one thing that must never happen: a stranger reading what another
 * stranger wrote, or what only the app's owner should see. So most of
 * these checks are about which screens and rows a visitor reaches, and
 * every one of them is held up against the code that decides it
 * (lib/apps/app-public.ts run, the routes' queries read statement by
 * statement) rather than against the comments above it.
 *
 * Run: node scripts/tests/app-public.test.mjs
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";

let passed = 0;
let failed = 0;
function check(name, ok, detail = "") {
  if (ok) {
    passed++;
    console.log(`  PASS  ${name}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ""}`);
  }
}
const read = (p) => readFileSync(p, "utf8");
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const pub = await loadTs("src/lib/apps/app-public.ts");

console.log("== 1. what a stranger sees of an app ==");
const def = {
  title: "Salon",
  collections: [
    { key: "bookings", label: "Bookings", visibility: "own", fields: [{ key: "name", label: "Name", type: "text", required: true }] },
    { key: "stock", label: "Stock", visibility: "owner", fields: [{ key: "item", label: "Item", type: "text", required: true }] },
    { key: "reviews", label: "Reviews", visibility: "owner", fields: [{ key: "text", label: "Text", type: "text", required: true }] },
  ],
  screens: [
    { key: "book", label: "Book", kind: "form", collection: "bookings", role: "customer" },
    { key: "mine", label: "My bookings", kind: "list", collection: "bookings", role: "customer" },
    { key: "all", label: "All bookings", kind: "list", collection: "bookings", role: "owner" },
    { key: "stockList", label: "Stock", kind: "list", collection: "stock", role: "owner" },
    { key: "review", label: "Leave a review", kind: "form", collection: "reviews", role: "customer" },
    { key: "everyReview", label: "Every review", kind: "list", collection: "reviews", role: "customer" },
  ],
  notifications: [],
};
const view = pub.publicView(def);
check("a customer form is shown", view.screens.some((s) => s.key === "book") && view.screens.some((s) => s.key === "review"));
check("a customer list of an «own» collection is shown", view.screens.some((s) => s.key === "mine"));
check("no owner screen is shown", !view.screens.some((s) => s.role === "owner"));
check(
  "a customer LIST of an «owner» collection is never shown: it would be every row anybody wrote",
  !view.screens.some((s) => s.key === "everyReview")
);
check("only the collections those screens point at travel to the page", view.collections.map((c) => c.key).sort().join() === "bookings,reviews");
check("a visitor may add where a customer form points", pub.visitorMayAdd(def, "bookings") && pub.visitorMayAdd(def, "reviews"));
check("...and nowhere else", !pub.visitorMayAdd(def, "stock"));
check("a visitor may list an «own» collection a customer list points at", pub.visitorMayList(def, "bookings"));
check("a visitor may not list an «owner» collection, whatever screen points at it", !pub.visitorMayList(def, "reviews") && !pub.visitorMayList(def, "stock"));

console.log("\n== 2. the address and the key ==");
const bytes = new Uint8Array(32).map((_, i) => (i * 37 + 11) % 256);
const slug = pub.slugFrom(bytes);
check("an address is twelve lowercase letters and digits", pub.SLUG.test(slug), slug);
check("the migration checks the same shape", read("supabase/migrations/20261222000000_app_public.sql").includes("public_slug ~ '^[a-z0-9]{12}$'"));
check("bytes 252-255 are skipped, so no character is likelier than another", pub.slugFrom(new Uint8Array([255, 254, 253, 252, ...new Uint8Array(12)])) === "aaaaaaaaaaaa");
let threw = false;
try {
  pub.slugFrom(new Uint8Array(5));
} catch {
  threw = true;
}
check("too few bytes is an error, never a short address", threw);
const key = pub.base64url(new Uint8Array(32).fill(250));
check("a key is 43 base64url characters", pub.VISITOR_KEY.test(key), key);
check("the key is read back from the part after #", pub.keyFromHash(`#k=${key}`) === key);
check("anything else after # is no key", pub.keyFromHash(`#k=${key}x`) === null && pub.keyFromHash("#k=short") === null && pub.keyFromHash("") === null);
check("the link carries the key after #, which a browser never sends", pub.visitorLink("https://x.test", "abc", key) === `https://x.test/app/abc#k=${key}`);

console.log("\n== 3. the server half: re-checked on every request, the key stored only as a hash ==");
const server = code(read("src/lib/apps/app-public-server.ts"));
const loader = server.slice(server.indexOf("export async function loadPublicApp"), server.indexOf("export async function findVisitor"));
check("the app is found by its public_slug", /\.eq\("public_slug", slug\)/.test(loader));
check("an unapproved plan has no address", /app\.status !== "approved"\) return null/.test(loader));
check("both switches are read for the OWNER on every request", /isFeatureOn\("apps-tool", owner\.user\)/.test(loader) && /isFeatureOn\("apps-public", owner\.user\)/.test(loader));
check("the owner's plan is read on every request", /appGate\(owner\.user\)\)\.ok\) return null/.test(loader));
check("only a SHA-256 of the key is written", /key_hash: hashVisitorKey\(key\)/.test(server) && /createHash\("sha256"\)/.test(server));
const finder = server.slice(server.indexOf("export async function findVisitor"), server.indexOf("export async function createVisitor"));
check("a key is looked up inside THIS app only", /\.eq\("app_id", app\.id\)\.eq\("key_hash", hashVisitorKey\(key\)\)/.test(finder));
check("a malformed key is no key", /!VISITOR_KEY\.test\(key\)\) return null/.test(finder));
check("the key is drawn from 32 random bytes", /base64url\(randomBytes\(32\)\)/.test(server));

console.log("\n== 4. the public route: every query bound to the app, every read to the visitor ==");
const route = code(read("src/app/api/app/[slug]/records/route.ts"));
const section = (verb) => route.slice(route.indexOf(`export async function ${verb}`), route.indexOf("export async function", route.indexOf(`export async function ${verb}`) + 10) >>> 0 || undefined);
const post = section("POST");
const get = section("GET");
const del = section("DELETE");
check("a row goes only where a customer form points", /!visitorMayAdd\(app\.definition, collection\.key\)\) return/.test(post));
check("the row is checked against the definition", /readRecord\(collection, body\.data\)/.test(post));
check("the owner and the app are written from the app found, never from the body", /app_id: app\.id, user_id: app\.userId, visitor_id: visitorId/.test(post));
check("the hidden field ends the request before anything is written", post.indexOf("body._hp") > -1 && post.indexOf("body._hp") < post.indexOf(".insert("));
check("20 an hour per address, 300 per app", /maxAttempts: 20, windowMinutes: 60/.test(post) && /maxAttempts: 300, windowMinutes: 60/.test(post));
check("the app's ceiling is counted before a write", /MAX_RECORDS_PER_APP\) return/.test(post) && post.indexOf("MAX_RECORDS_PER_APP") < post.indexOf(".insert("));
check("a list is only of a collection a visitor may list", /!visitorMayList\(app\.definition, collection\.key\)\) return/.test(get));
check("a list is bound to the app AND the visitor", /\.eq\("app_id", app\.id\)\s*\.eq\("visitor_id", visitorId\)/.test(get));
check("no key, no rows: an empty list before any query", get.indexOf("if (!visitorId) return") > -1 && get.indexOf("if (!visitorId) return") < get.indexOf('.from("app_records")'));
check("a delete is bound to the app AND the visitor", /\.delete\(\)\.eq\("id", record\)\.eq\("app_id", app\.id\)\.eq\("visitor_id", visitorId\)/.test(del));
check("a delete with no key is refused", /if \(!visitorId\) return NextResponse\.json\(\{ ok: false, code: "not_found" \}/.test(del));
const statements = route.split('.from("app_records")').slice(1).map((st) => st.slice(0, st.indexOf(";")));
check(`every app_records statement names the app (${statements.length})`, statements.length === 4 && statements.every((st) => /app_id", app\.id/.test(st) || /app_id: app\.id/.test(st)));

console.log("\n== 5. the owner's side ==");
const publish = code(read("src/app/api/apps/[id]/publish/route.ts"));
check("publishing reads the session", /auth\.getUser\(\)/.test(publish) && /not_signed_in/.test(publish));
check("publishing is behind both switches", /isFeatureOn\("apps-tool", user\)/.test(publish) && /isFeatureOn\("apps-public", user\)/.test(publish));
check("only the caller's own app is found", /\.eq\("id", id\)\.eq\("user_id", user\.id\)/.test(publish));
check("only an approved app gets an address", /on && app\.status !== "approved"\) return/.test(publish));
check("turning it off clears the address; on again is a new one", /const slug = on \? newSlug\(\) : null;/.test(publish));
const visitors = code(read("src/app/api/apps/[id]/visitors/route.ts"));
check("visitors are read with the caller's own client, scoped to them", !/createAdminClient/.test(visitors) && /\.eq\("user_id", o\.user\.id\)/.test(visitors));
const sql = read("supabase/migrations/20261222000000_app_public.sql");
check("removing a visitor keeps their rows for the owner", /references public\.app_visitors\(id\) on delete set null/.test(sql));
check("nobody but the server writes visitors", /revoke insert, update on public\.app_visitors from anon, authenticated/.test(sql));
check("the owner reads only their own visitors", /create policy "select_own_app_visitors" on public\.app_visitors\s+for select using \(auth\.uid\(\) = user_id\)/.test(sql));
const page = code(read("src/app/dashboard/app-builder/[id]/page.tsx"));
check("the run page draws the panel only while the switch is open", /if \(await isFeatureOn\("apps-public", user\)\)/.test(page));
check("...and reads the address on its own, so an unrun migration cannot break the runner", !/select\("id, definition, status, public_slug"\)/.test(page) && /select\("public_slug"\)/.test(page));

console.log("\n== 6. the visitor's page ==");
const client = code(read("src/components/app-builder/public-app.tsx"));
check("the key travels in a header, never in the address", /"x-visitor-key": key/.test(client) && !/\?k=|&k=/.test(client));
check("the key leaves the address bar once it is kept", /history\.replaceState\(null, "", window\.location\.pathname\)/.test(client));
check("the visitor never gets the owner's CSV", /csv: false/.test(client));
const runner = code(read("src/components/app-builder/app-runner.tsx"));
check("the bot trap is named like no field a browser autofills", /name="ionexa-trap"/.test(runner) && !/name="(website|url|email|name|phone)"/.test(runner));
check("a list is redrawn when the key arrives", /key=\{`\$\{screen\.key\}:\$\{key \?\? ""\}`\}/.test(client));
const publicPage = code(read("src/app/app/[slug]/page.tsx"));
check("the public page is kept out of search results", /robots: \{ index: false, follow: false \}/.test(publicPage));
check("an app with nothing for a stranger answers 404", /view\.screens\.length === 0\) notFound\(\)/.test(publicPage));

console.log(`\n${failed ? "FAILURES" : "ALL PASS"}: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
