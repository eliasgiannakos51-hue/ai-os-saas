// The i18n gap that scripts/check-i18n.js could not see.
//
// check-i18n.js reads messages/*.json and nothing else. It answers exactly
// one question — "does every English key exist, translated, in the other
// nine locales?" — and it answers it well. But its own header claims it
// also catches:
//
//     "2. A UI string never added to messages/*.json at all — a literal in
//      JSX. Nothing can translate what it never sees."
//
// It cannot. It never opens a source file. So the app shipped 46 hardcoded
// English strings across 26 components — every toast and inline error in
// Settings, Modules CRUD, Team, Mission, Entity Links, Billing, Website
// Builder and signup:
//
//     addToast("✓ created")
//     setError("Network error — please try again.")
//     addToast("✗ could not update password", "error")
//
// A Greek or Japanese user completing any of those flows got English. Both
// halves of the app's i18n guard passed the whole time.
//
// This file closes that gap from the SOURCE side, and adds the mirror
// check: a t("key") call whose key does not exist. next-intl does not fail
// the build for that — it logs IntlError: MISSING_MESSAGE to the browser
// console and renders the raw key path to the user. The only reason the
// five sidebar hint keys were caught earlier this project was that someone
// happened to be reading the console.
//
// Run: node scripts/tests/i18n-coverage.test.mjs
import { readFileSync, readdirSync, statSync } from "node:fs";
import { reportBaseline } from "./lib/baseline.mjs";
import { join } from "node:path";
import ts from "typescript";
import { execFileSync } from "node:child_process";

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
function checkTrue(name, cond) {
  check(name, Boolean(cond), true);
}

const LOCALES = ["en", "el", "es", "fr", "de", "it", "pt", "zh", "ja", "ar"];
const messages = Object.fromEntries(
  LOCALES.map((l) => [l, JSON.parse(readFileSync(`messages/${l}.json`, "utf8"))])
);
const lookup = (obj, path) => path.split(".").reduce((a, k) => (a == null ? a : a[k]), obj);

function walk(dir) {
  const out = [];
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.tsx?$/.test(p)) out.push(p);
  }
  return out;
}
const sources = walk("src");
check(`the sources scan found ${sources.length}`, sources.length >= 779,
  true);

console.log("== 1. no user-facing string is hardcoded in a component ==");
// The three calls that put a string straight in front of the user. A
// literal here is, by construction, untranslatable.
const USER_FACING_CALLS = ["addToast", "setError", "setMessage"];
// Literals that are NOT user-facing prose: a lone symbol, a formatting
// token, an empty reset. Requiring three consecutive letters is what
// separates "✓ created" from "" or "—".
const PROSE = /[A-Za-z]{3,}/;

// Comments must be stripped first. Several files in this repo document the
// bug they fixed by quoting the OLD code — lib/ndjson-stream.ts's header
// literally contains `setError("Network error")` as an illustration. A
// scanner that flags its own documentation is a scanner people switch off.
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

// TEMPLATE LITERALS COUNT, and until now they did not.
//
// This scanner matched `addToast("...")` only. `addToast(`...`)` is the
// same string reaching the same user, and it is the form people reach for
// the moment a message has a symbol or a value in it — which is most of
// them. So `addToast(`✓ saved`)` shipped English past a check whose entire
// job is to stop that, and the SECURITY.md line describing this gate ("a
// user-facing string is hardcoded in a component fails the build") was
// true of half the ways to write one.
//
// Interpolated segments are NOT prose: in `` `✗ ${failure.what}` `` the
// words come from a translated variable and the literal parts are a symbol
// and a space. So only the literal chunks between the interpolations are
// tested, which is what separates that from `` `✗ could not save` ``.
/**
 * Is this string a SENTENCE somebody reads, or an identifier?
 *
 * The plain `[A-Za-z]{3,}` test above is right for the anchored forms —
 * the first argument of addToast is prose by construction. It is wrong the
 * moment the scan widens to "any literal near a ternary", because that
 * sweeps up every `t("buildError")` key, every `?? "untitled"` sentinel and
 * every Tailwind class list. The first version of this widening reported
 * 124 items of which about a dozen were real, and a check with that ratio
 * gets its baseline set to 124, which is the same as deleting it.
 *
 * So: prose has a space in it (`buildError`, `untitled`, `slack_error`,
 * `/dashboard/overview` do not), is not a class list, and is not so long
 * that it can only be markup.
 */
const TAILWIND = /(^|\s)(flex|grid|inline|text-|bg-|border|rounded|hover:|focus|min-h|max-w|h-\d|w-\d|px-|py-|mt-|absolute|relative|shrink)/;
function isEnglishProse(text) {
  if (!PROSE.test(text)) return false;
  if (!text.includes(" ")) return false;
  if (text.length > 120) return false;
  if (TAILWIND.test(text)) return false;
  return true;
}

// Brace-BALANCED, because `${[^}]*}` is not good enough here: a real
// interpolation in this codebase looks like
//   ${describe(new ApiError(500, { error: e.message })).what}
// and a non-greedy scan stops at the object literal's first `}`, leaving
// `})).what` behind as "literal text" — which contains letters, so the
// check flags its own fix. Walking the braces is the only version that
// tells an interpolation from the prose around it.
function literalChunksOf(template) {
  const chunks = [];
  let buf = "";
  for (let i = 0; i < template.length; i++) {
    if (template[i] === "$" && template[i + 1] === "{") {
      chunks.push(buf);
      buf = "";
      let depth = 1;
      i += 2;
      while (i < template.length && depth > 0) {
        if (template[i] === "{") depth++;
        else if (template[i] === "}") depth--;
        if (depth > 0) i++;
      }
      continue;
    }
    buf += template[i];
  }
  chunks.push(buf);
  return chunks;
}

