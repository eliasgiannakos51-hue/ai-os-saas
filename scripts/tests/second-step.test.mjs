#!/usr/bin/env node
/*
 * A SECOND CODE AT THE SIGN-IN (docs/QUEUE.md SA3; docs/SECURITY-REPORT.md ΑΣ2-1.1; the switch "second-step").
 *
 * Run: node scripts/tests/second-step.test.mjs
 *
 * Two ways to fail, and both are run here: somebody gets in with the password alone, and its owner is locked out. The route is run as it is over an account that is made for it;
 * that the database refuses too is asked of a real one in second-step.dbtest.mjs, and the whole way in of a browser in second-step.prodtest.mjs.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { loadTsLinked } from "./load-ts.mjs";
import { runWith, smallTables } from "./lib/run-with.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const S = await loadTsLinked("src/lib/auth/second-step.ts"), R = await loadTsLinked("src/lib/auth/recovery-codes.ts"), code = (f) => stripComments(readFileSync(f, "utf8"));
const token = (aal) => `h.${Buffer.from(JSON.stringify({ sub: "é", aal })).toString("base64url")}.s`;
const on = { factors: [{ id: "f0", status: "unverified" }, { id: "f1", status: "verified" }] }, off = { factors: [{ id: "f0", status: "unverified" }] };

console.log("\nwhen it is asked");
ok("of whoever has it on, with the password alone", S.needsSecondStep(on, token("aal1")) && !S.needsSecondStep(on, token("aal2")));
ok("of nobody else: one that was begun and never confirmed is not on", !S.needsSecondStep(off, token("aal1")) && !S.needsSecondStep({}, token("aal1")) && !S.needsSecondStep(null, null) && !S.needsSecondStep({ factors: null }, token("aal1")));
ok("a token that says nothing, or cannot be read, is not a code that was given", ["", null, "x", "a.b.c", token(undefined), token(2)].every((t) => S.needsSecondStep(on, t)));
ok("before it only the code itself and the sign-in answer", ["/second-step", "/api/account/second-step", "/api/auth/login", "/auth/callback"].every(S.beforeTheCode) && ["/dashboard", "/api/chat", "/api/account/export", "/second-steps", "/api/account/second-step/x", "/onboarding", "/api/authority"].every((p) => !S.beforeTheCode(p)));
const proxy = code("src/proxy.ts"), gate = proxy.slice(proxy.indexOf("if (user && secondFactor(user))"), proxy.indexOf("if (user && isDashboardRoute)"));
ok("every route is refused by name, and every page of the app goes to the code", /if \(needsSecondStep\(user, data\.session\?\.access_token\) && !beforeTheCode\(path\)\)/.test(gate) && /path\.startsWith\("\/api\/"\)[\s\S]{0,140}code: "second_step_needed" \}, \{ status: 403 \}/.test(gate) && /isDashboardRoute \|\| isAuthRoute \|\| path\.startsWith\("\/onboarding"\)/.test(gate));
ok("...before anything of the account is read", proxy.indexOf("if (user && secondFactor(user))") > 0 && proxy.indexOf("if (user && secondFactor(user))") < proxy.indexOf('.from("user_onboarding")'));
ok("the six digits, however they were typed", S.readCode("123 456") === "123456" && S.readCode("123-456") === "123456" && ["12345", "1234567", "12a456", "", null, 123456, "\u0661\u0662\u0663\u0664\u0665\u0666"].every((c) => S.readCode(c) === null));

console.log("\nthe codes for a lost phone");
const ten = R.newRecoveryCodes();
ok("ten, all different, of sixteen letters that are not taken for others", ten.length === 10 && new Set(ten).size === 10 && ten.every((c) => /^[A-HJ-NP-Z2-9]{4}(-[A-HJ-NP-Z2-9]{4}){3}$/.test(c)));
ok("as they were typed: in small letters, with spaces", R.readRecovery(ten[0].toLowerCase().replace(/-/g, " ")) === ten[0].replace(/-/g, "") && R.readRecovery("ABCD") === null && R.readRecovery(`${ten[0]}A`) === null && R.readRecovery("0000-0000-0000-0000") === null && R.readRecovery(null) === null);
ok("what is kept of one says nothing, and is another for another person", R.hashRecovery("a", ten[0]) === R.hashRecovery("a", ten[0].replace(/-/g, "")) && R.hashRecovery("a", ten[0]) !== R.hashRecovery("b", ten[0]) && R.hashRecovery("a", ten[0]) !== createHash("sha256").update(ten[0]).digest("hex") && /^[0-9a-f]{64}$/.test(R.hashRecovery("a", ten[0])));

console.log("\nthe route");
const store = { recovery_codes: [] }, small = smallTables(store);
let who, aal, open = true, allowed = true, steps = [], good = "111111", limits = [];
const fresh = (factors = [], level = "aal1") => { who = { id: "a", email: "a@x.gr", factors: structuredClone(factors) }; aal = level; steps = []; };
const supabase = { auth: {
  getUser: async () => ({ data: { user: who } }), getSession: async () => ({ data: { session: { access_token: token(aal) } } }), refreshSession: async () => (steps.push("refresh"), {}),
  mfa: {
    enroll: async () => { steps.push("enroll"); who.factors.push({ id: "new", status: "unverified" }); return { data: { id: "new", totp: { qr_code: "data:image/svg+xml,x", secret: "SECRET" } }, error: null }; },
    unenroll: async ({ factorId }) => { steps.push(`unenroll ${factorId}`); who.factors = who.factors.filter((f) => f.id !== factorId); return { error: null }; },
    challengeAndVerify: async ({ factorId, code: c }) => { steps.push(`verify ${factorId}`); if (c !== good) return { error: { code: "mfa_verification_failed" } }; who.factors.find((f) => f.id === factorId).status = "verified"; aal = "aal2"; return { data: {}, error: null }; },
  },
} };
const admin = { from: small.from, rpc: async (_, p) => { const row = store.recovery_codes.find((r) => r.user_id === p.p_user && r.hash === p.p_hash && !r.used_at); if (row) row.used_at = "now"; return { data: Boolean(row), error: null }; }, auth: { admin: { mfa: { deleteFactor: async ({ id, userId }) => { steps.push(`delete ${id} of ${userId}`); who.factors = who.factors.filter((f) => f.id !== id); return { error: null }; } } } } };
const route = await runWith("src/app/api/account/second-step/route.ts", {
  "next/server": { NextResponse: { json: (b, o) => ({ body: b, status: o?.status ?? 200 }) } }, "@/lib/supabase/server": { createClient: async () => supabase }, "@/lib/supabase/admin": { createAdminClient: () => admin },
  "@/lib/auth/recovery-codes": R, "@/lib/auth/second-step": S, "@/lib/flags/flags": { isFeatureOn: async (k) => k === "second-step" && open }, "@/lib/health/classify": await loadTsLinked("src/lib/health/classify.ts"),
  "@/lib/log-error": { logApiError: (...a) => steps.push(`log ${a[2]?.stage}`) }, "@/lib/rate-limit": { checkRateLimit: async (o) => (limits.push(o), { allowed }) }, "@/lib/security/cross-site": { requireJsonBody: () => false },
});
const post = (body) => route.POST({ json: async () => body });
fresh(); let r = await post({ do: "begin" });
ok("begun: a picture and letters for the app, and nothing is on yet", r.body.ok && r.body.secret === "SECRET" && r.body.factorId === "new" && !S.secondFactor(who));
r = await post({ do: "confirm", factorId: "new", code: "000000" });
ok("the wrong digits do not turn it on", r.status === 400 && !S.secondFactor(who));
r = await post({ do: "confirm", factorId: "new", code: good });
ok("the right ones do, with ten codes that are shown once and kept as hashes", r.body.codes.length === 10 && S.secondFactor(who) === "new" && store.recovery_codes.length === 10 && !JSON.stringify(store.recovery_codes).includes(r.body.codes[0]) && store.recovery_codes[0].hash === R.hashRecovery("a", r.body.codes[0]));
const codes = r.body.codes;
fresh([{ id: "old", status: "unverified" }]); await post({ do: "begin" }); ok("one that was begun before and left goes first", steps[0] === "unenroll old" && steps[1] === "enroll");
fresh([{ id: "f1", status: "verified" }]); ok("it is not begun twice", (await post({ do: "begin" })).status === 409 && steps.length === 0);
fresh([{ id: "f1", status: "verified" }]); ok("...nor confirmed over the one that is on, or for another's", (await post({ do: "confirm", factorId: "new", code: good })).status === 400 && (fresh(), await post({ do: "confirm", factorId: "zz", code: good })).status === 400);
open = false; fresh(); ok("the switch says who may turn it on", (await post({ do: "begin" })).status === 404);
fresh([{ id: "f1", status: "verified" }]); ok("...and not who is asked: whoever has it still comes in, and still turns it off", (await post({ do: "enter", code: good })).body.ok && (await post({ do: "off", code: good })).body.ok && !S.secondFactor(who)); open = true;
fresh([{ id: "f1", status: "verified" }]); ok("the wrong digits at the sign-in are wrong", (await post({ do: "enter", code: "222222" })).status === 400 && aal === "aal1" && (await post({ do: "enter", code: "" })).status === 400);
ok("...and the right ones are in", (await post({ do: "enter", code: good })).body.ok && aal === "aal2");
fresh([{ id: "f1", status: "verified" }]); store.recovery_codes = codes.map((c) => ({ user_id: "a", hash: R.hashRecovery("a", c) }));
ok("with the password alone it is not turned off and no new codes are made", (await post({ do: "off", code: good })).status === 403 && (await post({ do: "codes", code: good })).status === 403 && S.secondFactor(who) === "f1" && store.recovery_codes.length === 10);
ok("a recovery code that is not one is wrong", (await post({ do: "recover", code: "ABCD-EFGH-JKLM-NPQR" })).status === 400 && (await post({ do: "recover", code: good })).status === 400 && S.secondFactor(who) === "f1");
r = await post({ do: "recover", code: codes[3] });
ok("a right one turns the second code off, by the account's own id, and nobody is locked out", r.body.ok && r.body.off === true && S.secondFactor(who) === null && steps.includes("delete f1 of a") && store.recovery_codes.length === 0);
fresh([{ id: "f1", status: "verified" }]); store.recovery_codes = [{ user_id: "a", hash: R.hashRecovery("a", codes[3]), used_at: "then" }]; ok("one that was used is used", (await post({ do: "recover", code: codes[3] })).status === 400);
limits = []; ok("tries have an end, and those with a recovery code a nearer one", (await post({ do: "recover", code: codes[0] })).status === 400 && (allowed = false, await post({ do: "enter", code: good })).status === 429 && limits.splice(-1).length === 1 && limits.at(-1).scope === "second_step_recover" && limits.at(-1).maxAttempts < limits.at(-2).maxAttempts && limits.at(-1).identifier === "a"); allowed = true;
who = null; ok("nobody without a session", (await post({ do: "enter", code: good })).status === 401 && (await route.GET()).status === 401);
fresh([{ id: "f1", status: "verified" }]); store.recovery_codes = codes.slice(0, 7).map((c) => ({ user_id: "a", hash: c, used_at: null })); const g = await route.GET();
ok("Settings says that it is on and how many codes are left, and nothing of them", g.body.on === true && g.body.left === 7 && !JSON.stringify(g.body).includes(codes[0]));
const src = code("src/app/api/account/second-step/route.ts");
ok("no code and no secret goes to a log", !/logApiError\([^)]*(?:body|code\b|secret|codes)/.test(src));

console.log("\naround it");
const reset = code("src/app/reset-password/reset-password-form.tsx");
ok("a forgotten password is written again after the code, and finds its way back", (reset.match(/await welcome\(\);/g) ?? []).length === 4 && /data\.nextLevel === "aal2" && data\.currentLevel !== "aal2"\) return window\.location\.assign/.test(reset) && S.RESET_PAGE === "/reset-password?again=1" && /asked === RESET_PAGE/.test(code("src/app/second-step/page.tsx")));
ok("where it goes after is one of ours and not what an address says", /: \(backTo\(asked\) \?\? "\/dashboard\/overview"\)/.test(code("src/app/second-step/page.tsx")));
ok("Settings shows it to whoever has it, whatever the switch says", /\(await isFeatureOn\("second-step", user\)\) \|\| secondFactor\(user\) \? <SecondStep \/>/.test(code("src/app/dashboard/settings/page.tsx")));
const sql = readFileSync("supabase/migrations/20270127000000_second_step.sql", "utf8");
ok("the database asks it before every request, and of every file", /alter role authenticator set pgrst\.db_pre_request = 'guard\.second_step_gate'/.test(sql) && /on storage\.objects as restrictive for all to authenticated/.test(sql));
ok("the way out of a phone and codes that are both lost is written for the owner", /delete from auth\.mfa_factors where user_id/.test(sql) && /auth\.mfa_factors/.test(readFileSync("docs/OWNER.md", "utf8")));

process.exit(end() > 0 ? 1 : 0);
