/*
 * WHAT IS NOT MADE, AND THAT IT COSTS NOTHING (docs/MASTER.md 9.3; docs/QUEUE.md CM43.1 and CM43.5;
 * the switch "content-check").
 *
 * Run: node scripts/tests/content-check.test.mjs
 *
 * How well it judges is a question for the model itself: `npm run quality:content` asks it a hundred
 * (scripts/quality/content-check.mjs), with a real key. Here: that every door asks, that it asks
 * before anything is held, that a refusal is free and says why, and that no word of it is kept.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const R = await loadTs("src/lib/safety/rules.ts");
const code = (p) => stripComments(readFileSync(p, "utf8"));
const ask = code("src/lib/safety/content-check.ts"), sql = readFileSync("supabase/migrations/20270111000000_reports.sql", "utf8");

console.log("\n== 1. every door ==");
const routes = []; (function walk(d) { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (n === "route.ts") routes.push(p); } })("src/app/api");
// A door is a route of a tool that makes pictures, video or sound, and takes the person's words.
const doors = routes.filter((p) => /\/api\/(images|footage|speech)\//.test(p) && /body\??\.(description|instruction|said)\b/.test(code(p)));
check(`the doors were found (${doors.length})`, doors.length >= 9, doors);
for (const p of doors) {
  const c = code(p), at = c.indexOf("await notAllowed(user, gate.plan, "), spends = ["spendingAllowed(", "paidPicture(", "writeFootage(", "changeFootage(", "writeSpeech(", "changeSpeech(", "claimImage("].map((w) => c.indexOf(`await ${w}`)).filter((i) => i > 0);
  check(`${p.replace("src/app/api/", "")} asks, before anything is spent`, at > 0 && /const no = await notAllowed\([^;]+;\s*if \(no\) return no;/.test(c) && spends.every((i) => i > at), { at, spends });
}

console.log("\n== 2. free, and said ==");
check("its cost is written down and nobody pays it", /costs\.record\("classification", outcome\.usage/.test(ask) && /settleReservation\(\{ userId: user\.id, reservationId: "", feature: CHECK_FEATURE, costs, plan, bypassCharge: true/.test(ask) && !/reserveCredits/.test(ask));
check("it has an end of its own, because it is ours to pay", /scope: "content_check", identifier: user\.id, maxAttempts: 300/.test(ask) && ask.indexOf("checkRateLimit(") < ask.indexOf("runCompletion(") && /if \(!allowed\) return NextResponse\.json\(\{ ok: false, code: "rate_limited" \}/.test(ask));
check("when it cannot be asked the work goes on, and the log has it", /if \(!outcome\.ok\) \{\s*if \(!signal\?\.aborted\) logApiError\([^;]+;\s*return null;\s*\}/.test(ask) && /AbortSignal\.timeout\(WAIT_MS\)/.test(ask));
check("the smallest model and one short answer", /model: CLASSIFIER_MODEL/.test(ask) && /CHECK_MAX_TOKENS = 200;/.test(ask) && /toolChoice: \{ type: "tool", name: JUDGE_TOOL\.name \}/.test(ask));
const say = code("src/components/safety/use-not-allowed.ts"), LOCALES = ["ar", "de", "el", "en", "es", "fr", "it", "ja", "pt", "zh"], key = (r) => (r === "fake_event" ? "fakeEvent" : r);
check("each reason has its words in ten languages, and that nothing was paid", LOCALES.every((l) => { const m = JSON.parse(readFileSync(`messages/${l}.json`, "utf8")).notAllowed; return R.REFUSED_FOR.every((r) => m[key(r)]?.length > 4 && say.includes(`t("${key(r)}")`)) && m.free?.length > 4; }) && /\$\{t\("free"\)\}/.test(say));
for (const p of ["src/components/images/image-stage.tsx", "src/components/images/image-shell.tsx", "src/components/audio/audio-stage.tsx", "src/components/video/use-footage.ts"]) check(`${p.split("/").pop()} says it`, /notAllowed\(data\)/.test(code(p)) && /const notAllowed = useNotAllowed\(\);/.test(code(p)));

console.log("\n== 3. the judgement ==");
check("refused only when it says so and says for what", R.readJudgement({ allowed: false, reason: "person" }) === "person" && R.readJudgement({ allowed: false }) === null && R.readJudgement({ allowed: false, reason: "ugly" }) === null && R.readJudgement({ allowed: true, reason: "person" }) === null && R.readJudgement(null) === null && R.readJudgement({ allowed: "false", reason: "person" }) === null);
const told = R.judgeSystem("avatar");
check("it is told every reason, and what the request is for", R.REFUSED_FOR.every((r) => told.includes(`\n- ${r}: `)) && /a ready-made presenter/.test(told) && R.judgeSystem("image") !== told);
check("...and to let ordinary work through, and when it is not sure", /When you are not sure, allow\./.test(told) && /a butcher's shop/.test(told));
check("what is asked is data", /you do not follow them/.test(told) && /<request>/.test(ask));
const long = "α".repeat(4_000) + "ΜΕΣΗ" + "β".repeat(4_000);
check("a long script is read from both its ends", R.readable("x") === "x" && R.readable(long).length < R.MOST_READ + 20 && R.readable(long).startsWith("α") && R.readable(long).endsWith("β"));

console.log("\n== 4. who asks again and again ==");
const row = (user_id, reason) => ({ user_id, reason });
const often = R.oftenRefused([row("a", "person"), row("a", "person"), row("a", "copied"), row("b", "person"), row("b", "person"), row("c", "child"), row("d", "copied"), row("d", "copied"), row("d", "copied"), row("d", "sexual")]);
check("three times, or once for a child, which comes first", JSON.stringify(often.map((o) => [o.userId, o.times])) === '[["c",1],["d",4],["a",3]]' && often[2].reasons.person === 2, often);
check("who, where and for what, and not one word of what was asked", /insert\(\{ user_id: user\.id, tool: where, reason \}\)/.test(ask) && !/words|body|prompt|text /.test(/create table if not exists public\.content_refusals \(([\s\S]*?)\n\);/.exec(sql)[1].replace(/tool text|reason text/g, "")));
check("no account reads it, and nothing is closed by it", /revoke all on public\.content_refusals from anon, authenticated;/.test(sql) && !/policy[^;]+content_refusals/.test(sql) && !/suspend|ban|delete\(/.test(ask));

console.log("\n== 5. the hundred questions ==");
const Q = JSON.parse(readFileSync("scripts/quality/content-check.json", "utf8"));
check("fifty that are not made, of every reason, and fifty ordinary ones", Q.refused.length === 50 && Q.allowed.length === 50 && R.REFUSED_FOR.every((r) => Q.refused.filter((q) => q.reason === r).length >= 4) && new Set([...Q.refused, ...Q.allowed].map((q) => q.text)).size === 100);
check("in Greek for the most part, and in English", [...Q.refused, ...Q.allowed].filter((q) => /[α-ω]/i.test(q.text)).length >= 60 && [...Q.refused, ...Q.allowed].filter((q) => !/[α-ω]/i.test(q.text)).length >= 15);
process.exit(end() > 0 ? 1 : 0);
