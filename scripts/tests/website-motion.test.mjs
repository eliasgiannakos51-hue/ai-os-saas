// Scroll motion on generated sites (lib/website-motion.ts, 2026-12-09):
// the model marks elements with data attributes, IONEXA adds one tested
// runtime. This gate holds the three things that runtime promises —
// nothing hidden unless motion will run, "reduce motion" honoured, the
// page's own timing wins — and that both the generate and the edit route
// add it. When Chrome is on the machine it also LOADS a page and scrolls it.
//
// Run: node scripts/tests/website-motion.test.mjs
import { readFileSync, existsSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";

let pass = 0;
let fail = 0;
let skipped = 0;
function check(name, ok, detail = "") {
  if (ok) { pass++; console.log(`  PASS  ${name}`); }
  else { fail++; console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ""}`); }
}

const { injectMotionRuntime, usesMotion } = await loadTs("src/lib/website-motion.ts");

const page = `<!DOCTYPE html><html lang="el"><head><meta name="viewport" content="width=device-width"><style>:root{--ix-dur:200ms;--ix-dist:10px;--ix-ease:ease;--ix-stagger:40ms}body{margin:0}section{height:900px}header{position:sticky;top:0;padding:30px}.ix-scrolled{padding:8px}</style></head><body>
<div data-scroll-progress></div><header data-header-shrink>H</header>
<section><h1 data-reveal="words">Καλώς ήρθατε στο φούρνο</h1><p data-count-up>+250</p></section>
<section data-reveal="up" id="s2">Δεύτερο</section>
<ul data-reveal-stagger="fade" id="list"><li>a</li><li>b</li><li>c</li></ul>
<div style="height:600px;overflow:hidden"><img data-parallax="0.2" id="px" alt="" style="height:720px;width:100%;background:#999"></div>
<section data-reveal="start" id="s3">Τρίτο</section></body></html>`;
const plain = `<!DOCTYPE html><html><head><title>x</title></head><body><section>Static, and says data-reveal only in prose.</section></body></html>`;

console.log("== 1. what is added, and where ==");
const html = injectMotionRuntime(page);
check("a page that uses the attributes gets the runtime", html.includes('id="ix-motion-css"') && html.includes('id="ix-motion-head"') && html.includes('id="ix-motion-js"'));
check("the deciding script is in <head>, before the first paint", html.indexOf('id="ix-motion-head"') < html.indexOf("</head>"));
check("the runtime is the last thing in <body>", html.indexOf('id="ix-motion-js"') > html.indexOf('id="s3"') && html.indexOf('id="ix-motion-js"') < html.indexOf("</body>"));
check("a second pass changes nothing (idempotent)", injectMotionRuntime(html) === html);
check("a page with no attribute gets nothing", injectMotionRuntime(plain) === plain && !usesMotion(plain));
check("a page whose attributes were removed loses our blocks", !injectMotionRuntime(html.replace(/ data-[a-z-]+(="[^"]*")?/g, "")).includes("ix-motion"));
check("no <script src> — a downloaded site keeps working", !/<script[^>]*\bsrc=/.test(html));

console.log("\n== 2. what the CSS promises ==");
const css = html.slice(html.indexOf('<style id="ix-motion-css">'), html.indexOf("</style>", html.indexOf('<style id="ix-motion-css">')));
const hiding = css.match(/[^}]*opacity:0[^}]*\}/g) ?? [];
check("every rule that hides something is under .ix-motion", hiding.length > 0 && hiding.every((r) => /\.ix-motion/.test(r)), hiding.join(" | "));
check("and inside prefers-reduced-motion: no-preference", /@media \(prefers-reduced-motion:no-preference\)\{[\s\S]*\.ix-motion \[data-reveal\]\{opacity:0/.test(css));
check("our timing is a default the page's :root overrides (:where)", /:where\(:root\)\{--ix-dur/.test(css));
check("start/end mirror under dir=rtl", /\[dir="rtl"\] \[data-reveal="start"\]/.test(css));

console.log("\n== 3. both routes add it ==");
const gen = readFileSync("src/app/api/websites/generate/process/route.ts", "utf8");
const edit = readFileSync("src/app/api/websites/edit/route.ts", "utf8");
check("generate: every document, before the script strip", /cleaned\[i\] = injectMotionRuntime\(cleaned\[i\]\);\s*const stripped = cleaned\.map\(\(doc\) => stripDisallowedExternalScripts/.test(gen));
check("edit: every edit, before the script strip", /updatedHtml = injectMotionRuntime\(updatedHtml\);\s*updatedHtml = stripDisallowedExternalScripts/.test(edit));
const builder = readFileSync("src/lib/website-builder.ts", "utf8");
check("the prompt no longer asks the model for a motion script", !/IntersectionObserver/.test(builder) && /you write NO JavaScript for it/.test(builder));

// The cinematic enhancement (lib/cinematic/enhance-3d.ts) used to carry a
// reveal of its own that hid every section with no fallback; it now marks
// sections for the shared runtime instead.
const { enhance3D } = await loadTs("src/lib/cinematic/enhance-3d.ts");
const enhanced = injectMotionRuntime(enhance3D(`<!DOCTYPE html><html><head></head><body><section class="a">x</section><section data-reveal="clip">y</section></body></html>`));
check("cinematic: sections are marked for the shared runtime", /<section class="a" data-reveal="up">/.test(enhanced) && /<section data-reveal="clip">/.test(enhanced) && enhanced.includes('id="ix-motion-js"'));
check("cinematic: no reveal of its own that hides without a fallback", !/ix-reveal|ix-visible/.test(enhanced));

console.log("\n== 4. in a real browser ==");
const chrome = ["/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => existsSync(p));
let pw = null;
try { pw = await import("playwright"); } catch { /* not installed */ }
if (!chrome || !pw) {
  skipped++;
  console.log("  SKIPPED  no Chrome/Playwright here — the checks above still hold the code");
} else {
  const b = await pw.chromium.launch({ executablePath: chrome });
  const visit = async (opts, fn) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, ...opts });
    const p = await ctx.newPage();
    const errors = [];
    p.on("pageerror", (e) => errors.push(String(e)));
    await p.setContent(opts.html ?? html);
    await fn(p);
    await ctx.close();
    return errors;
  };
  const opacity = (p, sel) => p.$eval(sel, (el) => getComputedStyle(el).opacity);
  const errs = await visit({}, async (p) => {
    await p.waitForTimeout(400);
    check("motion on: below the fold starts hidden", (await opacity(p, "#s2")) === "0");
    check("the headline is split into words, its text kept for readers", (await p.$$eval("h1 .ix-w", (e) => e.length)) === 4 && (await p.$eval("h1", (e) => e.getAttribute("aria-label"))) === "Καλώς ήρθατε στο φούρνο");
    await p.waitForTimeout(1600);
    check("a number counts up to the number already written", (await p.$eval("[data-count-up]", (e) => e.textContent)) === "+250");
    await p.mouse.wheel(0, 900);
    await p.waitForTimeout(700);
    check("scrolled into view: shown", (await opacity(p, "#s2")) === "1");
    check("the header shrinks", (await p.$eval("header", (e) => e.className)).includes("ix-scrolled"));
    check("the progress bar moves", /scaleX\(0\.[1-9]/.test(await p.$eval("[data-scroll-progress]", (e) => e.style.transform)));
    await p.mouse.wheel(0, 900);
    await p.waitForTimeout(700);
    const delays = await p.$$eval("#list li", (els) => els.map((e) => getComputedStyle(e).transitionDelay.split(",")[0]));
    check("a staggered list arrives one after another", JSON.stringify(delays) === JSON.stringify(["0s", "0.04s", "0.08s"]), delays.join(" "));
    check("parallax moves the photograph", /translate3d\(0px, -?\d/.test(await p.$eval("#px", (e) => e.style.transform)));
  });
  check("no script error", errs.length === 0, errs.join(" | "));
  await visit({ reducedMotion: "reduce" }, async (p) => {
    await p.waitForTimeout(300);
    check("reduce motion: nothing hidden, nothing moving", (await opacity(p, "#s2")) === "1" && (await opacity(p, "#s3")) === "1" && (await p.$eval("html", (e) => e.className)) === "");
  });
  await visit({ javaScriptEnabled: false }, async (p) => {
    check("no JavaScript (the sandboxed preview): everything visible", (await opacity(p, "#s2")) === "1" && (await opacity(p, "h1")) === "1");
  });
  await visit({ html: html.replace('<html lang="el">', '<html lang="ar" dir="rtl">') }, async (p) => {
    await p.waitForTimeout(300);
    check("rtl: 'start' comes from the right", (await p.$eval("#s3", (e) => getComputedStyle(e).transform)).includes(", 15, 0)"));
    check("rtl: no sideways scroll", (await p.evaluate(() => document.documentElement.scrollWidth)) === 390);
  });
  await b.close();
}

console.log(fail === 0 ? `\nALL PASS: ${pass} passed, 0 failed${skipped ? `, ${skipped} SKIPPED (see above)` : ""}` : `\nFAILURES: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