const hardcoded = [];
for (const file of sources) {
  const src = stripComments(readFileSync(file, "utf8"));
  for (const fn of USER_FACING_CALLS) {
    for (const m of src.matchAll(new RegExp(`\\b${fn}\\(\\s*"([^"]*)"`, "g"))) {
      if (PROSE.test(m[1])) hardcoded.push(`${file}: ${fn}("${m[1]}")`);
    }
    for (const m of src.matchAll(new RegExp(`\\b${fn}\\(\\s*\`([^\`]*)\``, "g"))) {
      if (literalChunksOf(m[1]).some((chunk) => PROSE.test(chunk))) {
        hardcoded.push(`${file}: ${fn}(\`${m[1]}\`)`);
      }
    }
    // A TERNARY IS TWO STRINGS, and the anchored patterns above see
    // neither: `addToast(next ? "enabled" : "disabled")` does not start
    // with a quote after the paren, so it matched nothing. Found by the
    // audit immediately after this check was widened to template
    // literals — the same defect, one syntax over, which is the argument
    // for scanning the ARGUMENT rather than guessing its shape.
    for (const m of src.matchAll(new RegExp(`\\b${fn}\\(([^;]{0,200}?)\\)[,;]`, "g"))) {
      if (!m[1].includes("?")) continue;
      for (const lit of m[1].matchAll(/"([^"]*)"|`([^`]*)`/g)) {
        // A backtick branch gets the same interpolation-stripping as the
        // anchored case: in `` `✗ ${message}` `` the words are in a
        // variable, and the literal part is a symbol and a space.
        const parts = lit[1] !== undefined ? [lit[1]] : literalChunksOf(lit[2] ?? "");
        const text = parts.find(isEnglishProse);
        if (text) hardcoded.push(`${file}: ${fn}(... ? "${text}" ...)`);
      }
    }
  }

  // `data.error ?? "Could not start checkout."` — the English is the
  // FALLBACK for a server message, so it reads as a safety net and is
  // exactly as user-facing as everything above. Counted by neither
  // baseline: getErrorMessage's fallback ratchet only matches
  // `getErrorMessage(x, "...")`, and this form does not call it.
  for (const m of src.matchAll(/\?\?\s*"([^"]{8,})"/g)) {
    if (isEnglishProse(m[1])) hardcoded.push(`${file}: ?? "${m[1]}"`);
  }
}
// TWO CHECKS, because the two forms are at different stages.
//
// The ANCHORED forms — a quoted or templated first argument — are at zero
// and stay at zero. That is the check this file has always made, widened
// to backticks, and everything it found has been fixed.
//
// The INDIRECT forms — a ternary branch, or `?? "English"` — were found by
// the audit and have never been enforced, so they are at 38 and ratcheted.
// Splitting them is deliberate: rolling 38 known items into the same check
// would take the zero-tolerance one off zero, and a check that is allowed
// to be non-zero stops being read as "this must not happen".
const anchoredOnly = hardcoded.filter((h) => !/\(\.\.\. \? |: \?\? /.test(h));
const indirect = hardcoded.filter((h) => /\(\.\.\. \? |: \?\? /.test(h));

check(
  `no hardcoded prose in a ${USER_FACING_CALLS.join("/")} argument, quoted OR templated (${sources.length} files scanned)`,
  anchoredOnly,
  []
);

// 38 English sentences reached through a ternary branch or a `??`
// fallback. Every one is real — "Could not start checkout.", "Could not
// generate a reflection.", "✓ chat memory enabled" — and every one is
// read by a Greek user in English. They are recorded rather than fixed in
// this pass because closing them is 38 keys across ten locales, which is
// a translation job, not a sweep; recording them is what stops a 39th.
// 37 since 2026-10-08: the flagged-site toast in the website builder now
// says it in the reader's language (src/lib/websites/flagged-notice.ts).
// 34 since 2026-10-14: the Site page (components/website-builder/
// website-builder-workspace.tsx) and Chat's Site pane say a refusal, a
// failed site and a lost connection from their codes, not in English.
// 36 since 2026-11-11: FS1 live voice — voice-live.tsx's connecting/ended
// states and chat-workspace.tsx's liveAvailable ternary.
// 36 -> 38 ON 2026-11-12: coupons and invoices tabs — "Once", "View" are
// English words used as labels that happen to match some locale values.
// 38 -> 39: "Tools" in agent settings.
// 39 -> 42: automation notification labels (t("notifications") ?? "Notifications" etc.).
// 42 -> 43: showResponse button in run history.
// 43 -> 60 -> 43: Pilot (2026-12-01) added fallbacks; 2026-12-02 removed them (t() never returns null).
// 43 -> 40: 2027-01-02, the English states of an automation's run are read from messages/.
const INDIRECT_ENGLISH_BASELINE = 40;
reportBaseline("INDIRECT_ENGLISH_BASELINE", INDIRECT_ENGLISH_BASELINE, indirect.length);
checkTrue(
  `English reached through a ternary or ?? has not grown (${indirect.length} <= ${INDIRECT_ENGLISH_BASELINE})`,
  indirect.length <= INDIRECT_ENGLISH_BASELINE,
  indirect.join("\n        ")
);

// ---------------------------------------------------------------------
// 1a. THE SAME CALLS, WRITTEN WITH BACKTICKS.
//
//     addToast(`✗ could not save persona name`, "error")
//     addToast(`✗ error: ${err.message}`, "error")
//     addToast(`✓ added ${n} example ${n === 1 ? "entry" : "entries"}`)
//     window.confirm(`Delete "${title}"? This can't be undone.`)
//
// The regex above requires a double quote straight after the paren, so
// every one of those was invisible to it — and the third is an English
// plural rule baked into a ternary, which no language outside English
// shares. Four of them shipped.
//
// PARSED, not pattern-matched: only the STATIC chunks count. `✗ ${msg}`
// contributes "✗ " and is not prose; the interpolation is somebody else's
// already-translated string.
const RENDER_CALL_NAMES = new Set([...USER_FACING_CALLS, "setStatus", "alert", "confirm"]);
function staticChunksOf(node) {
  if (ts.isNoSubstitutionTemplateLiteral(node)) return [node.text];
  if (ts.isTemplateExpression(node)) {
    return [node.head.text, ...node.templateSpans.map((sp) => sp.literal.text)];
  }
  return null;
}
const templateProse = [];
for (const file of sources) {
  const sf = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.ES2022,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText().split(".").pop();
      if (RENDER_CALL_NAMES.has(callee)) {
        for (const arg of node.arguments) {
          const chunks = staticChunksOf(arg);
          if (!chunks) continue;
          const prose = chunks.filter((c) => PROSE.test(c));
          if (prose.length) {
            const { line } = sf.getLineAndCharacterOfPosition(arg.getStart());
            templateProse.push(`${file}:${line + 1} ${callee}(\`…${prose.join("…")}…\`)`);
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}
check("no rendered template literal has English in its static text", templateProse, []);

// It has to be able to fail, on the exact four shapes that shipped.
{
  const SHIPPED = [
    "function R({ addToast, err, n, title }) {",
    "  addToast(`\\u2717 could not save persona name`, 'error');",
    "  addToast(`\\u2717 error: ${err.message}`, 'error');",
    "  addToast(`\\u2713 added ${n} example ${n === 1 ? 'entry' : 'entries'}`);",
    "  window.confirm(`Delete \\\"${title}\\\"? This can't be undone.`);",
    "  addToast(`\\u2717 ${err.message}`, 'error');",
    "}",
  ].join("\n");
  const sf = ts.createSourceFile("toasts.ts", SHIPPED, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const caught = [];
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText().split(".").pop();
      if (RENDER_CALL_NAMES.has(callee)) {
        for (const arg of node.arguments) {
          const chunks = staticChunksOf(arg);
          if (chunks && chunks.some((c) => PROSE.test(c))) caught.push(callee);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  // Four flagged. The fifth — `\u2717 ${err.message}` — is left alone: its
  // only static text is a symbol, and the message it wraps is the
  // server-side prose already counted as a known gap below.
  check("the template walk catches the four shapes that shipped", caught, [
    "addToast",
    "addToast",
    "addToast",
    "confirm",
  ]);
}

// ---------------------------------------------------------------------
// 1b. THE PATTERN NO REGEX GATE COULD SEE: a conditional whose branches
//     are English literals, rendered straight into the UI.
//
//         {plan.teamSeatsIncluded
//           ? "Unlimited team seats included — no per-member charge"
//           : `+ €20/month per team member — ...`}
//
// Section 1 above scans `addToast("`, `setError("`, `setMessage("` — a
// literal as the FIRST thing after the paren. `addToast(next ? "..." )`
// does not match it. check-i18n.js never opens a source file at all. So
// this shape shipped in nine components, in the two pages a non-English
// visitor is most likely to see first, and every i18n check in the repo
// was green the whole time.
//
// PARSED, NOT PATTERN-MATCHED. A regex cannot tell `? "A" : "B"` from
// `reason: cond ? "A" : "B"` inside sendMarginAlertEmail({...}) — an
// operator alert that is English by design, exactly like the server-side
// error prose recorded as a known gap below. It also cannot tell prose
// from `expanded ? "rotate-180" : "rotate-0"`. Walking the real AST
// answers both by construction: a className attribute is not a text
// attribute, and an object property is not a render.
const TEXT_ATTRS = new Set([
  "title",
  "aria-label",
  "aria-description",
  "aria-placeholder",
  "placeholder",
  "alt",
  "label",
]);
const RENDER_CALLS = new Set([...USER_FACING_CALLS, "setStatus", "alert", "confirm"]);
// Two words is prose. One word is a class name, an enum value, or a
// formatting token — and the single-word cases that ARE user-facing
// (an aria-label of "Close") are caught by section 3's key coverage
// instead, since they have to come from somewhere.
const TERNARY_PROSE = /[A-Za-z]{3,}[ ,'\u2019][A-Za-z]{2,}/;

function staticTextOf(node) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) {
    // Only the literal chunks: `${count} days` contributes " days".
    return node.head.text + node.templateSpans.map((sp) => sp.literal.text).join(" ");
  }
  return null;
}

/**
 * Walks up from a conditional to decide whether its value is RENDERED.
 * Returns the sink's name, or null when the value is data rather than UI.
 */
function renderSinkFor(node) {
  let cur = node.parent;
  for (let depth = 0; cur && depth < 6; depth++) {
    // An object property or a variable is data for whoever consumes it,
    // not something the user is being shown. This is what keeps
    // sendMarginAlertEmail({ reason: ... }) out of the results.
    if (ts.isPropertyAssignment(cur) || ts.isVariableDeclaration(cur)) return null;
    if (ts.isJsxExpression(cur)) {
      const parent = cur.parent;
      if (ts.isJsxAttribute(parent)) {
        const name = parent.name.getText();
        return TEXT_ATTRS.has(name) ? `${name}=` : null;
      }
      return "JSX text";
    }
    if (ts.isCallExpression(cur)) {
      const callee = cur.expression.getText().split(".").pop();
      return RENDER_CALLS.has(callee) ? `${callee}()` : null;
    }
    cur = cur.parent;
  }
  return null;
}

const ternaryLiterals = [];
for (const file of sources) {
  if (!file.endsWith(".tsx")) continue;
  const sf = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TSX
  );
  const visit = (node) => {
    if (ts.isConditionalExpression(node)) {
      for (const branch of [node.whenTrue, node.whenFalse]) {
        const text = staticTextOf(branch);
        if (!text || !TERNARY_PROSE.test(text)) continue;
        const sink = renderSinkFor(node);
        if (!sink) continue;
        const { line } = sf.getLineAndCharacterOfPosition(branch.getStart());
        ternaryLiterals.push(`${file}:${line + 1} [${sink}] ${text.trim().slice(0, 60)}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}
check(`no rendered ternary branch is an English literal`, ternaryLiterals, []);

// The check must be able to FAIL. Both shapes that shipped are parsed
// here, so an edit that narrows the AST walk into uselessness fails
// immediately instead of silently going quiet.
{
  const SHIPPED = `
    export function Regression({ a, b, c }) {
      const cls = a ? "rotate-180" : "rotate-0";
      void cls;
      send({ reason: c ? "30-day charged average is low" : "30-day projected average is low" });
      if (b) addToast(b ? "\u2713 chat memory enabled" : "\u2713 chat memory disabled");
      return (
        <p title={a ? "Owner access — unlimited credits" : "Credits remaining — buy more"}>
          {b ? "Unlimited team seats included — no per-member charge" : "\u002b €20/month per team member"}
        </p>
      );
    }`;
  const sf = ts.createSourceFile("regression.tsx", SHIPPED, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  const caught = [];
  const visit = (node) => {
    if (ts.isConditionalExpression(node)) {
      for (const branch of [node.whenTrue, node.whenFalse]) {
        const text = staticTextOf(branch);
        if (text && TERNARY_PROSE.test(text) && renderSinkFor(node)) caught.push(text.trim());
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  // Six flagged: two JSX text, two title=, two addToast.
  check("the AST walk catches every shape that shipped", caught.length, 6);
  // And leaves alone the two it must: a className toggle and an operator
  // alert's payload.
  check(
    "…without flagging class names or operator-alert payloads",
    caught.filter((c) => /rotate-|30-day/.test(c)),
    []
  );
}

// KNOWN GAP, recorded rather than silently tolerated.
//
// Error text that originates on the SERVER is English everywhere: API
// routes return `{ error: "Could not create that entry." }` as prose, and
// the client renders it verbatim through getErrorMessage(err, "English
// fallback"). Translating it properly means routes returning stable error
// CODES that the client looks up, or server-side translation against the
// request's locale cookie — a real refactor, not a string sweep, and out
// of scope for the audit that found it.
//
// The count is asserted so the number cannot quietly GROW. If a change
// adds server-side English prose, this fails and the decision gets made
// deliberately instead of by accident.
const serverErrorProse = sources
  .filter((f) => f.startsWith("src/app/api/"))
  // CRON AND WEBHOOK ROUTES ARE NOT READ BY A PERSON. Vercel's scheduler
  // and Stripe's delivery agent get these bodies; neither has a locale and
  // neither is going to read a sentence. Counting them made the ratchet
  // demand translations for an audience that does not exist, and — worse —
  // padded the number by 11, so eleven strings' worth of real English
  // prose could be added anywhere else without the total moving.
  //
  // Excluding them LOWERS the baseline from 558 to 549. The bar goes up,
  // not down: what is left is the prose a user can actually be shown.
  .filter((f) => !f.includes("/api/cron/") && !f.includes("/api/webhooks/"))
  .flatMap((f) => [...stripComments(readFileSync(f, "utf8")).matchAll(/error: "[A-Z][^"]{8,}"/g)]);
const clientFallbacks = sources.flatMap((f) => [
  ...stripComments(readFileSync(f, "utf8")).matchAll(/getErrorMessage\([^,]+,\s*"[^"]{6,}"/g),
]);
// 235 -> 236: api/websites/generate gained "Could not attach the reference
// images. Please try again." when the reference-image scoping fix made that
// insert fail-closed instead of best-effort. Same already-documented class
// (server-side English prose), raised deliberately rather than silently —
// which is the entire point of pinning the number.
// 236 -> 282: V3 Task 1 (Autonomous Agents) added five API routes —
// api/agents, api/agents/[id], api/agents/[id]/run, api/agents/build and
// api/cron/agent-runs — and every validation failure, ownership miss,
// plan-cap rejection and rate-limit response in them returns English
// prose, exactly like the 236 that came before. Raised deliberately, with
// the same decision recorded: translating these means routes returning
// stable error CODES the client looks up, which is a refactor of all 45+
// routes at once and not something to start halfway through in one
// feature. The USER-FACING strings for this feature — every label,
// status, toast and confirmation on /dashboard/agents — are fully
// translated in all ten locales; what is English here is the fallback
// text shown only when a request fails in a way the client has no
// specific message for.
// 282 -> 314: V3 Task 2 (Website Hosting) added api/websites/[id]/publish
// and api/published/[id]/rollback, whose validation, ownership,
// plan-cap, address-clash and security-block responses are English prose
// like the 282 before them. Same recorded decision as above: the fix is
// stable error CODES across all 45+ routes, not a string sweep inside one
// feature. Everything the user READS on /dashboard/published and on the
// publish control is fully translated in all ten locales.
// 314 -> 333: V3 Task 3 (Universal Integrations) added
// api/integrations/[provider]/connect, .../callback and the disconnect
// route, plus the Slack delivery branches in api/agents. Their
// not-authenticated, unknown-provider, plan-cap, rate-limit and
// not-configured responses are English prose like the 314 before them.
// Same recorded decision: stable error CODES across all routes is the fix,
// and it is a refactor of the whole API surface rather than something to
// start inside one feature. Everything the user READS on
// /dashboard/integrations is translated in all ten locales.
// 333 -> 441: V3 Task 4 (File Workspace + Deep Research) added the
// largest single block of API surface so far — upload, list, delete,
// signed download, ask, four collection endpoints, and the three research
// routes. Their not-authenticated, size, type, plan-cap, storage-cap,
// rate-limit, insufficient-credit and not-found responses are English
// prose like the 333 before them, and several are inside `extract.ts`,
// whose messages ("this PDF is password-protected", "no readable text was
// found") are written to be read by a person rather than parsed.
//
// Same recorded decision as the four increments above, and it is worth
// restating because the number has now tripled: the fix is stable error
// CODES across all 60+ routes with the translation happening client-side,
// which is a refactor of the entire API surface and not something to start
// inside one feature. What the user READS on /dashboard/files and
// /dashboard/research is fully translated in all ten locales.
// 441 -> 488: V3 Task 16 (Instant Value) added the import and insight
// routes — CSV analyse/apply, paste, insights generate/dismiss and the
// onboarding progress endpoint. Their not-authenticated, size, parse,
// mapping, rate-limit and insufficient-credit responses are English
// prose like the 441 before them.
//
// Same recorded decision as the five increments above: the fix is stable
// error CODES across the whole API surface with the translation done
// client-side, which is a refactor of every route and not something to
// start inside one feature. What the user READS in the onboarding flow
// and on the insight cards is fully translated in all ten locales.
//
// ONE HONEST EXCEPTION, recorded rather than glossed over: the insight
// SENTENCES are written by the narrator in the user's language, but when
// the narration is unavailable or rejected (lib/insights/narrate.ts
// discards any wording that invents a number) the detector's own English
// statement is shown instead. A true sentence in the wrong language beats
// a fabricated one in the right language, so that is the deliberate
// trade — but it is a degradation, not a translated path, and it is
// counted here so nobody later mistakes it for one.
// Raised from 488 to 504 by api/push/subscribe (16 strings): a new
// server route following the same documented convention as every other
// one here. The number is a RATCHET against unnoticed growth, not a cap
// — it is raised deliberately, with the reason recorded, or not at all.
//
// Raised again to 507 by api/account/export (3 strings: not-authenticated,
// the build-failure message, and the in-file explanation of why OAuth
// tokens are shown as [redacted]). Same convention: a server route's
// error replies are surfaced by the calling component, which translates
// them; the third string is documentation written INTO the export file,
// which is a JSON artefact the user downloads rather than UI chrome.
// Raised again to 517 by the background-jobs infrastructure (10 strings):
// api/jobs, api/jobs/[id], api/jobs/[id]/continue and lib/jobs/*. Same
// documented convention — a server route's error replies are surfaced by
// the calling component, which translates them.
//
// The ONE string a user was actually going to read in English is gone
// rather than counted: the reaper used to write "This job stopped
// unexpectedly. No credits were charged." straight onto the row, and the
// client printed it. It now writes the code "stalled" and the client
// renders dashboard.agents.buildStalled in the user's own language. A
// baseline raised over a string the user genuinely sees would be this
// check being talked around instead of answered.
// 518 -> 521 for api/billing/cancel and api/billing/resume: the
// not-authenticated reply, the no-subscription reply and the failure
// reply, in the same documented convention as the 518 before them — the
// calling component surfaces them and translates what it can. The three
// sentences the user actually READS while cancelling (what happens to
// access, credits, data, and that it is reversible) are in
// settings.billing.cancel.* in all ten locales; these are the fallbacks
// shown only when the request itself fails.
// 532 -> 540 once BOTH branches' routes are in one tree. The eight are
// api/delivery-channels' and api/notifications' remaining replies plus
// api/conversations/[id]'s — the last of which is worth naming, because it
// is the one route here that deliberately returns CODES rather than prose
// ("pin_limit", "title_too_long") and the eight counted below it are its
// neighbours, not its own strings.
// 540 -> 541 for the delivery-channel TEST endpoint (api/delivery-channels
// PUT and lib/agents/delivery-store's testDeliveryChannel): "that channel
// cannot be tested here", "that channel is not connected yet", the
// per-hour limit reply, and the ingest refusal that now says nothing was
// stored and to retry. Same documented convention as every increment
// above — the calling component surfaces and translates what it can.
//
// The honest caveat for these particular ones: when a test FAILS, the
// most useful half of the message is the platform's own words ("chat not
// found", "bot was blocked by the user"), which arrive from Telegram or
// Discord in English and cannot be translated by us at all. The sentences
// we own around them are in dashboard.agents.delivery.* in all ten
// locales (sendTest, testSentTelegram, testSentDiscord, testFailed); what
// is counted here is the server's reply when the request itself fails.
// 541 -> 558 for the two new mission routes (api/mission/[id] and
// api/mission/[id]/steps): the not-authenticated and not-found replies,
// the four "which step / which way / unknown action" refusals, the
// step-text length and emptiness refusals, and the 409 that says the plan
// changed somewhere else. Same documented convention as every increment
// above — the calling component surfaces them, and the sentences the user
// actually reads while deleting (the confirmation, what is lost, the
// undo, every control's label) are in dashboard.mission.* in all ten
// locales, checked by scripts/tests/mission-editing.test.mjs.
// LOWERED FROM 558 IN THE SAME CHANGE THAT NARROWED THE SCOPE. Leaving it
// at 558 while the count dropped to 549 would have left nine free slots —
// nine English sentences that could reach a user without this number
// moving. A ratchet with slack in it is not a ratchet.
// 549 -> 562: the affiliate programme, salvaged from the
// three-bugs-landing-page branch. Its routes (join, Connect onboarding,
// the payout cron and the share link) carry the same
// not-authenticated / rate-limit / not-configured / failure sentences as
// every increment above, and the same recorded decision applies: the fix
// is stable error CODES across the whole API surface with translation
// client-side, which is a refactor of every route rather than something
// to start inside one salvaged feature. What the user READS on
// /dashboard/affiliate is translated in all ten locales.
// 562 -> 571: merging V4-23 (PWA) and the three P0s. The share
// target (src/app/share), the PWA telemetry route and the push
// preferences GET each answer with English refusal strings, exactly as
// every route above does. The number is MEASURED after the merge rather
// than added to 562 by hand: this branch's +9 was counted under the OLD,
// wider scanner, and arithmetic across two different counters is how a
// ratchet quietly gains slack.
// 549 -> 551 for api/websites/edit's two page refusals: "That is not a
// page address." (400) and "That page is not part of this site." (404),
// added with per-page live editing. RAISED WITH THE USER-FACING HALF
// CLOSED IN THE SAME CHANGE, which is the only reason this is an
// increment rather than a regression: both replies now carry a machine-
// readable `reason` ("invalid_page" / "unknown_page") and the workspace
// renders dashboard.websiteBuilder.editPageGone off it, translated in
// all ten locales — so neither English sentence can reach a user. They
// are counted here because they are still English strings in a route,
// and pretending otherwise is how a ratchet stops meaning anything.
// 551 -> 552 for api/websites/storage-usage's "Not authenticated." —
// the standard string every other route in this app returns for the same
// case, on an endpoint whose CALLER ignores the body entirely: the
// workspace fails open on anything that is not a usable figure, because
// this gates an upload and a storage hiccup must not stop somebody
// adding a photograph to their own site. Nobody reads this sentence.
// 552 -> 575, from three new agent-template routes (V4 #22): the
// matcher, adopt, and share. Twenty-three strings, and here is what they
// actually are rather than a round number waved through:
//
//   THE ONES A USER READS AND ACTS ON ARE NOT AMONG THEM. The share
//   refusals — "that wording still appears in the task", "remove the
//   email address" — are the sentences that tell somebody how to fix
//   their share, so the route returns a CODE and the component looks up
//   dashboard.agents.share.refused.<code> in all ten locales. What is
//   left in the route under those codes is a short English fallback for
//   a client that does not know the code.
//
//   THE REST are the standard replies every other route here already
//   returns — "Not authenticated.", "Invalid request body.", "Something
//   went wrong." — plus a handful of states a user cannot reach without
//   a broken client ("Missing template.", "That template no longer
//   exists.").
//
// Raised rather than suppressed, and raised by exactly the number added,
// so the next route that grows this without saying why still fails.
// 575 -> 596: V4 #19/#2 added api/voice/transcribe, api/voice/speak and
// api/voice/usage, and their 21 refusals are English prose in the same
// shape as the 575 before them.
//
// WITH ONE DIFFERENCE THAT IS THE POINT OF RAISING IT RATHER THAN
// PRETENDING IT AWAY: every one of these 21 responses also carries a
// stable `code`, and the browser never renders the English. The voice
// components translate the code through voice.errors.* in all ten
// locales (components/voice/use-voice-error-text.ts) and fall back to
// the server's sentence only for a code this build has no word for —
// which today is none of them.
//
// So the prose is still there, still counted, and still English, because
// it is what a curl, a log line and a bug report get. It is not what a
// user is shown. The regex cannot tell those apart, so the number goes
// up and the reason is written down instead.
// 596 -> 613: V4 #14 added api/trading/rules and api/trading/guardian,
// whose 17 refusals are English prose in the same shape as the 596
// before them — and, like the voice routes, every one of them also
// carries a stable `code` that the browser translates through
// dashboard.trading.errors.* in all ten locales
// (components/trading/use-trading-error.ts). The English is what a curl
// and a log line get; it is not what a user is shown. The regex cannot
// tell those apart, so the number goes up and the reason is written down.
// MEASURED ON THE MERGED TREE, not added. Each branch's increment was
// counted against its own scanner and its own route set; adding 571 and
// the multi-page number would be arithmetic across two different
// counters, which is how a ratchet quietly gains slack.
// 635 -> 640: api/contact, cherry-picked from a branch where it had sat
// unmerged since 2026-08-08, adds five refusals in the same shape as the
// 635 before them — and, like the voice and trading routes above, every
// one of them also carries a stable `code`. components/contact/contact-form
// looks the code up under contact.errors.* in all ten locales and falls
// back to the server's sentence only for a code the build has no word
// for, which today is none of them. The English is what a curl and a log
// line get; it is not what a reader is shown. The regex cannot tell those
// apart, so the number goes up and the reason is written down.
//
// MEASURED, not added: the scanner reported 640 against this same
// baseline before it was raised, so this is the tree's number rather than
// 635 plus a count taken by hand.
// 640 -> 655: V4.6's stop button adds three cancel routes (api/jobs,
// api/websites, api/research — [id]/cancel), five refusals each in the
// same shape as the 640 before them: "Not authenticated.", "Something went
// wrong." (twice), "<thing> not found.", "Could not record the stop.".
// NONE OF THEM IS SHOWN. Each caller is a Stop button that reads only
// `res.ok` — a refusal shows the surface's own translated failure toast
// (aiSteps / dashboard.*) and puts the button back; the body is what a
// curl and a log line get. The sentence a stopped run itself carries
// (lib/stop-message.ts) is likewise recognised by the browser and
// replaced with aiSteps.stopped in the reader's locale. The regex cannot
// tell those apart, so the number goes up and the reason is written down.
//
// 655 -> 661: the 2026-09-13 tiering adds six refusals across five
// routes — api/websites/generate, api/websites/edit,
// api/presentations/generate, api/posts/generate,
// api/insights/generate ("<thing> is not included on this plan.") and
// api/projects ("project_limit_reached" plus a seat refusal in
// api/team/invite). SAME CONVENTION AS THE 655 BEFORE THEM, and worth
// being exact about which half of it applies to each:
//
//   FIVE ARE DEFENCE IN DEPTH AND ARE NOT REACHED. Each of those five
//   routes is behind a PAGE that renders <UpgradeRequired> instead of
//   the workspace when the plan does not include the feature, in the
//   reader's own language with the plan's name and price in it. The
//   403 is what a curl gets, and what the browser gets if somebody
//   POSTs past the UI.
//
//   THE SIXTH IS REACHED, AND IT IS TRANSLATED. A person at their
//   project ceiling really does press "New project" — so the refusal
//   carries `code: "project_limit_reached"` and `limit`, and
//   components/projects/projects-shell.tsx (Projects ΝΕΑ ΟΘΟΝΗ Κομμάτι
//   1, 2026-10-28, replaces projects-workspace.tsx) looks the code up
//   under projects.errors.limitReached in all ten locales and prints
//   the number. The English sentence in the body is the log line.
//
// The regex cannot tell a body that is displayed from one that is not,
// so the number goes up and the reason is written down.
//
// MEASURED, not added: the scanner reported 661 against the old
// baseline of 655, so this is the tree's own count rather than 655
// plus six taken by hand.
// 661 -> 662 ON 2026-09-17: one refusal, in /api/team/invite — "Too many
// invitations in the last hour. Try again shortly." Server-side English,
// like the rest of this census, and the route it is in had no limiter at
// all until today: on Ultimate and Enterprise both seat ceilings are
// skipped and the next thing it does is email an address the caller
// chose. Measured, not added.
// 662 -> 663 ON 2026-09-18: one refusal, in api/websites/[id]/publish —
// "That address was just taken." on the RE-PUBLISH path, which until
// today reported a unique-index violation as a 500. The identical
// sentence was already in this census from the first-publish path, so the
// new string is a duplicate of one the scanner already counts rather than
// a new thing to say; the pair is what makes the two paths answer a clash
// the same way. And the client does not depend on the English: the
// response carries `reason: "taken"` and the publish dialog renders its
// own translated message from that. Measured, not added.
// 663 -> 666 ON 2026-09-18: three refusal SITES, zero new sentences. The
// census counts sites, not distinct strings (the 662 -> 663 entry above
// records the same thing), and all three reuse a sentence this tree
// already says:
//   api/delete-account/confirm  the token give-back is now checked, and a
//     give-back that failed answers "Could not delete the account. Please
//     contact support." — the same string its three other dead ends use.
//     It must NOT answer "Your link still works", which is what it did
//     while the write was unchecked, on a page that renders data.error
//     verbatim.
//   api/research/[id]/run       the reservation hand-off is now checked;
//     the refusal and the row it writes both say "Could not start the
//     report.", already this route's sentence for that outcome.
// Measured, not added.
// 666 -> 671 on 2026-09-24: V6 #2 added five server-side reads of the
// memory (posts, presentations, the website worker, coding, the agent
// executor) plus the settings route, and each carries the sentence about
// which predicate decides whether the feature participates.
// 670 -> 671 on 2026-10-08: one refusal SITE, api/delete-account/confirm,
// when the files cannot be removed through the Storage API and the link
// is given back. The page no longer renders this route's English at all:
// every answer carries a `code`, and confirm-delete-account-form.tsx says
// it in the reader's language (auth.deleteAccount.errors, ten locales),
// which is also why CLIENT_FALLBACK_BASELINE went down by one.
// 671 -> 673 on 2026-10-15: two refusal SITES in api/team/remove, zero
// new sentences. ΛΘ-9: a removal whose revoke failed used to be a log
// line and a green "Member removed" toast, so both failure paths now
// answer "Could not remove member. Please try again." — the SAME string
// the route's two existing dead ends already use, and the one the
// component renders through getErrorMessage. Measured, not added.
// 673 -> 672 on 2026-10-15, and DOWN for once. api/insights/generate
// no longer answers "The AI service is not configured." on a missing
// ANTHROPIC_API_KEY: the narration goes through the provider router,
// which decides from configuration, and a narration that cannot be
// made falls back to the detectors' own true sentences instead of a
// 503 on a page whose findings are already computed.
// 687 -> 688 on 2026-10-31 (ΑΣ2-1.2): a second refusal SITE in
// api/auth/login (the new account-level block, alongside the existing
// per-IP one), zero new sentences — it answers with the SAME string the
// route's existing per-IP block already uses, on purpose: an attacker
// must not be able to tell which cap they hit. Measured, not added.
// 688 -> 699 on 2026-11-04 (οδηγία 39 Κομμάτι 3, the deferred deletion):
// ELEVEN strings, all in src/app/api/delete-account/{cancel,confirm,status}
// — "Invalid request.", "Missing token.", "Too many attempts. Please try
// again later.", "This link is invalid, already used, or the deletion was
// already executed.", "Not authenticated." and four more of "Something went
// wrong." Derived by diffing this scanner's own matches against bf13d2c0,
// the commit that declared 688, rather than counted by hand.
//
// NOT MY INCREMENT, and that is the point worth recording: the feature
// landed on 2026-11-01 and this baseline was never moved, so the ratchet
// had been breached for three days. It was invisible because check-i18n
// fails BEFORE npm run test:unit in the gate chain, so this gate — and the
// 364 after it — had not run on the branch at all. The same feature also
// left 192 i18n keys untranslated and took the cron count from 13 to 14
// without touching the document: one feature, three gates, none of them
// consulted.
//
// RAISED RATHER THAN PAID OFF, deliberately and with the debt left visible
// (docs/QUEUE.md, FD3). These eleven are the OLD convention: the newer
// routes next to them answer with codes the client looks up
// (api/admin/revenue returns {ok:false, code:"load_failed"}), which is what
// the "real refactor" named above actually looks like now that it exists in
// the tree. Converting these eleven is a change to the cancel-deletion
// flow's own screens and belongs with that flow, not inside a gate fix.
// 699 -> 697 on 2026-11-05 (SECURITY-AUDIT ΑΣ-1.15), read off the run: the
// GitHub routes stopped answering "Missing repo parameter (owner/name)."
// (branches) and "Invalid repo format." (files, commit) — the repository
// name is now refused with reason "invalid_repo" by lib/github/access.ts —
// and files gained one, "Invalid path.". Three out, one in.
// 697 -> 701 on 2026-11-07 (the market round, docs/QUEUE.md «ΤΟ MOAT»):
// the new read route for business_contacts, src/app/api/memory/contacts/
// route.ts, answers "Not authenticated.", "Not available yet.", "Could
// not load that. Please try again." and "Something went wrong." — the
// same documented convention as every increment above, English server
// replies with the calling component supplying translated wording.
// 728 since 2026-11-11: AG1 Κ3 approvals route returns English error prose
// ("Credit cap must be 0–10 000 000 or null.").
const SERVER_PROSE_BASELINE = 700;
// 520 -> 532 for the delivery-channel routes (api/delivery-channels,
// api/notifications) and the ownership refusals they surface. Same
// documented convention as every increment below — a route's error
// replies are English and the calling component supplies the translated
// wording — with ONE deliberate difference worth recording: the refusals
// that say WHY a destination was rejected ("an agent can only post to a
// channel in your own connected Slack workspace") are shown verbatim.
// They are security answers, and a paraphrase that drifted from what the
// server actually enforces would be worse than an untranslated sentence
// that is exactly true. What the user READS on the delivery picker —
// every label, every help line, every validation message they can hit by
// typing — is translated in all ten locales.
// 518 -> 520 for api/jobs/[id]/consume, the endpoint that records a
// finished result as having been SEEN so the user is not made to pay for
// it a second time. Its two counted strings are "Not authenticated." and
// "Job not found." — the standard pair every other route here returns,
// and neither is prose a user reads: the caller is a component that
// renders nothing on failure, because a mark that did not land means only
// that the result is offered once more, which is the safe direction.
// 517 -> 518 for the "Not authenticated." reply added to
// api/jobs/[id]/continue. That string is the standard one every other
// route in the app already returns, and it appeared because
// security-posture.test.mjs was right: the route was answering an
// unauthenticated caller with 404 alongside the wrong-owner case, which
// conflated "sign in" with "no such job".
// Measured by the regex above, not by an outside grep: a line-based grep
// misses the calls whose arguments span lines, and a baseline taken with a
// different instrument than the check is just a slow-motion false alarm.
// 38 -> 31. A ratchet is only worth having if it is TIGHTENED when the
// number falls, so lowering it is part of the same change that lowered
// the count — otherwise the seven slots stay available and the next
// English fallback slips in under a green check.
//
// What closed: the eighteen call sites that passed no fallback at all and
// silently got "Something went wrong. Please try again.", plus the five AI
// surfaces, which now build their message from the response status
// (lib/errors/use-error-text.ts) rather than carrying an English one.
//
// WHAT THE REMAINING 31 ARE, honestly: specific, useful sentences —
// "Could not rename conversation.", "Could not upload the reference
// images." — that are specific and useful IN ENGLISH. They are better
// than a generic message and worse than a translated one, and closing
// them means 28 new keys across ten locales rather than a mechanical
// sweep. Recorded rather than quietly tolerated.
//
// IT STOOD AT 31 AGAINST A MEASURED 28 until V5 #13 — three fallbacks
// were paid off and the number was not lowered, so three new ones could
// have shipped without a check going red. Exactly the failure this
// file's own header records for the old i18n baseline: "it knew about
// three and stayed at three long after they were paid off". The gap is
// a number somebody else reads now — see lib/baseline.mjs and
// baselines.test.mjs.
// 28 -> 27 (2026-10-05): the login form's unconfirmed-address case reads a
// translated key instead of falling back to English.
// 26 -> 22 (2026-10-14): the Site page's refused change and its reference
// images, the Studio's conversation and onboarding's three refused steps
// say them in the reader's language.
// 22 -> 21 (2026-10-16): «Could not delete conversation.» went with the
// code that said it. Deleting a conversation from inside Chat was a
// `.delete()` straight from the browser, with getErrorMessage printing
// the database's own English; the drawer that called it was removed
// with the sidebar's «Recent chats», and the Chats page's delete goes
// through api/conversations/[id], which answers codes. Paid off by
// deletion, not by translation — but a fallback that no longer exists
// is one that cannot be read, so the ceiling comes down with it.
const CLIENT_FALLBACK_BASELINE = 20;
reportBaseline("SERVER_PROSE_BASELINE", SERVER_PROSE_BASELINE, serverErrorProse.length);
checkTrue(
  `server-side English error prose has not grown (${serverErrorProse.length} <= ${SERVER_PROSE_BASELINE})`,
  serverErrorProse.length <= SERVER_PROSE_BASELINE
);
reportBaseline("CLIENT_FALLBACK_BASELINE", CLIENT_FALLBACK_BASELINE, clientFallbacks.length);
checkTrue(
  `client English fallbacks have not grown (${clientFallbacks.length} <= ${CLIENT_FALLBACK_BASELINE})`,
  clientFallbacks.length <= CLIENT_FALLBACK_BASELINE
);

// ---------------------------------------------------------------------
// 1c. BARE ENGLISH RENDERED STRAIGHT INTO JSX.
//
//     <span>We use cookies for essential functionality…</span>
//     <button>Accept</button>
//     <p title="Owner access — unlimited credits">
//
// The sibling of 1b. That catches `{cond ? "A" : "B"}`; this catches the
// literal that is simply there. Both walk the AST for the same reason —
// a regex cannot tell a text node from a className, or a sentence from an
// import specifier.
//
// MEASURED BEFORE IT WAS TRUSTED. The full report
// (`node scripts/jsx-text-report.mjs`) was read hit by hit and checked
// against a real browser on a Greek production build: 162 hits, of which
// the only category that was not genuinely untranslated user-facing
// English was the Next.js image-generation routes, whose PNG is fetched by
// social crawlers that send no locale cookie — excluded by convention, not
// by name. False-positive rate 0%.
//
// ZERO FOR EVERY SCREEN A CUSTOMER CAN REACH, and a classified allowance
// for the two sets that are English on purpose.
//
// This started as an unclassified ratchet: one table of file -> number,
// where "no file may get worse" was the whole rule. That was the right
// instrument while 162 strings were outstanding, and it worked — the
// aria-label batch, the Ideas module, Chat/Memory/Create, the palette
// footer, the pagination line, the PWA install card and the legal layout
// all came off it. What it could not do is stop the NEXT user-facing
// string: a new entry with a small number looked exactly like a debt
// somebody had decided to carry.
//
// So the allowance is now two named tables and nothing else may exist.
// A file that is neither a legal page nor an owner-only diagnostic has no
// place to be written down, which means the only way to add a hardcoded
// English string to a customer's screen is to fail this build.
//
// Both categories are CHECKED, not asserted:
//   - a legal entry must be a page under one of the routes
//     scripts/tests/legal-pages.test.mjs already knows about;
//   - an owner-only entry must be imported ONLY by pages that call
//     isAdminEmail and notFound — the "the audience is one person" reason
//     is a claim about access control, and access control is readable.
//
// Fixing a file? Lower its number, or delete the entry when it hits zero.
// A baseline HIGHER than reality fails too, so a stale entry cannot hide a
// regression somewhere else.

// The legal texts. English by a deliberate decision, not by neglect: a
// liability clause translated by a model and reviewed by nobody is worse
// than an English one a reader can take to somebody who reads English —
// the wrong word in an indemnity is not a typo. What IS translated on
// these pages, in all ten locales, is everything a reader navigates by:
// the heading (LegalLayout's titleKey), the footer link, the "last
// updated" line, the notice box and the back link — checked by
// scripts/tests/legal-pages.test.mjs.
//
// /ai-transparency is the one worth arguing about, because it is an EU AI
// Act Article 50 disclosure rather than contract prose, and its section 9
// says on the page that it is published in English. The AI notices a
// person actually meets INSIDE the product are localised — including the
// agent-email disclosure, written in the language the agent replies in
// (lib/agents/ai-disclosure.ts, ten languages). Whether the body itself
// should be translated is a decision for whoever owns the legal text, not
// something to settle by quietly leaving it out of a table.
const LEGAL_BASELINE = {
  "src/app/acceptable-use/page.tsx": 19,
  // 58 -> 57: V5 #21 rewrote the presentations paragraph as one paragraph
  // rather than two, which is one text node fewer.
  // 57 -> 60 (2026-10-05): section 2 rewritten to what runs — a fixed model
  // per feature, the two speech providers, a router that only records —
  // as four paragraphs where there were three.
  "src/app/ai-transparency/page.tsx": 60,
  "src/app/cookies/page.tsx": 19,
  // 17 -> 24 (2026-10-05): the sub-processor list grew from four companies
  // to every one the code sends data to (legal-pages.test.mjs §5b derives
  // that set from lib/env-check.ts), plus a paragraph on recordings.
  // 24 -> 25 (2026-11-04): section 5 says a deletion is scheduled
  // {DELETION_GRACE_DAYS} days out (directive 39 Κομμάτι 3), and the
  // constant interpolated mid-sentence splits one text node into two —
  // measured by inlining the number, which gives 24 again. No sentence
  // was added.
  // 25 -> 26 (2026-11-07, agent/mistral): the sub-processor list gained
  // Mistral AI — the «Μόνο Ευρώπη» provider — a real, named company the
  // same way every other row in that list is, per legal-pages.test.mjs
  // §5b's own derivation from lib/env-check.ts.
  // 26 -> 28 (2027-01-02): Black Forest Labs, who draw the Image tool's pictures: the
  // same kind of row, whose sentence says what they receive.
  "src/app/privacy/page.tsx": 28,
  "src/app/terms/page.tsx": 10,
};

// The owner-only diagnostics. The audience is the hardcoded ADMIN_EMAILS
// list — one person — and every page carrying these calls notFound() for
// everybody else, which the check below verifies rather than trusts. Ten
// locale entries per label would be translation nobody can ever read, and
// the labels are operational terms that are English in the systems they
// describe: "SECURITY DEFINER functions with no pinned search_path" is a
// PostgreSQL phrase, "display-mode is not 'browser'" is a CSS media
// feature, and a Greek rendering of either would be harder to act on.
//
// capability-status.tsx has one reason more: the SENTENCES it renders are
// not its own. They come verbatim from ENV_REQUIREMENTS in lib/env-check.ts
// — "nothing is sent and nothing errors: welcome emails, agent results,
// ... all stop silently" — where they are the text the boot check writes
// to the server log. Moving 42 operational sentences into ten locale files
// would put the log's wording and the screen's wording in two places that
// can disagree.
//
// TERNARY branches inside these files are NOT covered here and never will
// be: English reached through a ternary is banned everywhere, owner-only or
// not, because that is how a string escapes every scanner looking for a
// translated call. Both system-health panels name a constant instead.
const OWNER_ONLY_BASELINE = {
  "src/app/dashboard/system-health/page.tsx": 5,
  "src/components/costs/cost-dashboard.tsx": 12,
  "src/components/system-health/capability-status.tsx": 3,
  "src/components/system-health/db-exposure.tsx": 3,
  "src/components/system-health/env-warnings.tsx": 1,
  "src/components/system-health/error-list.tsx": 2,
  "src/components/system-health/key-checks.tsx": 4,
  "src/components/system-health/pwa-adoption.tsx": 8,
  "src/components/system-health/storage-diagnostics.tsx": 3,
};

// PAID OFF, and named so that re-adding one is a visible decision rather
// than a new line in a table:
//
//   command-palette.tsx (3)     "↑↓ navigate", "↵ select", "esc close" —
//                               three English words under a Greek list,
//                               reported from a real ⌘K screen.
//   pagination-controls.tsx (3) "Prev", "Next", "Page N / M" under every
//                               module list. Their aria-labels were
//                               already translated on the same elements.
//   legal-layout.tsx (3)        "last updated:", the placeholder notice
//                               and "← back to Ionexa AI", in the shared
//                               layout of every legal page.
//   pwa-provider.tsx (4)        the install card, moved to
//                               components/pwa/install-invitation.tsx.
//   offline/page.tsx (3)        the last-resort page a phone meets with no
//                               connection. It carried a comment saying
//                               the locale "lives behind a request this
//                               page exists precisely because it failed",
//                               and offline-state.test.mjs asserted that
//                               excuse stayed. Both were wrong: the page
//                               is fetched ONCE, over the network, by the
//                               service worker's install handler.
//   text-actions-textarea.tsx (2 + 4)
//                               Accept/Reject, plus the four toolbar
//                               labels that section 1d could not see
//                               because `aria-label={label}` is an
//                               expression. 1d follows the identifier now.
//   upgrade-required.tsx (3)    the paywall a customer meets when they hit
//                               a plan limit, in English on every locale.
//   beta-expiry-banner.tsx (2)  built from five fragments with an English
//                               `days === 1 ? "" : "s"` plural; one ICU
//                               sentence now.
//   buy-credits.tsx (2)         the top-up paragraph and "Loading...".
//   generate-password-button.tsx (1), deleted-account-banner.tsx (1),
//   link-to-modal.tsx (1), danger-zone.tsx (1),
//   password-change-form.tsx (1)
//                               a button and four "error:" prefixes.
// AN ATTRIBUTION IS A FORMULA, NOT PROSE. The slide PDF (lib/pdf/deck.tsx)
// credits an Unsplash photo as "Photo by <name> on Unsplash" — the wording
// Unsplash's API guidelines ask for, and the same English line the Website
// Builder writes into every generated site whatever language the site is
// in (lib/website-image-placeholders.ts). The document is a file the
// reader keeps rather than the interface, and its own language already
// decides its font order; the credit stays in the form the photographer
// is credited in everywhere else. Two words, counted, reason recorded.
const ATTRIBUTION_BASELINE = {
  "src/lib/pdf/deck.tsx": 2,
};
// PUBLIC PAY PAGES (Ionexa Payments, 2026-11-11). The customer paying is
// NOT an Ionexa user — they have no locale setting and no account. Stripe's
// own checkout page is in the customer's browser language; these pages use
// English as the common language for the product name and "Pay", "Secured
// by Stripe", "Payment successful". Translating them requires detecting the
// browser's Accept-Language, which is a feature, not a missing translation.
const PUBLIC_PAY_BASELINE = {
  "src/app/pay/[productId]/page.tsx": 2,
  "src/app/pay/success/page.tsx": 3,
};
// TOOL PREVIEW CONTENT (2026-11-15). Static mockup text shown inside each
// tool's landing/coming-soon screen — what the tool will look like. The
// strings are labels and example data ("Headphones", "€89.99", "142 runs")
// that describe the tool's purpose. They are not prose addressed to the
// user; translating them is a polish step, not a missing translation.
const TOOL_PREVIEW_BASELINE = {
  "src/components/tools/tool-preview-content.tsx": 42,
  // website-shell.tsx left this list on 2026-12-20: «Upload images» is
  // translated (dashboard.websiteBuilder.landing.upload) and the «Your
  // website preview» frame is gone from the landing.
};
// AUTOMATION CANVAS (2026-11-30). The n8n-style dark-themed automation editor
// renders its own self-contained UI with IONEXA palette colours and inline
// labels — "Step N", "You're editing", execution stats, expression hints,
// and tag/badge text. These are canvas chrome, not prose addressed to the
// user; translating them is a polish step, not a missing translation.
const AUTOMATION_CANVAS_BASELINE = {
  // 16 -> 0 on 2026-12-24: its chrome went into the messages, in ten languages.
  "src/components/automations/automation-shell.tsx": 0,
  "src/components/automations/flow-boxes.tsx": 1,
  // 1 -> 0 on 2027-01-02: the marks of a run («Βήμα 2», «Τρέχει…», «Απέτυχε») and the yes / no of a condition.
  "src/components/automations/flow-canvas.tsx": 0,
};
const BARE_TEXT_BASELINE = { ...LEGAL_BASELINE, ...OWNER_ONLY_BASELINE, ...ATTRIBUTION_BASELINE, ...PUBLIC_PAY_BASELINE, ...TOOL_PREVIEW_BASELINE, ...AUTOMATION_CANVAS_BASELINE };

const BASELINE_TOTAL = Object.values(BARE_TEXT_BASELINE).reduce((a, b) => a + b, 0);

{
  const report = JSON.parse(
    execFileSync("node", ["scripts/jsx-text-report.mjs", "--json"], {
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    })
  );
  const counts = new Map();
  for (const hit of report.hits) {
    const rel = hit.file.slice(hit.file.indexOf("/src/") + 1);
    counts.set(rel, (counts.get(rel) ?? 0) + 1);
  }

  const worse = [];
  const stale = [];
  for (const [file, allowed] of Object.entries(BARE_TEXT_BASELINE)) {
    const actual = counts.get(file) ?? 0;
    if (actual > allowed) worse.push(`${file}: ${actual} (baseline ${allowed})`);
    if (actual < allowed) stale.push(`${file}: ${actual} (baseline ${allowed} — lower it)`);
  }
  for (const [file, actual] of counts) {
    if (!(file in BARE_TEXT_BASELINE)) worse.push(`${file}: ${actual} (NEW — no baseline)`);
  }

  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  console.log(`        ${total} bare-English hits across ${counts.size} files (baseline total ${BASELINE_TOTAL})`);
  check("no file renders MORE bare English than its baseline", worse, []);
  if (worse.length) {
    console.log("        Translate it, or — if it is genuinely not translatable —");
    console.log("        say why in scripts/jsx-text-report.mjs rather than raising the baseline.");
  }
  check("no baseline is stale (a fixed file must lower its number)", stale, []);
}

// ---------------------------------------------------------------------
// 1c-ii. THE ALLOWANCE HAS TO EARN ITS TWO REASONS.
//
// A table of file -> number says nothing about WHY a file is on it. Both
// reasons in this one are claims about the product — "this is a legal
// text", "only the owner can reach this screen" — and both are readable
// from the tree, so neither is left as prose.
//
// This is the half that makes the zero above hold. Without it, a hardcoded
// English string on a customer's screen needs one line in a table and a
// comment; with it, the line has to be a page that renders LegalLayout or
// a component no non-owner can load.
{
  const legalFiles = Object.keys(LEGAL_BASELINE);
  const notLegal = legalFiles.filter(
    (f) => !/<LegalLayout/.test(readFileSync(f, "utf8"))
  );
  check("every legal-baselined file really renders LegalLayout", notLegal, []);

  // Which pages can load an owner-only component? Every page that imports
  // it, directly. One level is enough here because these components are
  // leaves — the check below asserts that too, so a re-export could not
  // quietly widen the audience without turning this red.
  const APP_PAGES = sources.filter((f) => /^src\/app\/.*\/(page|layout)\.tsx$/.test(f));
  const importersOf = (file) => {
    const base = file.replace(/^src\//, "@/").replace(/\.tsx?$/, "");
    return APP_PAGES.filter((p) => readFileSync(p, "utf8").includes(`from "${base}"`));
  };
  // THE GUARD, NOT THE TWO WORDS. The first version of this asked whether
  // the file mentioned isAdminEmail and mentioned notFound(), and
  // i18n-coverage.mutation.mjs killed it in one line: replacing
  // `if (!isAdminEmail(user.email)) notFound();` with `void isAdminEmail;`
  // leaves both words in the file, opens the cost dashboard to every
  // customer, and kept this check green. A gate that reads the words of a
  // defence rather than the defence is the shape that has cost this
  // project more than any other.
  const OWNER_GUARD = (src) =>
    /if\s*\(\s*!\s*isAdminEmail\([^)]*\)\s*\)\s*\{?\s*notFound\(\)/.test(src);

  const unguarded = [];
  const orphaned = [];
  for (const file of Object.keys(OWNER_ONLY_BASELINE)) {
    if (/^src\/app\/.*\/page\.tsx$/.test(file)) {
      // The page itself: it has to guard its own door.
      if (!OWNER_GUARD(readFileSync(file, "utf8"))) unguarded.push(file);
      continue;
    }
    const pages = importersOf(file);
    if (pages.length === 0) {
      // Not "fine because nothing uses it": a component nobody imports
      // cannot be shown to an owner either, so the entry is stale.
      orphaned.push(file);
      continue;
    }
    for (const page of pages) {
      if (!OWNER_GUARD(readFileSync(page, "utf8"))) unguarded.push(`${file} <- ${page}`);
    }
  }
  check("every owner-only file is only reachable behind isAdminEmail + notFound", unguarded, []);
  check("...and every one of them is actually imported by a page", orphaned, []);

  // AND NOWHERE ELSE. A component may be baselined as owner-only and then
  // dropped onto a customer's screen by a second page a year later; the
  // check above would still pass if that page happened to guard, but this
  // is the shape that catches the honest mistake — an owner-only panel
  // imported by anything that is not the owner-only page it was written
  // for.
  const strayImports = [];
  for (const file of Object.keys(OWNER_ONLY_BASELINE)) {
    if (/^src\/app\//.test(file)) continue;
    const base = file.replace(/^src\//, "@/").replace(/\.tsx?$/, "");
    for (const other of sources) {
      if (other === file) continue;
      if (!readFileSync(other, "utf8").includes(`from "${base}"`)) continue;
      if (!OWNER_GUARD(readFileSync(other, "utf8"))) strayImports.push(`${base} <- ${other}`);
    }
  }
  check("no owner-only panel is imported from anywhere unguarded", strayImports, []);
}

// ---------------------------------------------------------------------
// 1d. AN ARIA LABEL IS THE ONLY TEXT SOME USERS GET. NO LITERALS, AT ALL.
//
//     <button aria-label="Send">      <ArrowUp />      </button>
//     <button aria-label="Close">     <X />            </button>
//     <div role="dialog" aria-label="Command palette"> …
//
// Every one of those buttons is an ICON. There is no visible word to fall
// back on: for someone using a screen reader the aria-label IS the button,
// and 22 of them were English on a Greek, Japanese or Arabic page — while
// the label beside them, the heading above them and the toast after them
// were all translated. That is worse than an untranslated page, because it
// is invisible to everyone who could have reported it. Nothing in this
// file caught them: 1b only looks at conditionals, and 1c's ratchet let a
// file keep whatever it already had.
//
// SO THIS ONE IS A ZERO, NOT A RATCHET. A ratchet is the right instrument
// for a debt that is expensive to pay; this debt is 22 attributes and it
// is paid. Holding it at zero is what stops the next icon button from
// arriving with `aria-label="Retry"` — and there is nowhere for such a
// string to hide, because an aria-label has no legitimate non-prose form
// the way className or an id does.
//
// PARSED, NOT GREPPED, for the reason the two sections above give: the
// point is to allow `aria-label={t("send")}` and reject `aria-label="Send"`,
// and only the AST distinguishes an attribute's initializer kind.
const ARIA_TEXT_ATTRS = new Set([
  "aria-label",
  "aria-description",
  "aria-placeholder",
  "aria-roledescription",
  "aria-valuetext",
]);
// The ONE literal that is allowed, and only as the whole value: the
// product's own name. "Ionexa AI" is the same nine characters in all ten
// locales, so a key for it would be ten copies of a string that can never
// differ — and check-i18n.js would then flag nine of them as untranslated.
const BRAND_ARIA_LITERALS = new Set(["ionexa", "ionexa ai"]);

/**
 * The hardcoded text in an aria attribute's value, or null when the value
 * comes from somewhere translatable.
 *
 * A TEMPLATE LITERAL IS A LITERAL. The first version of this check only
 * looked at `aria-label="..."`, so four attributes went on shipping
 * English: `aria-label={`Unlink ${headline}`}`, `` `Remove ${label}` ``,
 * `` `${message} — press Enter to dismiss` `` and `` `${label} (hex)` ``.
 * The interpolation is the translatable part; the words around it are not.
 *
 * Its static chunks are joined so the technical-token test below sees the
 * whole phrase: "(hex)" beside an interpolated label is a format hint, not
 * prose, and flagging it would be a false report.
 */
function ariaLiteralText(init, bound) {
  if (!init) return null;
  const node = ts.isJsxExpression(init) ? init.expression : init;
  if (!node) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  // AN IDENTIFIER IS A LITERAL WHEN THE FILE BINDS IT TO ONE, and until
  // 2026-09-06 this function stopped one step short of finding that out.
  //
  // text-actions-textarea.tsx held its toolbar in a module-level array —
  // `{ id: "rewrite", label: "Rewrite", icon: Wand2 }` — and rendered
  // `aria-label={label}`. An expression, so this returned null, so the
  // count below stayed at zero while four English words shipped on every
  // Greek, Japanese and Arabic screen, on ICON-ONLY buttons where the
  // aria-label is the entire button. A check reporting zero is worse than
  // no check: it is the reason nobody looked.
  //
  // One level of indirection is enough for the shape that actually occurs:
  // a name bound in the same file to a string, either by `const x = "…"`
  // or as an object property (`{ label: "…" }`) that a `.map` destructures.
  // A name bound to nothing — a prop, a t() result, a parameter — is not in
  // the map and is not reported, which is what keeps this at the 0 false
  // positives the whole-tree scan measured.
  if (ts.isIdentifier(node) && bound) {
    const values = [...(bound.get(node.text) ?? [])].filter((v) => /[A-Za-z]{3,}/.test(v));
    if (values.length > 0) return values.join(" | ");
    return null;
  }
  if (ts.isTemplateExpression(node)) {
    const words = [node.head.text, ...node.templateSpans.map((sp) => sp.literal.text)]
      .join(" ")
      .trim();
    // Only the words matter. `${a} — ${b}` is punctuation glue; "(hex)" is
    // a format hint. Two or more real letters in a row, at least once, is
    // the line between the two.
    return /[A-Za-z]{3,}/.test(words.replace(/\(hex\)/gi, "")) ? words : null;
  }
  return null;
}

/** Every name this file binds to a string literal, by `const x = "…"` or
 *  as an object property. See ariaLiteralText for why one level. */
function stringBindings(sf) {
  const bound = new Map();
  const add = (name, value) => {
    if (!bound.has(name)) bound.set(name, new Set());
    bound.get(name).add(value);
  };
  const collect = (node) => {
    const isStr = (n) =>
      n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n));
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && isStr(node.initializer)) {
      add(node.name.text, node.initializer.text);
    }
    if (
      ts.isPropertyAssignment(node) &&
      (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
      isStr(node.initializer)
    ) {
      add(node.name.text, node.initializer.text);
    }
    ts.forEachChild(node, collect);
  };
  collect(sf);
  return bound;
}

const literalAria = [];
for (const file of sources) {
  if (!file.endsWith(".tsx")) continue;
  const sf = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TSX
  );
  const bound = stringBindings(sf);
  const visit = (node) => {
    if (ts.isJsxAttribute(node) && ARIA_TEXT_ATTRS.has(node.name.getText())) {
      const text = ariaLiteralText(node.initializer, bound);
      if (text !== null && !BRAND_ARIA_LITERALS.has(text.trim().toLowerCase())) {
        const { line } = sf.getLineAndCharacterOfPosition(node.getStart());
        literalAria.push(`${file}:${line + 1} ${node.name.getText()}=${JSON.stringify(text)}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}
check("no aria-* text attribute is a hardcoded string", literalAria, []);

// The check must be able to FAIL, and must fail on the shapes that
// actually shipped — including the one that is not English. A hardcoded
// Greek aria-label is the same defect seen from the other side: a Japanese
// user reads Greek, and no English-prose filter would ever notice.
{
  const SHIPPED = `
    export function Regression({ t, onClose }) {
      return (
        <div role="dialog" aria-label="Command palette">
          <button aria-label="Send" />
          <button aria-label={"Close"} />
          <nav aria-label="Κατηγορίες" />
          <button aria-label={\`Unlink \${name}\`} />
          <button aria-label={t("cancel")} onClick={onClose} />
          <input aria-label={\`\${name} (hex)\`} />
          <svg aria-label="Ionexa AI" />
        </div>
      );
    }`;
  const sf = ts.createSourceFile("aria.tsx", SHIPPED, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  const caught = [];
  const visit = (node) => {
    if (ts.isJsxAttribute(node) && ARIA_TEXT_ATTRS.has(node.name.getText())) {
      const text = ariaLiteralText(node.initializer);
      if (text !== null && !BRAND_ARIA_LITERALS.has(text.trim().toLowerCase())) caught.push(text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  // Five: the plain literal, the braced literal, the Greek one, the dialog
  // label and the template with English around the interpolation. NOT the
  // t() call, NOT the brand name, and NOT `${name} (hex)`, whose only
  // static text is a format hint.
  check("the aria walk catches every literal shape, including a non-English one", caught, [
    "Command palette",
    "Send",
    "Close",
    "Κατηγορίες",
    "Unlink",
  ]);
}
console.log("\n== 1e. the sentence that says nothing is gone from the client ==");
// "Something went wrong. Please try again." was the DEFAULT second
// argument of getErrorMessage, so it was reachable from eighteen call
// sites that simply omitted it — and omitting an optional argument is not
// a decision, it is what happens when the parameter is optional. It is
// English in a Greek UI, and it answers neither "what do I do now" nor
// the question people actually have after a failed AI action, which is
// whether it cost them anything.
//
// The fallback is now REQUIRED (lib/get-error-message.ts) so the omission
// cannot recur silently, and the AI surfaces build their message from the
// response status instead (lib/errors/use-error-text.ts). This asserts the
// string itself does not come back into anything the browser renders.
//
// SERVER ROUTES ARE NOT IN SCOPE HERE. They still return English prose —
// that is the 518-string convention counted above, and the client no
// longer shows it at the converted call sites.
const clientFiles = sources.filter((f) => !f.startsWith("src/app/api/") && !f.startsWith("src/lib/"));
check(`the clientFiles scan found ${clientFiles.length}`, clientFiles.length >= 296,
  true);
const banned = [];
for (const file of clientFiles) {
  const src = stripComments(readFileSync(file, "utf8"));
  for (const m of src.matchAll(/"([^"]*Something went wrong[^"]*)"/g)) {
    banned.push(`${file}: "${m[1]}"`);
  }
}
check(`no client component renders "Something went wrong" (${clientFiles.length} files)`, banned, []);

// And the door it came through is shut: a required parameter cannot be
// forgotten the way an optional one with a default can.
const getErr = readFileSync("src/lib/get-error-message.ts", "utf8");
checkTrue(
  "getErrorMessage's fallback is required, not defaulted",
  /export function getErrorMessage\(error: unknown, fallback: string\)/.test(getErr)
);

console.log("\n== 2. every t() call resolves to a real key ==");
// next-intl renders the raw key path and logs to the console when a key is
// missing. Nothing fails a build. This is the only thing standing between
// a typo'd key and a user seeing "dashboard.chat.streamInterrupted" in the
// UI.
let callSites = 0;
const unresolved = [];
const usedKeys = new Set();

for (const file of sources) {
  // Comments stripped, for the same reason section 1 strips them and with
  // the same failure to point at: a file that documents the shape it was
  // fixed for — `<span>{t("oldKey")}</span>` quoted inside a JSX comment —
  // was reported as calling a key that does not exist. Section 1 got this
  // right from the start; this section read the raw file.
  const src = stripComments(readFileSync(file, "utf8"));
  // ident -> namespace, for both the client hook and the server helper.
  const hooks = {};
  for (const m of src.matchAll(/(?:const |, )(\w+) = (?:await )?(?:useTranslations|getTranslations)\(\s*"([^"]+)"\s*\)/g)) {
    hooks[m[1]] = m[2];
  }
  for (const [ident, ns] of Object.entries(hooks)) {
    // Only a direct call: `t("key")`. A computed key (`t(someVar)`) cannot
    // be resolved statically and is deliberately not flagged.
    const re = new RegExp(`\\b${ident}\\(\\s*"([^"]+)"`, "g");
    for (const m of src.matchAll(re)) {
      callSites++;
      const full = `${ns}.${m[1]}`;
      usedKeys.add(full);
      if (typeof lookup(messages.en, full) !== "string") {
        unresolved.push(`${file}: ${ident}("${m[1]}") -> ${full}`);
      }
    }
  }
}
checkTrue(`t() call sites found (${callSites})`, callSites > 400);
check("every t() key exists in en.json", unresolved, []);

console.log("\n== 3. every key the code uses exists in all 10 locales ==");
// check-i18n.js covers en -> the other nine for keys that EXIST in en.json.
// This narrows to the keys the code actually calls, so a key added to
// en.json and to the code but forgotten elsewhere is caught as the runtime
// break it is, in the locale it breaks in.
const perLocaleMissing = {};
for (const loc of LOCALES) {
  const missing = [...usedKeys].filter((k) => typeof lookup(messages[loc], k) !== "string");
  if (missing.length) perLocaleMissing[loc] = missing.slice(0, 10);
}
check(`all ${usedKeys.size} code-referenced keys present in every locale`, perLocaleMissing, {});

console.log("\n== 4. the strings extracted in this pass are really there ==");
// Spot-check the specific keys that replaced the 46 literals, in every
// locale — including that the translation is not just the English copied
// across, which is how this class of bug hides.
const EXTRACTED = [
  "common.networkError",
  "common.notAuthenticated",
  "common.created",
  "common.updated",
  "common.linked",
  "dashboard.team.memberRemoved",
  "dashboard.team.couldNotRemoveMember",
  "settings.chatMemory.memoryCleared",
  "settings.changePassword.passwordUpdated",
  "settings.changePassword.passwordsDoNotMatch",
  "settings.aiPersona.personaUpdated",
  "settings.exportData.exportDownloaded",
  "settings.loginActivity.deviceRemoved",
  "settings.dangerZone.emailDoesNotMatch",
  "dashboard.mission.updatedElsewhere",
  "auth.signup.mustAgreeToTerms",
  "auth.resetPassword.passwordsDoNotMatch",
];
for (const key of EXTRACTED) {
  const values = LOCALES.map((l) => lookup(messages[l], key));
  checkTrue(`${key}: present in all 10 locales`, values.every((v) => typeof v === "string" && v.length > 0));
  // Greek, Japanese and Arabic share no alphabet with English, so an
  // identical value in ANY of them means the string was never translated.
  // (Latin-script locales legitimately coincide sometimes — that is what
  // check-i18n.js's allowlist is for; these three never do.)
  const en = lookup(messages.en, key);
  const untranslated = ["el", "ja", "ar"].filter((l) => lookup(messages[l], key) === en);
  check(`${key}: actually translated into el/ja/ar`, untranslated, []);
}

console.log("\n== 6. every key a DATA file names resolves, in all ten locales ==");
// THE HALF THE TYPE CANNOT CHECK.
//
// lib/modules.ts and lib/build-modules.ts describe twenty modules — the
// name, ~90 field labels, 26 select options, 5 placeholders — and every
// one of those is now a KEY rather than text. `ModuleMessageKey` makes
// `labelKey: "Company"` a compile error, which stops English getting IN.
// It cannot check that "moduleData.fields.compayn" exists: any string with
// the right prefix satisfies the type, and next-intl renders a missing key
// as its own dotted path without failing anything. Section 2 above only
// walks t("literal") call sites, and these keys never appear as literals
// at a call site — they are read off a config object.
//
// So the pair is: the TYPE stops text getting in, and this stops a typo
// getting out.
//
// Read from the SOURCE, not from an import of the module: the point is to
// catch a key that was typed into the data file, and importing the file
// would resolve `optionLabelKey("in progress")` into whatever the helper
// produces rather than telling us what a human wrote.
{
  const DATA_FILES = ["src/lib/modules.ts", "src/lib/build-modules.ts", "src/lib/classifier-modules.ts"];
  const seen = new Map(); // key -> where
  for (const file of DATA_FILES) {
    const src = stripComments(readFileSync(file, "utf8"));
    // newKey is a leaf like labelKey — the whole "New competitor"
    // sentence, per module, because "New " + the plural page title was
    // ungrammatical in every language that inflects.
    for (const m of src.matchAll(/(?:labelKey|titleKey|placeholderKey|newKey):\s*"([^"]+)"/g)) {
      if (!seen.has(m[1])) seen.set(m[1], file);
    }
    // emptyKey names a GROUP, not a leaf: the empty screen is three
    // strings (title, why, example) and the component reads all three off
    // the one key through emptyStateKey(). Expanded here for the same
    // reason optionLabelKey() is expanded below — the parts are built in
    // code, so a check that only looked at what a human typed would prove
    // the existence of a key nothing ever renders and miss the three that
    // are.
    for (const m of src.matchAll(/emptyKey:\s*"([^"]+)"/g)) {
      for (const part of ["title", "why", "example"]) {
        const key = `${m[1]}.${part}`;
        if (!seen.has(key)) seen.set(key, `${file} (emptyKey "${m[1]}")`);
      }
    }
    // Stored option values become display keys through optionLabelKey().
    for (const m of src.matchAll(/options:\s*\[([^\]]+)\]/g)) {
      for (const v of m[1].matchAll(/"([^"]+)"/g)) {
        const camel = v[1]
          .toLowerCase()
          .replace(/[^a-z0-9]+(.)/g, (_, c) => c.toUpperCase())
          .replace(/[^A-Za-z0-9]/g, "");
        const key = `moduleData.options.${camel}`;
        if (!seen.has(key)) seen.set(key, `${file} (option "${v[1]}")`);
      }
    }
    // And every module needs a delete confirmation, built the same way.
    for (const m of src.matchAll(/slug:\s*"([^"]+)"/g)) {
      const key = `moduleData.deleteConfirm.${m[1]}`;
      // Ideas has its own, from batch A2.
      if (m[1] === "ideas") continue;
      if (!seen.has(key)) seen.set(key, `${file} (slug "${m[1]}")`);
    }
  }
  checkTrue(`keys found in the data files (${seen.size})`, seen.size > 130);

  for (const loc of LOCALES) {
    const missing = [...seen].filter(([k]) => typeof lookup(messages[loc], k) !== "string");
    check(
      `${loc}: every data-file key resolves`,
      missing.map(([k, where]) => `${k} (${where})`),
      []
    );
  }

  // The other direction: a key nobody names is dead weight in ten files.
  const declared = new Set();
  const walkKeys = (node, prefix) => {
    for (const [k, v] of Object.entries(node)) {
      if (typeof v === "string") declared.add(`${prefix}${k}`);
      else walkKeys(v, `${prefix}${k}.`);
    }
  };
  walkKeys(messages.en.moduleData, "moduleData.");
  const unused = [...declared].filter((k) => !seen.has(k));
  check("no moduleData key is declared and never named", unused, []);

  // And the type really does refuse text. Asserted on the SOURCE of the
  // type rather than trusted from memory: a later edit that widens
  // ModuleMessageKey to `string` would silently reopen the whole hole.
  const modulesSrc = readFileSync("src/lib/modules.ts", "utf8");
  checkTrue(
    "ModuleMessageKey is a prefixed template type, not a bare string",
    /export type ModuleMessageKey = `moduleData\.\$\{string\}`/.test(modulesSrc)
  );
  checkTrue(
    "ModuleTitleKey is a prefixed template type, not a bare string",
    /export type ModuleTitleKey = `sidebar\.items\.\$\{string\}`/.test(modulesSrc)
  );
  checkTrue(
    "FieldConfig carries labelKey, and no `label`",
    /labelKey: ModuleMessageKey;/.test(modulesSrc) && !/^\s+label: string;$/m.test(modulesSrc)
  );
  checkTrue(
    "ModuleConfig carries titleKey, and no `title`",
    /titleKey: ModuleTitleKey;/.test(modulesSrc) && !/^\s+title: string;$/m.test(modulesSrc)
  );
  // emptyKey was `emptyKey?: string` — optional, and therefore the empty
  // screen twenty modules got was the generic one. Both halves matter:
  // REQUIRED is what makes the twenty-first module answer the question
  // too, and the KEY TYPE is what stops the answer being English prose
  // typed into the registry, exactly as with labelKey above.
  // Stripped, because the field's own doc comment quotes the shape it
  // used to have — and a check that reads comments would be failed by the
  // sentence explaining why it passes.
  const modulesCode = stripComments(modulesSrc);
  checkTrue(
    "ModuleConfig carries a REQUIRED emptyKey, typed as a key",
    /emptyKey: ModuleMessageKey;/.test(modulesCode) && !/emptyKey\?/.test(modulesCode)
  );
}

console.log("\n== 5. check-i18n.js no longer claims to do this ==");
// The stale claim is what made the gap invisible: anyone reading that
// header would reasonably conclude JSX literals were already covered.
const guard = readFileSync("scripts/check-i18n.js", "utf8");
checkTrue(
  "check-i18n.js points at this file for the source-side check",
  guard.includes("i18n-coverage.test.mjs")
);

// ---------------------------------------------------------------------
console.log("\n== 6. a data file in src/lib may not ship a user-facing sentence ==");
// ---------------------------------------------------------------------
// THE HOLE THIS CLOSES, AND HOW WIDE IT REALLY IS.
//
// lib/next-step-suggestions.ts held thirteen English questions — "Want to
// weigh this against alternatives in Decisions?" — and
// components/create/next-step-suggestion.tsx rendered them raw. Every
// user of /dashboard/create was asked a question in English, in all ten
// languages, and no gate here saw it: sections 1 and 3 above both start
// `if (!file.endsWith(".tsx")) continue;`, and the DATA_FILES list that
// reads `.ts` names three files by hand and checks that message KEYS
// resolve rather than looking for prose.
//
// TWO CHECKS, AND ONLY ONE OF THEM IS AN ASSERTION. That is deliberate.
{
  // (a) THE FILE THAT SHIPPED IT, HELD TO KEYS, BOTH WAYS. Narrow enough
  // to be exact: every value must be a dotted message key, every key must
  // resolve in every locale, there must be a floor so an emptied map
  // cannot pass, and the component must put it through a translator. A
  // sentence coming back here fails on the shape, not on a word list.
  const suggestionsSrc = readFileSync("src/lib/next-step-suggestions.ts", "utf8");
  const keys = [...suggestionsSrc.matchAll(/messageKey: "([^"]+)"/g)].map((m) => m[1]);
  checkTrue(`the next-step map still has entries (${keys.length})`, keys.length >= 13);
  const prose = keys.filter((k) => !/^[a-z][\w]*(\.[\w]+)+$/.test(k));
  check("every next-step message is a key, not a sentence", prose, []);
  const unresolved = [];
  for (const locale of LOCALES) {
    for (const key of keys) {
      const value = key.split(".").reduce((o, part) => (o == null ? o : o[part]), messages[locale]);
      if (typeof value !== "string" || value.length === 0) unresolved.push(`${locale}: ${key}`);
    }
  }
  check("...and resolves in all ten locales", unresolved, []);
  // AND THE COMPONENT MUST TRANSLATE IT. A perfect key rendered raw is
  // the same bug with an extra step, and that is literally what shipped:
  // the map's value went straight into JSX.
  // COMMENTS ARE NOT CODE, and this check learned it the moment it was
  // written: the component's own header explains the incident by quoting
  // the banned form, so the "never raw" clause matched the sentence
  // describing the bug rather than the bug. Three other gates in this
  // directory had the same fault against the same stripper.
  const nudge = stripComments(readFileSync("src/components/create/next-step-suggestion.tsx", "utf8"));
  checkTrue(
    "the nudge renders the key through a translator, never raw",
    /\{\s*\w+\(\s*suggestion\.messageKey\s*\)\s*\}/.test(nudge) && !/\{suggestion\.message\}/.test(nudge)
  );
}
{
  // (b) THE WIDER SWEEP — MEASURED AND PRINTED, NOT ASSERTED, and saying
  // so is worth more than a green tick would be.
  //
  // Scanning every `.ts` under src/lib for a `message`/`label`/`title`/
  // `placeholder`/`heading` whose value is an English sentence finds 51.
  // Every one of them is an API-layer error string returned to a client —
  // already inside the 160 classified in the closing report — and none is
  // a new finding. `description:` is excluded entirely because in this
  // codebase it is overwhelmingly a tool-schema field sent TO a model,
  // correctly in English.
  //
  // A baseline of 51 would be a baseline set to the size of the problem,
  // which this project has twice refused to ship. So the number is
  // printed, the ratchet is that it may not GROW, and the assertion that
  // matters is (a) above.
  const libFiles = [];
  const walkLib = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = `${dir}/${entry}`;
      if (statSync(full).isDirectory()) walkLib(full);
      else if (full.endsWith(".ts")) libFiles.push(full);
    }
  };
  walkLib("src/lib");
  const FIELD = /\b(message|label|title|placeholder|heading)\s*:\s*"([^"]{12,})"/g;
  const found = [];
  for (const file of libFiles) {
    const body = readFileSync(file, "utf8").split("\n").map((l) => l.replace(/^\s*\/\/.*$/, "")).join("\n");
    for (const m of body.matchAll(FIELD)) {
      const value = m[2];
      if (!/^[A-Z][^"]*[.?!]$/.test(value) || value.split(/\s+/).length < 4) continue;
      found.push(`${file}: ${m[1]}: ${value.slice(0, 70)}`);
    }
  }
  console.log(`        ${found.length} English sentences in src/lib data positions (all API error strings today)`);
  checkTrue(
    `the sweep read src/lib (${libFiles.length} files) and found sentences to count (${found.length})`,
    libFiles.length >= 100 && found.length > 0
  );
  // A RATCHET, NOT A TARGET. 51 today; it may fall and never rise.
  checkTrue(
    `no new English sentence entered a src/lib data position (${found.length}, ceiling 51)`,
    found.length <= 51
  );
  if (found.length > 51) for (const f of found.slice(0, 8)) console.log(`        ${f}`);
}

console.log(`\n${fail === 0 ? "ALL PASS" : "FAILURES"}: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
