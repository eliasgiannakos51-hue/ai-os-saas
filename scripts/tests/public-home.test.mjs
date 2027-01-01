/*
 * THE FRONT PAGE SAYS WHAT IS TRUE, AND WHAT IS ASKED THERE IS NOT LOST (docs/QUEUE.md PS1; the
 * switch "public-home"). The walk is scripts/tests/public-home.prodtest.mjs.
 *
 * Run: node scripts/tests/public-home.test.mjs
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const bare = (p) => readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const A = await loadTs("src/lib/landing/first-ask.ts"), P = await loadTs("src/lib/billing/plans.ts");
const LOCALES = ["ar", "de", "el", "en", "es", "fr", "it", "ja", "pt", "zh"], words = Object.fromEntries(LOCALES.map((l) => [l, JSON.parse(readFileSync(`messages/${l}.json`, "utf8")).landing.home]));
const leaves = (o) => Object.values(o).flatMap((v) => (typeof v === "string" ? [v] : leaves(v))), page = bare("src/components/landing/public-home.tsx"), home = bare("src/app/page.tsx");

console.log("== 1. what is asked before there is an account ==");
const box = new Map(); globalThis.localStorage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => void box.set(k, v), removeItem: (k) => void box.delete(k) };
const DAY = 86_400_000, now = 1_800_000_000_000;
check("the address carries the words, and no words is the plain sign-up", A.signupHref("  site για\n τον φούρνο & άλλα ") === `/signup?ask=${encodeURIComponent("site για τον φούρνο & άλλα")}` && A.signupHref("   ") === "/signup" && A.cleanAsk("α".repeat(900)).length === 300 && A.cleanAsk(5) === "");
A.keepAsk("φτιάξε site", now);
check("it waits through the confirmation and the welcome, and is taken once", A.keptAsk(now + DAY) === "φτιάξε site" && A.afterWelcome(now + DAY) === `/dashboard/chat?ask=${encodeURIComponent("φτιάξε site")}` && A.afterWelcome(now + DAY) === "/dashboard/overview");
A.keepAsk("παλιό", now);
check("after a week it is not anybody's", A.keptAsk(now + 8 * DAY) === "" && A.afterWelcome(now + 8 * DAY) === "/dashboard/overview");
box.set("ionexa.firstAsk", "{όχι"); const broken = A.afterWelcome(now);
delete globalThis.localStorage;
check("a browser that keeps nothing, or something else, goes home", broken === "/dashboard/overview" && A.afterWelcome(now) === "/dashboard/overview" && A.keptAsk(now) === "" && A.keepAsk("x", now) === undefined);
const welcome = [bare("src/components/onboarding/onboarding-flow.tsx"), bare("src/components/onboarding/first-task.tsx")], signup = bare("src/app/signup/signup-flow.tsx");
check("the sign-up shows it and keeps it, and every way out of the welcome asks for it", /setAsk\(askParam\); keepAsk\(askParam\);/.test(signup) && /buildIntent", \{ text: ask \}/.test(signup) && welcome.every((w) => !/push\("\/dashboard\/overview"\)/.test(w)) && welcome[0].split("router.push(afterWelcome())").length === 3 && welcome[1].split("router.push(afterWelcome())").length === 2);
check("nothing is sent by an address: it fills a field", !/armSendOnArrival/.test(signup + bare("src/lib/landing/first-ask.ts") + bare("src/components/landing/build-field.tsx")) && /forgetAsk\(\);\s*armSendOnArrival\(href\);/.test(welcome[1]));

console.log("\n== 2. what it says ==");
const claims = /[★⭐]|\b(trusted by|customers? love|testimonial|award|#1|best[- ]in)\b|κριτικ|εμπιστεύονται|χρήστες μας|βραβε|νούμερο ένα|vertrauen uns|nos clients|nuestros clientes|nostri clienti|nossos clientes|عملاؤنا|お客様の声|客户评价/i;
check("no review, no award, no number of users, in any language", LOCALES.every((l) => leaves(words[l]).length > 30 && leaves(words[l]).every((w) => !claims.test(w))), LOCALES.flatMap((l) => leaves(words[l]).filter((w) => claims.test(w))));
const numbers = LOCALES.flatMap((l) => Object.entries(words[l]).filter(([k]) => k !== "example2").flatMap(([, v]) => (typeof v === "string" ? [v] : leaves(v))).filter((w) => /\d/.test(w)).map((w) => `${l}: ${w}`));
check("and no number that is not read from somewhere", numbers.length === 0, numbers);
check("the free credits are the plan's own", /credits: getPlan\("free"\)\?\.monthlyCredits/.test(page) && P.getPlan("free").monthlyCredits > 0 && LOCALES.every((l) => words[l].freeBody.includes("{credits}")));
check("what needs a plan is said beside «free»", P.getPlan("free").capabilities.aiMemory === false && P.getPlan("free").capabilities.websiteBuilder === false && /πλάνο/.test(words.el.freeBody) && /plan/.test(words.en.freeBody));

console.log("\n== 3. what it shows ==");
const ids = [...page.matchAll(/\{ id: "(\w+)", title: t\("(\w+)\.title"\), body: t\("(\w+)\.body"\) \}/g)], files = readdirSync("public/marketing/tools");
check("six tools, each with its own picture and its own words", ids.length === 6 && ids.every(([, a, b, c]) => a === b && b === c && files.includes(`${a}.webp`) && LOCALES.every((l) => words[l][a].title && words[l][a].body.length > 15)) && files.length === 6, [ids.map((m) => m[1]), files]);
const size = (f) => { const b = readFileSync(`public/marketing/tools/${f}`); const at = b.indexOf("VP8 "); return [b.readUInt16LE(at + 14) & 0x3fff, b.readUInt16LE(at + 16) & 0x3fff]; };
check("the pictures are the size the page leaves for them, and light", files.every((f) => { const [w, h] = size(f); return w === 1120 && h === 700 && statSync(`public/marketing/tools/${f}`).size < 70_000; }) && /SHOT_SIZE = \{ width: 1120, height: 700 \}/.test(page), files.map(size));
check("each says that it is an example, and they say where they came from", /<h3[^>]*>\{title\}<\/h3>\s*<span[^>]*>\{t\("sample"\)\}<\/span>/.test(page) && /site-stage/.test(readFileSync("scripts/generate-home-shots.mjs", "utf8")));
check("one thing to press is filled: the field's own", (page.match(/bg-button|cta-amber/g) ?? []).length === 0 && (bare("src/components/landing/build-field.tsx").match(/bg-button\b/g) ?? []).length === 1);
check("whoever has no account sees it only when it is open to everyone", /if \(await isFeatureOn\("public-home", data\.user\)\) return <PublicHome \/>;/.test(home) && home.indexOf("<PublicHome") < home.indexOf('getTranslations("landing")', home.indexOf("export default")));
process.exit(end() > 0 ? 1 : 0);
