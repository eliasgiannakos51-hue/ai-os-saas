#!/usr/bin/env node
/*
 * THE IONEXA API (docs/QUEUE.md PAR-28; the switch "public-api").
 *
 * Run: node scripts/tests/public-api.test.mjs
 *
 * A key opens an account's credits to whoever holds it, so what is asked here is who a key lets in, when it stops, what is kept of it, and
 * what an answer can hold that it should not. The three files that decide those are run as they are, on tables that remember.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { runWith, smallTables } from "./lib/run-with.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const K = await loadTs("src/lib/api/key.ts"), Q = await loadTs("src/lib/api/question.ts");

console.log("\na key");
const one = K.newKey(), two = K.newKey();
ok("it is thirty-two bytes that nobody chose, and no two are one", K.KEY.test(one.key) && one.key !== two.key && Buffer.from(one.key.slice(4), "base64url").length === 32);
ok("what is kept is what it hashes to and its first eight letters", one.hash === createHash("sha256").update(one.key).digest("hex") && one.starts === one.key.slice(0, 8) && !one.hash.includes(one.key.slice(4, 12)));
ok("it is taken from the header alone, in the one shape that it has", K.keyIn(`Bearer ${one.key}`) === one.key && K.keyIn(` bearer ${one.key} `) === one.key && [null, "", one.key, `Basic ${one.key}`, `Bearer ${one.key}x`, `Bearer ${one.key} or more`, "Bearer ion_short"].every((h) => K.keyIn(h) === null));

console.log("\nwhat may be asked");
const read = (b) => Q.readQuestion(b), why = (b) => { const r = read(b); return r.ok ? "" : r.why; };
ok("one question, and a whole conversation", read({ question: "Τι ώρα ανοίγετε;" }).value.messages.length === 1 && read({ messages: [{ role: "user", content: "α" }, { role: "assistant", content: "β" }, { role: "user", content: "γ" }] }).value.messages.length === 3);
ok("the business profile and the web are off until they are asked for", (({ business, web }) => !business && !web)(read({ question: "α" }).value) && (({ business, web }) => business && web)(read({ question: "α", business: true, web: true }).value));
ok("two of the same side in a row are one", read({ messages: [{ role: "user", content: "α" }, { role: "user", content: "β" }] }).value.messages.map((m) => m.content).join("|") === "α\n\nβ");
const bad = { "no object": [1], "nothing": {}, "both": { question: "α", messages: [] }, "an empty one": { question: "  " }, "none of them": { messages: [] }, "the answer last": { messages: [{ role: "user", content: "α" }, { role: "assistant", content: "β" }] }, "a side that is none": { messages: [{ role: "system", content: "α" }] }, "a field that is none": { question: "α", model: "x" }, "business that is a word": { question: "α", business: "yes" }, "too long": { question: "α".repeat(Q.MOST_CHARS + 1) }, "too many": { messages: Array.from({ length: Q.MOST_MESSAGES + 1 }, () => ({ role: "user", content: "α" })) }, "long instructions": { question: "α", instructions: "α".repeat(Q.MOST_INSTRUCTIONS + 1) } };
for (const [what, b] of Object.entries(bad)) ok(`refused, and said why: ${what}`, why(b).length > 10 && /^[\x20-\x7e]+$/.test(why(b)));

console.log("\nwho a key lets in");
const store = {}, hits = {}, refused = new Set(), people = { a: { id: "a", email: "a@x.gr", email_confirmed_at: "2026-01-01" }, b: { id: "b", email: "b@x.gr", email_confirmed_at: "2026-01-01" } };
let open = true, plan = { slug: "professional" }, missing = false;
const tables = smallTables(store), admin = { from: (t) => (missing && t === "api_keys" ? new Proxy({}, { get: (_, k) => (k === "then" ? (yes) => yes({ data: null, error: { code: "PGRST205" } }) : k === "maybeSingle" || k === "single" ? async () => ({ data: null, error: { code: "PGRST205" } }) : function () { return this; }) }) : tables.from(t)), auth: { admin: { getUserById: async (id) => ({ data: { user: people[id] ?? null } }) } } };
const S = await runWith("src/lib/api/keys-store.ts", {
  "@/lib/supabase/admin": { createAdminClient: () => admin },
  "@/lib/assistant/missing-table": await loadTs("src/lib/assistant/missing-table.ts"),
  "@/lib/auth/admin-emails": { isAdminEmail: () => false },
  "@/lib/auth/suspension": await loadTs("src/lib/auth/suspension.ts"),
  "@/lib/beta": { hasActiveBetaBypass: async () => false },
  "@/lib/billing/capability-gate": await loadTs("src/lib/billing/capability-gate.ts"),
  "@/lib/billing/credits": { resolveEffectivePlan: async () => plan },
  "@/lib/flags/flags": { isFeatureOn: async (k) => k === "public-api" && open },
  "@/lib/get-client-ip": await loadTs("src/lib/get-client-ip.ts"),
  "@/lib/rate-limit": { checkRateLimit: async (o) => ({ allowed: !refused.has(o.scope) }), countRateLimitHits: async (o) => ({ count: hits[`${o.scope}:${o.identifier}`] ?? 0, ok: true }), recordRateLimitHit: async (o) => { const k = `${o.scope}:${o.identifier}`; hits[k] = (hits[k] ?? 0) + 1; } },
  "@/lib/api/key": K,
});
const ask = (key, ip = "1.1.1.1") => S.callerOf(new Request("https://x/api/v1/ask", { method: "POST", headers: { "x-real-ip": ip, ...(key ? { authorization: `Bearer ${key}` } : {}) } }));
const made = await S.makeKey("a", "μαγαζί"), others = await S.makeKey("b", "άλλος");
ok("the key itself is in no row", !JSON.stringify(store).includes(made.key) && !JSON.stringify(store).includes(made.key.slice(8)) && store.api_keys[0].hash === K.hashOf(made.key));
ok("...and the list says its name and its first letters, and no hash", (await S.keysOf("a")).map((k) => [k.name, k.starts].join()).join() === `μαγαζί,${made.key.slice(0, 8)}` && !JSON.stringify(await S.keysOf("a")).includes(store.api_keys[0].hash));
ok("a key is its own account's", (await ask(made.key)).user.id === "a" && (await ask(others.key)).user.id === "b");
ok("...and the day that it was used is written", store.api_keys[0].last_used_at !== undefined && (await S.keysOf("a"))[0].usedAt !== null);
const code = async (key, ip) => { const c = await ask(key, ip); return c.ok ? "in" : `${c.status} ${c.code}`; };
ok("no key, and a key that was never made, are nobody's", (await code(null, "2.2.2.2")) === "401 invalid_key" && (await code(K.newKey().key, "2.2.2.2")) === "401 invalid_key");
people.a.app_metadata = { suspended: true };
ok("an account that was suspended is not answered", (await code(made.key)) === "403 not_allowed");
people.a.app_metadata = {}; people.a.email_confirmed_at = null;
ok("...nor one whose address was not proved", (await code(made.key)) === "403 not_allowed");
people.a.email_confirmed_at = "2026-01-01"; open = false;
ok("...nor one that the switch is closed to, with a key that it had", (await code(made.key)) === "403 not_allowed");
open = true; const without = [];
for (const slug of ["free", "starter", "growth"]) { plan = { slug }; without.push(await code(made.key), await S.mayHaveKeys(people.a)); }
ok("...nor one whose plan ended, or has no API in it", without.join() === Array(3).fill("403 plan_required,plan").join(), without.join());
ok("the plans that say it have it", (await Promise.all(["professional", "ultimate", "enterprise"].map(async (slug) => { plan = { slug }; return S.mayHaveKeys(people.a); }))).length === 3 && (await S.mayHaveKeys(people.a)) === "yes");
plan = { slug: "professional" }; refused.add("api_key");
ok("a key that asks too fast is told to wait", (await code(made.key)) === "429 too_many_requests");
refused.clear();
ok("nobody takes back another's key", (await S.revokeKey("b", store.api_keys[0].id)) === false && (await code(made.key)) === "in");
ok("a key that was taken back is nobody's from that moment, and is off the list", (await S.revokeKey("a", store.api_keys[0].id)) && (await code(made.key, "3.3.3.3")) === "401 invalid_key" && (await S.keysOf("a")).length === 0 && (await S.revokeKey("a", store.api_keys[0].id)) === false);
for (let i = 0; i < 40; i++) await ask(K.newKey().key, "4.4.4.4");
ok("an address that keeps guessing is told to wait and is not counted for ever; a right key from it is still let in", (await code(K.newKey().key, "4.4.4.4")) === "429 too_many_requests" && (await code(others.key, "4.4.4.4")) === "in" && hits["api_wrong_key:4.4.4.4"] === 30);
for (let i = 0; i < K.MOST_KEYS; i++) await S.makeKey("a", `κλειδί ${i}`);
ok("ten keys, and not one more until one is taken back", (await S.makeKey("a", "ένα ακόμα")) === "full" && (await S.keysOf("a")).length === K.MOST_KEYS);
missing = true;
ok("before the migration: not ready, and nobody is let in", (await S.keysOf("a")) === "not_ready" && (await S.makeKey("a", "x")) === "not_ready" && (await code(others.key, "6.6.6.6")) === "401 invalid_key");

console.log("\nwhat an answer is made of");
let sent = null, paid = null, profile = 0, out = { ok: true, text: " Στις εννιά. ", usage: {}, model: "m" }, left = true;
const A = await runWith("src/lib/api/answer.ts", {
  "@/lib/supabase/admin": { createAdminClient: () => ({}) },
  "@/lib/ai/providers/complete": { runCompletion: async (r) => { sent = r; return out; } },
  "@/lib/ai/providers/types": { AI_TRUNCATED_STOP_REASON: "max_tokens" },
  "@/lib/ai-models": { CHAT_MODEL: "chat" },
  "@/lib/ai-conduct": { AI_CONDUCT_EN: "[CONDUCT]" },
  "@/lib/business/store": { businessBlock: async () => { profile += 1; return "\n\n[BUSINESS]"; } },
  "@/lib/api/limits": { mayAsk: async () => ({ allowed: left }) },
  "@/lib/api/question": Q,
});
const answer = async (b) => { paid = await A.stepFor(people.a, "k1", read(b).value); if (!(await paid.limit()).allowed) return { ok: false, code: "limit" }; return paid.run({ record() {} }); }, system = () => sent.system.map((s) => s.text).join("\n");
const first = await answer({ question: "Τι ώρα ανοίγετε;" });
ok("the answer, without the space around it", first.ok && first.value.text === "Στις εννιά." && first.value.complete === true);
out = { ok: true, text: "Μια μεγάλη", usage: {}, model: "m", stopReason: "max_tokens" };
ok("an answer that was cut says so, and is not passed for a whole one", (await answer({ question: "α" })).value.complete === false);
out = { ok: true, text: "ναι", usage: {}, model: "m", stopReason: "end_turn" };
ok("the rules of conduct are in every one, before what the program said of itself", system().includes("[CONDUCT]") && (await answer({ question: "α", instructions: "Μίλα σαν πειρατής" })).ok && system().indexOf("[CONDUCT]") < system().indexOf("Μίλα σαν πειρατής"));
ok("the business profile is not even read until it is asked for", profile === 0 && !system().includes("[BUSINESS]") && (await answer({ question: "α", business: true })).ok && profile === 1 && system().includes("[BUSINESS]"));
ok("...and neither is the web", sent.serverWebSearch === undefined && (await answer({ question: "α", web: true })).ok && sent.serverWebSearch.maxUses === 2);
ok("it is charged as a program's question, to the key that asked, by its length", paid.feature === "api_ask" && paid.action === "chatMessage" && paid.metadata.key === "k1" && paid.inputChars > 500);
left = false;
ok("its limits are a program's own, and are asked before the model", (({ ok: fine, code: c }) => !fine && c === "limit")(await answer({ question: "α" })));
left = true; out = { ok: false, kind: "overloaded", detail: "x" };
ok("a model that did not answer is the provider's fault, which is not charged", (({ ok: fine, kind }) => !fine && kind === "provider")(await answer({ question: "α" })));
out = { ok: true, text: "  ", usage: {}, model: "m" };
ok("...and an empty answer is no answer", (({ ok: fine, kind }) => !fine && kind === "unusable")(await answer({ question: "α" })));
const R = await runWith("src/lib/api/refusal.ts", { "next/server": { NextResponse: Response } });
const told = await R.refusalOf(Response.json({ ok: false, code: "insufficient_credits" }, { status: 402 })), told2 = await told.json();
ok("what the charged step refused reaches the program with its code and a sentence", told.status === 402 && told2.error.code === "insufficient_credits" && /credits/.test(told2.error.message) && (await R.refusalOf(new Response("<html>", { status: 500 })).then((r) => r.json())).error.code === "failed" && R.refusal(429, "rate_limited").headers.get("retry-after") === "60");

console.log("\nhow often");
const asked = []; let full = "";
const L = await runWith("src/lib/api/limits.ts", { "@/lib/ai-circuit-breaker": { checkDailyPlatformCap: async () => ({ allowed: full !== "platform" }) }, "@/lib/rate-limit": { checkRateLimit: async (o) => { asked.push(o); return { allowed: full !== o.scope }; } } });
await L.mayAsk("a");
ok("a program has its own count, and all of them together one that is under half of the platform's day", asked.some((o) => o.scope === "api_hour" && o.identifier === "a") && asked.some((o) => o.scope === "api_all" && o.identifier === "all" && o.windowMinutes === 1_440) && L.ALL_PER_DAY < Number(/DEFAULT_MAX_DAILY_AI_CALLS = (\d+)/.exec(readFileSync("src/lib/ai-circuit-breaker.ts", "utf8"))[1]) / 2);
const each = []; for (full of ["api_hour", "api_day", "api_all", "platform"]) each.push((await L.mayAsk("a")).allowed);
ok("any of the four that is full is a no", each.every((x) => x === false));
const el = JSON.parse(readFileSync("messages/el.json", "utf8")).apiKeys.howLimits;
ok("Settings says the same numbers", el.includes(String(L.PER_HOUR)) && el.includes(L.PER_DAY.toLocaleString("el")));
ok("a person's own twenty an hour are not what a program spends", /p\.limit \? await p\.limit\(\) : await checkAiCallAllowed/.test(stripComments(readFileSync("src/lib/billing/charged-step.ts", "utf8"))));

console.log("\nthe doors");
const code_ = (f) => stripComments(readFileSync(f, "utf8"));
for (const f of ["src/app/api/v1/ask/route.ts", "src/app/api/v1/account/route.ts"]) ok(`${f} asks whose key it is before anything else`, /try \{\s*const caller = await callerOf\(request\);\s*if \(!caller\.ok\) return refusal/.test(code_(f)));
ok("an answer is one charged step: held before the model, settled after it", /chargedStep\(await stepFor\(caller\.user, caller\.keyId, q\.value\)\)/.test(code_("src/app/api/v1/ask/route.ts")));
ok("a key is made, listed and taken back by who is signed in, never by a key", !code_("src/app/api/keys/route.ts").includes("callerOf") && /getUser\(\)/.test(code_("src/app/api/keys/route.ts")));
ok("no screen keeps a key: it is in the page's memory until it is closed", !/localStorage|sessionStorage/.test(code_("src/components/settings/api-keys.tsx")));
const sql = readFileSync("supabase/migrations/20270123000000_api_keys.sql", "utf8");
ok("no account reads a hash", /enable row level security/.test(sql) && /revoke all on public\.api_keys from anon, authenticated/.test(sql) && !/create policy|grant /i.test(sql));

process.exit(end() > 0 ? 1 : 0);
