// SITE'S LAST PIECES ON ITS APPROVED SCREEN: how it moves (src/lib/website-builder/site-motion.ts),
// the look-over before it is published (src/lib/website-builder/site-check.ts), and the link that
// shows it before it is (src/lib/publishing/preview-link.ts, whose signing runs in
// scripts/tests/site-stage.prodtest.mjs: this loader takes no "server-only").
//
// Run: node scripts/tests/site-stage.test.mjs
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const M = await loadTs("src/lib/website-builder/site-motion.ts");
const C = await loadTs("src/lib/website-builder/site-check.ts");
const code = (file) => readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"])\/\/.*$/gm, "$1");

const PAGE = `<!DOCTYPE html><html lang="el"><head><title>Φούρνος</title></head><body class="x"><header class="top">Α</header><main><section id="hero" data-x="a>b"><h1>Ζεστό ψωμί</h1></section><section><h2>Ώρες</h2></section></main><footer>Τ</footer></body></html>`;
const marks = (html) => [...html.matchAll(/data-ionexa-motion="(\w+)"/g)].filter((m) => html.lastIndexOf("<style", m.index) <= html.lastIndexOf("</style>", m.index)).map((m) => m[1]);

console.log("\nhow it moves");
{
  const all = M.withMotion(PAGE, "slideUp");
  ok("the whole site: every part carries it, one style says how", marks(all).join() === "slideUp,slideUp,slideUp,slideUp" && (all.match(/<style id="ionexa-motion">/g) ?? []).length === 1 && all.indexOf("<style") < all.indexOf("</head>"), marks(all));
  ok("the page itself is otherwise as it was", M.withMotion(all, "none") === PAGE, M.withMotion(all, "none"));
  const one = M.withMotion(PAGE, "typewriter", 1);
  ok("one part alone, the one that was pressed", M.motionsOf(one).join() === "none,typewriter,none,none" && one.includes('<section data-ionexa-motion="typewriter" id="hero" data-x="a>b">'), one);
  const two = M.withMotion(one, "glass", 2);
  ok("two ways on one page, each with its own rules and nobody else's", M.motionsOf(two).join() === "none,typewriter,glass,none" && /ionexa-type/.test(two) && /backdrop-filter/.test(two) && !/ionexa-sheen|ionexa-up/.test(two));
  ok("changed again it is changed, not added to", M.motionsOf(M.withMotion(two, "softFade", 1)).join() === "none,softFade,glass,none" && !/ionexa-type/.test(M.withMotion(two, "softFade", 1)) && M.withMotion(two, "glass", 2) === two);
  ok("who asked for less movement gets none of it", M.SITE_MOTIONS.filter((w) => w !== "none").every((w) => /<style id="ionexa-motion">@media \(prefers-reduced-motion:no-preference\)\{.*\}<\/style>/s.test(M.withMotion(PAGE, w))));
  ok("braces close, so the page's own styles go on working", M.SITE_MOTIONS.every((w) => { const css = /<style id="ionexa-motion">([\s\S]*?)<\/style>/.exec(M.withMotion(PAGE, w))?.[1] ?? ""; return css.split("{").length === css.split("}").length; }));
  ok("a page with no head, and a page of nothing, are left whole", M.withMotion("<body><section>α</section></body>", "softFade").startsWith("<body><style") && M.withMotion("", "softFade") === "");
  ok("no script is ever written", !/<script/i.test(M.SITE_MOTIONS.map((w) => M.withMotion(PAGE, w)).join("")));
  ok("only the seven and «none»", M.isSiteMotion("parallax") && !M.isSiteMotion("toString") && !M.isSiteMotion(3));
}

