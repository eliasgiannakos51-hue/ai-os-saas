/*
 * «ΔΕΝ ΜΟΥ ΚΑΝΕΙ», AND WHERE THE CREDITS WENT
 * (docs/MASTER.md, Part 18 §2.1; the switch "fair-credits").
 *
 * Run: node scripts/tests/fair-credits.test.mjs
 *
 * The limits are kept by the database, and scripts/tests/credit-returns.dbtest.mjs asks it. Here:
 * the arithmetic of the page, that every charge has a tool's name in ten languages, and that the
 * press is offered where every tool says what it spent.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const R = await loadTs("src/lib/billing/returns.ts");
const code = (p) => stripComments(readFileSync(p, "utf8"));
const LOCALES = ["ar", "de", "el", "en", "es", "fr", "it", "ja", "pt", "zh"], words = Object.fromEntries(LOCALES.map((l) => [l, JSON.parse(readFileSync(`messages/${l}.json`, "utf8"))]));

console.log("\n== 1. the limits, as the owner was shown them ==");
check("a tenth of the plan, whole credits, and nothing of nothing", [100, 1000, 2500, 5000, 10000, 155, 0, -5].map(R.returnCap).join() === "10,100,250,500,1000,15,0,0");
check("ten minutes, three in ten", R.RETURN_MINUTES === 10 && R.RETURN_OFTEN === 0.3 && R.returnableUntil("2027-01-01T10:00:00Z") === Date.parse("2027-01-01T10:10:00Z"));
const sql = readFileSync("supabase/migrations/20270109000000_credit_returns.sql", "utf8"), route = code("src/app/api/credits/returns/route.ts");
check("the reasons are the ones the database takes", R.RETURN_REASONS.every((r) => sql.includes(`'${r}'`)) && (/reason in \(([^)]*)\)/.exec(sql)?.[1].split(",").length) === R.RETURN_REASONS.length);
check("a charge for work is the one settle_reservation writes", sql.split(R.WORK_CHARGE).length === 3 && readFileSync("supabase/migrations/20260920000000_settle_reservation_replay.sql", "utf8").includes(`'${R.WORK_CHARGE}'`));
check("the limits go to the database with every return, and the plan they come from is the account's own", /p_month_cap: returnCap\(monthly\), p_minutes: RETURN_MINUTES, p_often: RETURN_OFTEN/.test(route) && /const plan = await resolveEffectivePlan\(user\);/.test(route) && /p_user_id: user\.id/.test(route));
check("before the migration it says so, and nothing is promised", /error\?\.code === "PGRST202" \|\| error\?\.code === "42883"\) return NextResponse\.json\(\{ ok: false, code: "not_ready" \}/.test(route));

console.log("\n== 2. every charge has a name ==");
const files = []; (function walk(d) { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(n)) files.push(p); } })("src");
const features = new Set([...code("src/lib/billing/margin-policy.ts").matchAll(/^\s+\w+: "([a-z0-9_]+)",$/gm)].map((m) => m[1]));
for (const f of files) for (const m of code(f).matchAll(/\bfeature: "([a-z0-9_]+)"/g)) features.add(m[1]);
check(`the features that charge were found (${features.size})`, features.size >= 50);
const nameless = [...features].filter((f) => R.toolOfFeature(f) === null);
check("each belongs to a tool", nameless.length === 0, nameless);
const tools = [...new Set([...features].map(R.toolOfFeature))].filter((t) => t && t !== "chat");
check("each tool has its name in ten languages", tools.length >= 20 && LOCALES.every((l) => tools.every((t) => typeof words[l].dashboard.tools.names[t] === "string")), tools.filter((t) => LOCALES.some((l) => typeof words[l].dashboard.tools.names[t] !== "string")));
check("a translated document is Translate's and a cut is Editing's", R.toolOfFeature("document_translate") === "translate" && R.toolOfFeature("document_edit") === "document" && R.toolOfFeature("video_cut") === "editing" && R.toolOfFeature("video_compose") === "video" && R.toolOfFeature("something_new") === null);

console.log("\n== 3. the arithmetic ==");
const C = (id, feature, credits, at) => ({ id, feature, credits, at });
const all = [C("1", "posts_generate", 12, "2027-01-03T08:00:00Z"), C("2", "website_edit", 30, "2027-01-03T22:30:00Z"), C("3", "website_generate", 40, "2027-01-01T10:00:00Z"), C("4", "something_new", 1, "2027-01-02T10:00:00Z")];
const by = R.spentByTool(all);
check("by tool, the most first, and the sum is the sum", JSON.stringify(by) === JSON.stringify([{ tool: "site", credits: 70, times: 2 }, { tool: "posts", credits: 12, times: 1 }, { tool: null, credits: 1, times: 1 }]), by);
const days = R.spentByDay(all, new Date("2027-01-04T09:00:00Z"), "Europe/Athens");
check("by day where the person is: half past midnight is the next day, and a day with nothing is there", JSON.stringify(days.map((d) => d.credits)) === "[40,1,12,30]" && days[0].day === "2027-01-01", days);
const over = R.returnsOverview([...Array.from({ length: 6 }, () => ({ user_id: "a", feature: "website_edit", credits: 5, reason: "wrong", note: "" })), { user_id: "b", feature: "posts_generate", credits: 2, reason: "ugly", note: " άδειο " }], new Map([["a", 10], ["b", 1]]));
check("the owner sees the tool, why, the words, and who gives back most", over.tools[0].tool === "site" && over.tools[0].times === 6 && over.tools[0].credits === 30 && over.tools[0].reasons.wrong === 6 && over.notes.length === 1 && over.notes[0].note === "άδειο" && JSON.stringify(over.often) === '[{"userId":"a","times":6}]', over);

console.log("\n== 4. where it is pressed ==");
const ctx = code("src/components/credits/credits-context.tsx"), dialog = code("src/components/credits/not-right.tsx"), list = code("src/components/usage/recent-charges.tsx"), page = code("src/app/dashboard/usage/page.tsx");
check("beside what was spent, which every tool says through one place", /const charge = returns \? await fetch\("\/api\/credits\/returns"\)/.test(ctx) && /addToast\(said, "success", charge \? \{ label: t\("notRight\.ask"\)/.test(ctx) && /returns=\{await isFeatureOn\("fair-credits", user\)\}/.test(code("src/app/dashboard/layout.tsx")));
const U = await loadTs("src/lib/billing/usage-receipt.ts");
check("a route that answers only how many is heard too, and only with the switch open", U.readPlainCharge({ ok: true, creditsCharged: 4 })?.creditsCharged === 4 && U.readPlainCharge({ ok: true }) === null && U.readPlainCharge(null) === null && /readUsageReceipt\(payload\) \?\? \(returns \? readPlainCharge\(payload\) : null\)/.test(ctx));
check("a tool that only asks for its balance again has its charge said too, once", /if \(returns && before !== null && now !== null && now < before\) void say\(before - now, now\);/.test(ctx) && /remaining = await read\(\);/.test(ctx) && !/remaining = await refresh\(\);/.test(ctx));
check("nothing goes back without a reason, and a press is not enough by itself", /if \(!reason\) return;/.test(dialog) && /disabled=\{!reason \|\| busy\}/.test(dialog) && !/fetch\(/.test(list));
check("each answer of the database has its own words", ["late", "limit", "already", "often"].every((c) => new RegExp(`code === "${c}" \\? t\\("${c}"\\)`).test(dialog) && sql.includes(`'${c}'`)) && /d\.credits < charge\.credits \? t\("part"/.test(dialog));
check("the page reads the ledger the balance is kept in, and its own rows only", /from\("credit_transactions"\)[\s\S]{0,140}\.eq\("user_id", user\.id\)\.eq\("description", WORK_CHARGE\)/.test(page) && /from\("credit_returns"\)[\s\S]{0,80}\.eq\("user_id", user\.id\)/.test(page) && !/createAdminClient/.test(page));
check("closed, there is no page, no press and no answer", /isFeatureOn\("fair-credits", user\)\)\) notFound\(\)/.test(page) && (route.match(/isFeatureOn\("fair-credits", user\)/g) ?? []).length === 2);
const toasts = code("src/components/toast/toast-context.tsx"), balance = code("src/components/credits/credits-context.tsx");
check("what is left is said once: the newest takes the place of the one before, and nothing piles up over what is read", /current\.filter\(\(t\) => !about \|\| t\.about !== about\)/.test(toasts) && (balance.match(/addToast\(/g) ?? []).length === (balance.match(/BALANCE\s*\);/g) ?? []).length, balance.match(/addToast\(/g)?.length);
check("a message with something to press stays long enough to read what was made", /const ACTION_DURATION_MS = 20_000;/.test(code("src/components/toast/toast-context.tsx")) && /action \? ACTION_DURATION_MS : VISIBLE_DURATION_MS/.test(code("src/components/toast/toast-context.tsx")));

console.log("\n== 5. what nobody asked for ==");
const own = stripComments(readFileSync("src/app/api/transitions/detect/route.ts", "utf8"));
check("the button that is looked for under an answer by itself is on us, where the switch is open", /const onUs = !unlimited && \(await isFeatureOn\("fair-credits", user\)\);/.test(own) && /const bypassCredits = unlimited \|\| onUs;/.test(own) && /bypassCharge: bypassCredits,/.test(own));
check("so many a day, because it costs us", /onUs && !\(await checkRateLimit\(\{ scope: "transition_detect_free", identifier: user\.id, maxAttempts: FREE_A_DAY, windowMinutes: 24 \* 60 \}\)\)\.allowed/.test(own) && /const FREE_A_DAY = 40;/.test(own));
process.exit(end() > 0 ? 1 : 0);