console.log("\nlooked over");
{
  const answer = { ionexaCheck: true, token: "t", seen: [{ kind: "contrast", count: 3, sample: "  Ώρες \n λειτουργίας " }, { kind: "sideways", count: 0 }, { kind: "made-up", count: 2 }, null] };
  const phone = C.readCheck(answer, "t");
  ok("only this look's own answer, and only what it knows to look for", phone.length === 1 && phone[0].sample === "Ώρες λειτουργίας" && C.readCheck(answer, "other") === null && C.readCheck("x", "t") === null, phone);
  const both = C.together([{ kind: "contrast", count: 3, sample: "Ώρες" }, { kind: "sideways", count: 1, sample: "Τιμοκατάλογος" }], [{ kind: "contrast", count: 5, sample: "x" }], 2_600_000);
  ok("the same thing on both is said once, and where", both.map((f) => `${f.kind}:${f.where}:${f.count}`).join() === "sideways:phone:1,contrast:both:5,heavy:both:2.6", both);
  ok("nothing found is nothing said", C.together([], [], 40_000).length === 0);
  const words = C.repairWords(both);
  ok("what is asked names each of them, and nothing more", /390px/.test(words) && words.includes("Τιμοκατάλογος") && /4\.5 to 1/.test(words) && /change nothing else/.test(words) && !/link\(s\)/.test(words), words);
  const watched = C.watchedPage(PAGE, "t");
  ok("the eye stands first, the page whole behind it", watched.startsWith("<!DOCTYPE html><script>") && watched.endsWith(PAGE.slice("<!DOCTYPE html>".length)));
  ok("the eye is a script that runs", (() => { try { new Function(C.checkScript("t").replace(/^<script>|<\/script>$/g, "")); return true; } catch (e) { return String(e); } })() === true);
  ok("in a frame with no door to this origin", C.CHECK_SANDBOX === "allow-scripts" && /setAttribute\("sandbox", CHECK_SANDBOX\)/.test(code("src/components/website-builder/use-site-check.ts")));
}

console.log("\nthe doors");
{
  const motion = code("src/app/api/websites/[id]/motion/route.ts"), link = code("src/app/api/websites/[id]/preview-link/route.ts"), serve = code("src/app/preview/[token]/[[...page]]/route.ts"), token = code("src/lib/publishing/preview-link.ts"), shell = code("src/components/website-builder/website-shell.tsx");
  ok("both behind the switch, and the site is read as the caller's own", [motion, link].every((r) => /isFeatureOn\("site-stage", user\)/.test(r) && /from\("user_websites"\)\.select\([^)]*\)\.eq\("id", id\)\.eq\("user_id", user\.id\)/.test(r)));
  ok("how it moves costs nothing, keeps a version, and waits its turn", !/reserve|runCompletion|chargeCredits/.test(motion) && /from\("website_versions"\)\.insert/.test(motion) && /editing_started_at\.is\.null/.test(motion));
  ok("a link is signed, lasts seven days, and is compared in constant time", /createHmac\("sha256"/.test(token) && /timingSafeEqual/.test(token) && /PREVIEW_DAYS = 7/.test(token) && /readUInt32BE\(16\) \* 1000 <= now/.test(token));
  ok("no session is read to show it, and it is scanned like a published page", !/auth\.getUser|supabase\/server/.test(serve) && /stripDisallowedExternalScripts\(wanted\)/.test(serve) && /scanWebsiteHtmlForSecurityIssues\([^)]*\)?[\s\S]{0,60}\.length > 0\) return gone\(\)/.test(serve));
  ok("with the published page's own seal, kept by no cache and by no search engine", /\.\.\.publishedSiteHeaders\(\), "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow"/.test(serve) && /"\/preview"/.test(code("src/app/robots.ts")));
  ok("the app's own looser headers are kept off it (two sources for one header: the weaker wins)", /source: "\/\(\(\?!s\/\|a\/\|preview\/\)\.\*\)"/.test(readFileSync("next.config.mjs", "utf8")));
  ok("the whole page is what is put right, not the part that happens to be chosen", /void change\(repairWords\(found\), true\)/.test(shell) && /const part = wholePage \? null : chosen;/.test(shell));
  ok("off: Site as before", /\{stage && !liveUrl/.test(shell) && /panel: stage \? <MotionList value=/.test(shell) && /: <MotionList \/>/.test(shell) && /useSiteCheck\(stage && /.test(shell));
}
process.exit(end() > 0 ? 1 : 0);
