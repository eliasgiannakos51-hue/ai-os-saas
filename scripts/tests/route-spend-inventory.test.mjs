// A ROUTE THAT SPENDS AND IS NOT IN THE BILLING SYSTEM AT ALL.
//
// WHY THIS IS NOT billing-coverage.test.mjs. That file inventories every
// messages.create / messages.stream in the tree and fails on one that does
// not say how it bills. It is a good gate and it caught real things. But
// the question it asks is "do you settle correctly", and a route that does
// not settle at all is not asked it — it is not a participant. The gate
// covers the ones who showed up.
//
// Measured on 2026-09-16, that blind spot held five routes. Every one of
// them was outside the set billing-coverage iterates, so no assertion in
// that file had an opinion about any of them, and it passed at full
// strength throughout:
//
//   mission/[id]/pdf, research/[id]/pdf, presentations/[id]/pdf and
//   presentations/[id]/pptx rendered a document server-side, per request,
//   with no reservation, no rate limit and no cache — and the .pptx one
//   downloads every slide photo first (lib/presentations/images.ts).
//
//   POST /api/notifications/channels sent a message to an address the
//   CALLER supplies, unbounded, while /api/delivery-channels — the same
//   action, one directory away — had been rate limited on scope
//   delivery_channel_test since it was written. Nothing compared them.
//
// SO THIS GATE ASKS THE OTHER QUESTION: of every route that spends
// ANYTHING — a model call, a paid third-party API, egress, or CPU that
// scales with the input — which ones enter the billing system, and for
// the ones that do not, is the reason written down?
//
// HOW A ROUTE SATISFIES IT. Either reserveCredits/settleReservation is
// reachable from it within one import hop, in which case it is settled and
// needs no entry here; or it is DECLARED below with a bound and a reason.
// A declared bound is VERIFIED, not taken: "limited" fails if the
// checkRateLimit disappears.
//
// Run: node scripts/tests/route-spend-inventory.test.mjs
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { callsThroughImport } from "./lib/one-hop.mjs";

const ROOT = process.cwd();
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
function checkTrue(name, cond, detail) {
  check(name, Boolean(cond), true);
  if (!cond && detail) console.log(`        ${detail}`);
}

// ---------------------------------------------------------------------
// The module graph. Routes delegate, so a marker in the route file alone
// would miss every feature whose spending lives one import away — which
// is most of them.
// ---------------------------------------------------------------------
function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const p = path.join(dir, entry);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(entry)) out.push(path.relative(ROOT, p));
  }
  return out;
}
const FILES = walk(path.join(ROOT, "src"));
const KNOWN = new Set(FILES);
const SOURCE = new Map(FILES.map((f) => [f, readFileSync(path.join(ROOT, f), "utf8")]));

function resolveLocal(fromFile, spec) {
  let base;
  if (spec.startsWith("@/")) base = path.join("src", spec.slice(2));
  else if (spec.startsWith(".")) base = path.normalize(path.join(path.dirname(fromFile), spec));
  else return null;
  for (const candidate of [base + ".ts", base + ".tsx", path.join(base, "index.ts"), path.join(base, "index.tsx")]) {
    if (KNOWN.has(candidate)) return candidate;
  }
  return null;
}

const IMPORT_SPEC =
  /(?:^|\n)\s*(?:import|export)[\s\S]*?from\s*["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)/g;
const DEPS = new Map();
for (const f of FILES) {
  const found = new Set();
  for (const m of SOURCE.get(f).matchAll(IMPORT_SPEC)) {
    const resolved = resolveLocal(f, m[1] || m[2]);
    if (resolved) found.add(resolved);
  }
  DEPS.set(f, [...found]);
}

// EVERY route imports logApiError, which alerts the operator by email when
// something throws. Left in the graph it makes 71 of 136 routes look like
// third-party-API spenders at depth 3, which is a precision of about zero.
// It is a cost on the ERROR path, not work anyone asked for.
const OPERATIONAL = new Set([
  "src/lib/log-error.ts",
  "src/lib/email/error-alert.ts",
  "src/lib/resend.ts",
  "src/lib/diag.ts",
]);

const MAX_DEPTH = 3;
function reachableFrom(entry) {
  const depthOf = new Map([[entry, 0]]);
  const queue = [[entry, 0]];
  while (queue.length) {
    const [file, depth] = queue.shift();
    if (depth >= MAX_DEPTH) continue;
    for (const next of DEPS.get(file) || []) {
      if (OPERATIONAL.has(next)) continue;
      if (!depthOf.has(next)) {
        depthOf.set(next, depth + 1);
        queue.push([next, depth + 1]);
      }
    }
  }
  return depthOf;
}

// ---------------------------------------------------------------------
// THE CLASSIFIER. One copy. The positive controls at the bottom drive
// THIS function rather than re-stating its regexes, because a control that
// re-implements the thing it is controlling passes while the real one is
// broken — measured on charge-sees-input.test.mjs, 2026-09-14.
// ---------------------------------------------------------------------
const SPEND_KINDS = {
  // Tokens, IN BOTH SPELLINGS — and the second one was added on
  // 2026-10-16 because this population was being blinded one file at a
  // time, which is ΛΘ-16's exact shape for the sixth time.
  //
  // Step 1.4 moves every model call from `anthropic.messages.create(` to
  // `runCompletion(`, and the adapters that still name a provider's host
  // are loaded with a DYNAMIC import (ΛΘ-17), so the graph walk below
  // does not follow them. A route that moved therefore stopped reaching
  // a model call as far as this file could see — silently, while still
  // spending exactly as many tokens as before. It was caught by the
  // claim table a few lines down naming research/[id]/continue, not by
  // the floor: 49 routes is a long way above 20, so the floor would have
  // let the whole population drain first.
  model: /\bmessages\s*\.\s*(create|stream)\s*\(|\brunCompletion\s*\(|generativelanguage\.googleapis\.com|api\.groq\.com|api\.openai\.com/,
  audio: /api\.elevenlabs\.io/,
  image_api: /api\.unsplash\.com/,
  oauth_api: /gmail\.googleapis\.com|www\.googleapis\.com\/(calendar|drive)|googleapis\.com\/(gmail|calendar)/,
  webhook_out: /hooks\.slack\.com|slack\.com\/api|api\.telegram\.org|discord\.com\/api/,
  // CPU that scales with the document: a PDF render, a deck build, an
  // image resize. Not free merely because no invoice arrives for it.
  compute: /from "sharp"|from "@react-pdf\/renderer"|from "pptxgenjs"/,
  // Egress and storage: every read of an object is bytes off the bucket.
  volume: /\.storage\s*\n?\s*\.from\s*\(/,
};
// A CALL, not a mention. `estimate.reserveCredits` is a NUMBER — the size
// of the hold to take — and four routes read it without taking one
// themselves (they pass it to startJob, which does). Matching the bare
// name counted those as inside the system for the right reason by
// accident, and would have counted a route that merely logged the figure
// for no reason at all.
const RESERVES = /\breserveCredits\s*\(|\bsettleReservation\s*\(/;
const LIMITS = /checkRateLimit/;

/** What a route spends and what bounds it. `reached` is injectable so the
 *  controls below can exercise this function on files of their choosing
 *  instead of describing what it would have said. */
function classifyRoute(route, reached = reachableFrom(route)) {
  const kinds = [];
  let reserved = null;
  let limited = null;
  for (const [file, depth] of reached) {
    const text = SOURCE.get(file) || "";
    for (const [kind, re] of Object.entries(SPEND_KINDS)) {
      if (re.test(text) && !kinds.includes(kind)) kinds.push(kind);
    }
    // Within ONE hop only. A reservation three modules away belongs to
    // some other feature that happens to share a helper; it is not this
    // route entering the billing system.
    if (depth <= 1 && RESERVES.test(text) && reserved === null) reserved = file;
    if (depth <= 1 && LIMITS.test(text) && limited === null) limited = file;
  }
  return { kinds: kinds.sort(), reserved, limited };
}

const ROUTES = FILES.filter((f) => /^src\/app\/api\/.*\/route\.ts$/.test(f));
const shortName = (f) => f.replace("src/app/api/", "").replace("/route.ts", "");

// ---------------------------------------------------------------------
// THE FLOORS. Every assertion below reports a DIFFERENCE — offenders that
// should be empty — and an empty scraper produces an empty offender list
// and a green line. db-migrations.test.mjs had three of those and the
// output was byte-identical with all three replaced by empty collections.
// ---------------------------------------------------------------------
const classified = ROUTES.map((r) => ({ route: r, ...classifyRoute(r) }));
const spending = classified.filter((c) => c.kinds.length > 0);

checkTrue(`the route tree was read (${ROUTES.length} routes)`, ROUTES.length >= 100, "src/app/api yielded almost nothing — the walk or the filter is broken");
checkTrue(`the import graph resolved (${[...DEPS.values()].flat().length} local edges)`, [...DEPS.values()].flat().length >= 500, "no edges means every route classifies as its own file only");
checkTrue(`routes that spend something (${spending.length})`, spending.length >= 40, "the spend classifier matched nothing — every route below would pass vacuously");
for (const kind of Object.keys(SPEND_KINDS)) {
  checkTrue(
    `at least one route spends '${kind}'`,
    spending.some((c) => c.kinds.includes(kind)),
    `no route matched ${SPEND_KINDS[kind]} — a renamed dependency turns this kind off silently`
  );
}
checkTrue(
  `routes that settle (${spending.filter((c) => c.reserved).length})`,
  spending.filter((c) => c.reserved).length >= 20,
  "nothing reaches reserveCredits within one hop — the reserve detector is broken, and every spending route would need an entry below"
);

// ---------------------------------------------------------------------
// THE INVENTORY. A route that spends and does NOT reserve is here, with
// what bounds it instead and why that is the right answer.
//
//   "limited" — free on purpose, bounded by checkRateLimit. VERIFIED three
//               ways: the limiter must be reachable within one hop, the
//               SCOPE it names must be the one written here, and the route
//               must answer 429 somewhere. The scope is checked because
//               two routes sharing one scope share one budget without
//               either of them saying so, and nothing else in the tree
//               would notice.
//   "none"    — free on purpose and unbounded on purpose, with the
//               argument for why an unbounded loop of it costs nothing.
//   "artefact"— does not spend at all. The kind came from a module in its
//               import closure that some OTHER route uses to spend. These
//               are listed rather than filtered, because the filter that
//               removes them is the filter that removes real ones.
// ---------------------------------------------------------------------
const DECLARED = {
  "system-health/templates": { bound: "limited", scope: "template_decide", why: "owner-only (isAdminEmail): the yes or no on an automation or a helper that somebody offered to others, one row read and one written. No model and nothing sent: the webhook it reaches by import belongs to the runner of automations (lib/automations), which it does not run" },
  "translate/glossary": { bound: "none", why: "GET reads the words that stay as they are, out of the person's own memory and business. No model: lib/memory/store.ts, which reads the memory, also holds the question about what a new line replaced (lib/memory/settle.ts), and only a new line asks it" },
  "business/desk": { bound: "limited", scope: "card_desk", why: "the owner of a card turns bookings and questions on or off, and reads who asked: small reads and one row of their own. No model; three hundred an hour" },
  "business/desk/book": { bound: "limited", scope: "card_booking_ip", why: "a customer with no account asks to come: one row, a line in the owner's bell and a push to their own device. No model and no mail; ten an hour from one place and two hundred a day on one card" },
  "business/desk/bookings": { bound: "limited", scope: "card_booking_answer", why: "the owner answers a booking: one row, and one mail to the address that asked, when it left one. No model; two hundred an hour" },
  "waiting": { bound: "none", why: "reads what waits for the person's own yes: at most fifty rows of each kind, under their own policies. No model, nothing made and nothing sent; the number beside Settings asks it at most once a minute (components/waiting/waiting-number.tsx)" },
  "cron/morning": { bound: "none", why: "one note a day to each account that asked for one, in the bell, as a push, and as one Telegram message in the chat that they connected; the day is taken in one statement before anything is sent (lib/morning/send.ts). No model; the run is the scheduler's alone" },
  "import/file": { bound: "limited", scope: "import_file", why: "reads a statement of a bank or a broker, or a list of contacts, and writes its rows after the person has seen them: by rule (lib/import/file-read.ts). No model: lib/import/map-columns.ts, whose check of a mapping it uses, also holds the question that import/csv/analyse asks. So many an hour" },
  "trading/[id]": { bound: "limited", scope: "trade_log", why: "one trade of the person's own: what they wrote about it, and a picture of it up to the size of any file, kept once under their own storage limit. No model; six hundred an hour" },
  "week": { bound: "limited", scope: "week_show", why: "keeps a wish (on, day, hour, where) and says what this week's message would: a dozen small reads of the person's own tables, by rule. No model, nothing kept and nothing sent from here; sixty an hour" },
  "evening": { bound: "limited", scope: "evening_show", why: "keeps a wish (on, hour, where) and says what tonight's note would: a dozen small reads of the person's own tables, written by code. No model, nothing kept and nothing sent from here; sixty an hour" },
  "morning": { bound: "limited", scope: "morning_show", why: "keeps a wish (on, hour, where) and says what this morning's note would: a dozen small reads of the person's own tables, written by code. No model, nothing kept; sixty an hour" },
  "reports": { bound: "limited", scope: "report", why: "keeps what somebody signed in wrote about a problem, and a screenshot drawn again with sharp from at most a megabyte and a half; one line goes to the owner by mail, with none of the words. No model; twenty an hour" },
  "reports/content": { bound: "limited", scope: "report_content", why: "keeps a report of a published page from anybody, and tells the owner by mail that there is one. No model; ten an hour from one place" },
  "admin/reports": { bound: "none", why: "the owner's own list and the owner's own answers: everybody else gets a 404 before anything is read. An answer sends one mail, to who wrote, when the owner presses" },
  // A team's space (2027-01-01, lib/team/space-store.ts): it reads documents and presentations to show or to copy them, and the
  // «compute» is the reader that the PDFs share (lib/pdf/blocks.ts). No model, and nothing is made that was not there.
  "team/write": { bound: "limited", scope: "team_write", why: "a document that several people write at once: what one of them changed is joined to what is there (lib/team/merge.ts, in this process) and one row is written. No model; the page asks every second and a half while others are on it and every five seconds alone, which is what the six thousand an hour are for" },
  "team/thing": { bound: "limited", scope: "team_write", why: "a sheet or a presentation that several people write at once: joined to what is there (lib/team/things.ts, in this process) and kept. No model, no outside call" },
  "team/space": { bound: "limited", scope: "team_share", why: "what a team has in common: rows of names, and one row for each thing put in, a hundred and twenty an hour and three hundred in all" },
  "team/copy": { bound: "limited", scope: "team_copy", why: "one row copied from one account of a team to another, sixty an hour" },
  "team/comments": { bound: "limited", scope: "team_comment", why: "a comment beside something common: one row of text, and a line in the bell of whoever it is for, at most three hundred on a thing; a hundred and twenty an hour" },
  "team/comments/proposal": { bound: "limited", scope: "team_proposal", why: "one section of a common document written again because its comment asked for it: once for each comment, charged as spent to whoever wrote it, after the breaker and the hold (lib/billing/charged-step.ts), and sixty an hour. Putting it in, or leaving it, asks no model" },
  "team/picture": { bound: "limited", scope: "team_picture", why: "one picture out of something common, as it is stored, for somebody who is in the team at this moment; twelve hundred an hour, as many as the pages that hold them ask for" },
  "team/join": { bound: "limited", scope: "team_join", why: "one row that lets one person in, twenty tries an hour; making the link is twenty an hour too" },
  "team/remove": { bound: "limited", scope: "team_remove", why: "takes one person off a team and keeps what they had put in it as the owner's copies: rows that are already there, at most three hundred, once for each person who leaves" },
  "client-links": { bound: "limited", scope: "client_link", why: "makes the address of a customer's page, or takes it back: one row of the person's own, no model and nothing made. What is seen from here is the small logo and the pictures that the page itself serves (lib/client-link/store.ts), which this route never draws; sixty an hour" },
  "client-links/public": { bound: "limited", scope: "client_comment_ip", why: "a customer with no account writes one comment or approves: a row of text and a line in its owner's bell, no model and nothing sent out. Thirty an hour from one place, sixty an hour on one link and two hundred on a link for good" },
  "business/card": { bound: "limited", scope: "business_card", why: "gives the card of a business its address or takes it back: one row of the person's own, no model and nothing made. What is seen from here is the small picture of the logo a visitor's page carries (lib/business/card.ts), which this route never draws; thirty an hour" },
  "checkout": { bound: "limited", scope: "checkout", why: "opens Stripe's own page and asks no model; what goes out is reached through lib/billing/problems.ts, which it asks only what is owed (openProblem) before it sells another plan" },
  "cron/billing-retries": { bound: "none", why: "cron, guarded by CRON_SECRET, acting once a day at ten in Greece; it asks the bank for at most two hundred invoices that are due, each try under its own key at Stripe (lib/billing/problems.ts retryDue), and the message it sends is one for each refusal. There is no model in it and no credits" },
  "telegram/webhook": { bound: "limited", scope: "telegram_webhook", why: "what was written to the bot, answered after the reply: an answer is one of the month's free Chat messages or a chargedStep (lib/telegram/answer.ts), a voice message is reserved and settled as listening (lib/telegram/voice.ts), an agent starts after a press that said its price (lib/telegram/talk.ts), and everything of a day stops at what its person allowed there (telegram_links.daily_credits); three hundred an hour for a chat and sixty for an account on top" },
  "my-stuff/preview": { bound: "limited", scope: "stuff_preview", why: "reads one row of the person's own and signs the address of its picture, its clip or its sound (lib/my-stuff/preview-load.ts); it makes nothing and asks no model — the studios' own file it takes the signing from (lib/footage/make.ts) is what is seen from here. Twelve hundred an hour, which is a list walked from end to end a few times" },
  "editing/cut": { bound: "limited", scope: "edit_cut", why: "each call is a chargedStep two calls down (lib/editing/cut-write.ts writeCut, lib/billing/charged-step.ts), which reserves before the model and settles what it cost; two hundred an hour on top of that" },
  // --- made once for everybody, and kept ---
  "speech/presenters/[id]": { bound: "limited", scope: "presenter_view", why: "one of six ready-made presenters before one of four places in three shapes: drawn the first time anybody needs it and kept in shared/presenters, seventy-two pictures in all and then never again (lib/footage/presenters.ts); after that it reads and makes small a picture that is there" },
  "speech/voices/[id]": { bound: "limited", scope: "speech_sample", why: "a few words in a ready-made voice, spoken once for each voice and language and kept in shared/voices for everybody (lib/footage/voices.ts sampleOf); a voice that is not in the provider's list is not spoken with" },
  "speech/voices": { bound: "limited", scope: "speech_voices", why: "the provider's list of ready-made voices, a GET that generates nothing and is kept in memory for an hour" },
  // --- free because it was already paid for, bounded so it stays free ---
  "mission/[id]/pdf": { bound: "limited", scope: "document_export", why: "a plan already paid for, re-rendered; lib/export-guard.ts" },
  "research/[id]/pdf": { bound: "limited", scope: "document_export", why: "a report already paid for, re-rendered; lib/export-guard.ts" },
  "footage/[id]/pdf": { bound: "limited", scope: "document_export", why: "a film's script already paid for, as a PDF; lib/export-guard.ts" },
  "presentations/[id]/pdf": { bound: "limited", scope: "document_export", why: "a deck already paid for; downloads its own slide photos first" },
  "presentations/[id]/pptx": { bound: "limited", scope: "document_export", why: "same deck, other format; pptxgenjs builds it in this process" },
  "posts/[id]/image": { bound: "limited", scope: "post_image", why: "cuts the set's one picture to a platform's size with sharp, in this process; every view counts against post_image (240 an hour, a set shows up to five), and a download also against document_export" },

  "documents/[id]/docx": { bound: "limited", scope: "document_export", why: "the same document as its PDF, as Word; its own pictures are downloaded first (lib/documents/images.ts), twenty at most" },
  "data-analysis/[id]/report": { bound: "limited", scope: "document_export", why: "the answers already paid for, as a PDF or an Excel file, or written into a document or a deck; no row is read again and no model asked; lib/export-guard.ts" },

  // --- free because the user is spending their own quota, not ours ---
  "weekly-digest": { bound: "none", why: "cron, guarded by CRON_SECRET, once a week (vercel.json, Monday 08:00 UTC); one letter to each person who had a week worth telling (lib/notify/digest.ts) and one to the owner (lib/admin/week.ts). Written from the tables by code, no model" },
  "canvases/[id]": { bound: "limited", scope: "canvases_save", why: "a whiteboard or dashboard read, saved and deleted by whoever has it; the service client is asked whether their team draws on it too, and then nothing is written here. No model" },
  "sheets/[id]": { bound: "limited", scope: "sheets_save", why: "a sheet read, saved and deleted by whoever has it; the service client is asked one thing, whether their team writes it too (lib/team/together-store.ts, commonOf), and then nothing is written here. No model" },
  "presentations/[id]": { bound: "limited", scope: "deck_by_hand", why: "a presentation saved as it was changed by hand; the service client is asked whether their team writes it too, and then nothing is written here. No model" },
  "documents/[id]": { bound: "none", why: "DELETE removes the person's own document, its versions and the pictures it kept (lib/documents/images.ts). Deleting is the cheap direction, a second one finds no row, and refusing it costs them the storage they pay for. PATCH writes the row they typed." },
  "documents/image": { bound: "limited", scope: "document_picture", why: "one picture of the person's own, from their own folder, read on their own client; cached a day by the browser" },
  "files/upload": { bound: "limited", scope: "file_upload", why: "storage counts against the plan's own quota (lib/files), not against credits" },
  "files/register": { bound: "limited", scope: "file_upload", why: "metadata for an object already uploaded; the quota was charged there" },
  "files/[id]/download": { bound: "limited", scope: "file_download", why: "mints a signed URL; the bytes leave Supabase, not this process" },
  "files/[id]/view": { bound: "limited", scope: "file_download", why: "the same signed URL as the download, opened at a page; the same scope, so the two cannot be added together to mint more" },
  "files/[id]": { bound: "none", why: "DELETE removes an object. Deleting is the cheap direction and refusing to delete costs the user storage they are paying for." },
  "images/[id]/download": { bound: "limited", scope: "image_download", why: "mints a signed URL to a picture already paid for; the bytes leave Supabase, not this process" },
  "images/brand": { bound: "limited", scope: "brand_logo", why: "one logo an account keeps, made smaller with sharp in this process and stored under its own one name, so a second replaces the first; thirty an hour" },
  "images/[id]": { bound: "limited", scope: "image_layers", why: "PATCH writes the words and the logo of a picture, or goes back to the one before (600 an hour: a drag is a write); DELETE removes the person's own pictures and their row. Deleting is the cheap direction, and refusing it keeps files they asked to be rid of." },
  "account/export": { bound: "limited", scope: "account_export", why: "behind export-all it reads the person's own stored files through Storage into one .zip (lib/account/export-archive.ts); five exports an hour per account, and each archive capped at EXPORT_FILES_MAX_BYTES and EXPORT_FILES_MAX_COUNT, what does not fit named rather than read" },

  // --- outbound messages: free APIs, but an unbounded relay all the same ---
  "delivery-channels": { bound: "limited", scope: "delivery_channel_test", why: "sends a test message to a caller-supplied address; scope delivery_channel_test" },
  "notifications/channels": { bound: "limited", scope: "notification_channel_test", why: "the same test send, one directory away; scope notification_channel_test" },
  "integrations/[provider]": { bound: "limited", scope: "integration_disconnect", why: "connect/disconnect; scope integration_connect / integration_disconnect" },
  "assistant/state": {
    bound: "none",
    why: "reads only: the person's own rows, and with ?calendar=1 their own Google Calendar, free of charge and within Google's own per-user quota. The Assistant's page asks for the calendar on opening and every five minutes (components/assistant/use-day.ts). A calendar token that has to be refreshed can raise the account's own notification; nothing else is sent.",
  },
  "integrations/[provider]/callback": {
    bound: "none",
    why: "the OAuth redirect. The code it exchanges is single-use and minted by the provider, so a loop of this route exchanges nothing twice; the state parameter is what guards it.",
  },
  "billing/overage": {
    bound: "none",
    why: "the telegram path is three hops away, through cost-alerts: a notification the account holder asked for, sent on a state change rather than per request.",
  },
  "webhooks/stripe": {
    bound: "none",
    why: "a Stripe event verified by signature, not a request anyone else can send. The telegram/discord path is lib/notify/dispatch, reached through lib/team/sync-team-grants.ts (2026-11-05) only when a team member loses the owner's plan: one message per member who lost it and one to the owner, on that state change, never per event.",
  },

  // --- READS AND CRUD, whose spend kind is a closure artefact ---
  // These six surfaced the day the reserve detector was tightened from a
  // mention to a CALL. None of them spends: each imports a module that
  // ALSO holds a provider URL or a storage read for some other route. They
  // are listed rather than filtered out, because the filter that would
  // have removed them is the filter that removes real ones.
  "agents": { bound: "artefact", why: "creates an agent row; the telegram URL is in delivery-channels, which the RUN path uses, not this one" },
  "agents/[id]": { bound: "artefact", why: "edits or deletes an agent row; same closure, same reason as POST /api/agents" },
  "voice/usage": { bound: "artefact", why: "reads a usage counter; the elevenlabs URL is a constant in voice-providers, which this route imports to say whether voice is configured" },
  "websites/storage-usage": { bound: "artefact", why: "sums the bytes the account already stores; the storage read is the sum itself, and it is what the quota screen shows" },
  "integrations/[provider]/connect": { bound: "artefact", why: "mints an OAuth state and redirects; it is rate limited on integration_connect, but nothing here spends, so the limit is not what excuses it" },
  "cron/monthly-credits": { bound: "artefact", why: "cron, guarded by CRON_SECRET; it GRANTS credits rather than consuming anything" },

  // --- automations as boxes (package 30) ---
  // The runner reserves and settles every AI box itself
  // (lib/automations/runner.ts), two hops from these routes; what stops a
  // loop of the ROUTE is named here.
  "automations/flows/[id]/run": { bound: "limited", scope: "automation_run", why: "«Δοκιμή» and «Εκτέλεση τώρα», started by hand; each AI box is held and settled in the runner against the automation's own limit" },
  "automations/events": { bound: "limited", scope: "automation_events", why: "runs the caller's own queued file runs, at most three a call; each AI box is held and settled in the runner" },
  "automations/flows/[id]": { bound: "artefact", why: "edits or deletes the person's own automation row; the telegram URL is in lib/agents/delivery-store.ts, imported to ask WHETHER Telegram is connected" },
  "automations/flows/[id]/active": { bound: "artefact", why: "switches an automation on or off; same closure — it asks whether Telegram and the calendar are connected, it sends nothing" },
  "automations/flows/[id]/undo": { bound: "artefact", why: "puts back the previous version of the boxes; same closure as the edit" },
  "automations/flows/[id]/runs": { bound: "artefact", why: "reads the person's own run history; the closure reaches the delivery store through the shared access module, and nothing is sent" },
  "automations/templates": { bound: "limited", scope: "automation_template", why: "makes the person's own automation from a ready-made row of boxes, no model and no charge; twenty presses an hour and MAX_FLOWS bound it, and the telegram URL is reached only through the shared access module, which asks WHETHER Telegram is connected and sends nothing" },
  "automations/runs/[runId]/cancel": { bound: "artefact", why: "cancels the person's own waiting run in one conditional update; nothing is sent or charged" },
  "cron/automation-flows": { bound: "none", why: "cron, guarded by CRON_SECRET; the caller is Vercel, bounded per tick and per person, and every AI box is held and settled in the runner on the automation's owner" },

  // --- flows (package 36) ---
  "flows": { bound: "limited", scope: "flow_create", why: "makes a project and the row that follows a flow; calls no model and charges nothing — the model and storage in its closure are the image tool's, imported to ask whether pictures are available to this person" },

  // --- account deletion (2026-10-08) ---
  "delete-account/confirm": { bound: "limited", scope: "delete_account_confirm", why: "lists and removes the person's own files through the Storage API (lib/account/erase-storage.ts), once per single-use token claimed before any storage call; scope delete_account_confirm, ten an hour per address" },
  "cron/execute-deletions": { bound: "none", why: "cron, guarded by CRON_SECRET and scheduled once a day (vercel.json, 02:00 UTC); it removes, through the Storage API, the files of at most 50 accounts a run (getActionableDeletions), each one whose 30-day grace has ended, and there is no user to charge" },

  // --- not a user-facing route at all ---
  "cron/website-storage-cleanup": { bound: "none", why: "cron, guarded by CRON_SECRET; the caller is Vercel and there is no user to charge" },
  "system-health/files": { bound: "none", why: "owner-only (isAdminEmail); writes and removes one canary object per call" },
  "system-health/keys": { bound: "none", why: "owner-only (isAdminEmail); one free READ per provider (a model or account list, never a generation), so the provider URLs it names are never asked to produce anything" },
  "import/csv/apply": { bound: "limited", scope: "import_apply", why: "scope import_apply; the model call it makes was reserved by import/csv/analyse" },
  // Classified `webhook_out` only because its import closure reaches
  // lib/notify/channels/telegram — which it imports for ONE function,
  // telegramBotUsername(), to build the «Άνοιξε στο Telegram» link. It
  // sends no message and spends no credit: connecting a chat and
  // disconnecting it are both free (the owner's directive 24, κομμάτι 1).
  "telegram/link": {
    bound: "limited",
    scope: "telegram_link_act",
    why: "connects or disconnects one Telegram chat. The bot URL in its closure is lib/notify/channels/telegram, imported only to read the bot's own username for the deep link - nothing is sent from here and no credit is charged. Bounded by checkRateLimit scope telegram_link_act, twenty an hour per account, answering 429.",
  },

  // --- discord bot (agent/discord, 2026-11-07) ---
  // Four routes that call discord.com/api, each free and each bounded by
  // its own checkRateLimit scope — no model, no credit, same shape as the
  // telegram_link_act route above.
  discord: {
    bound: "limited",
    scope: "discord_disconnect",
    why: "«Αποσύνδεση» of one server: the bot calls DELETE /guilds/{id}/members/@me (lib/discord/bot.ts, botLeave) and the account forgets it, through lib/discord/store.ts's ownsGuild/unlinkGuild filtered on the caller's own id. No model, no credit. Bounded by checkRateLimit scope discord_disconnect, twenty an hour per account, answering 429.",
  },
  "discord/connect": {
    bound: "limited",
    scope: "discord_connect",
    why: "redirects to Discord's own OAuth authorize screen with a signed, ten-minute state (lib/discord/signatures.ts); it calls discord.com/api nowhere itself — DISCORD_API lives in lib/discord/rest.ts, imported here only for botPermissionInteger()'s constant. No model, no credit. Bounded by checkRateLimit scope discord_connect, ten an hour per account, answering 429.",
  },
  "discord/callback": {
    bound: "limited",
    scope: "discord_connect",
    why: "the OAuth return leg: exchanges the single-use code at discord.com/api/oauth2/token, asks the bot for the server (GET /guilds/{id}), and registers the slash command — all free Discord API calls, no model and no credit. Shares checkRateLimit scope discord_connect with api/discord/connect, both legs of the same ten-an-hour budget, answering 429.",
  },
  "discord/apply": {
    bound: "limited",
    scope: "discord_apply",
    why: "«Φτιάξ' το στο Discord» and «Αναίρεση»: the only route that changes anything in Discord, through lib/discord/apply.ts's applyBlueprint/undoItems calling discord.com/api box by box. No model is called and nothing is charged — every id it creates is recorded in public.discord_build_items before the next request, so a dropped stream loses no state. Bounded by checkRateLimit scope discord_apply, twenty an hour per account, answering 429.",
  },
};

// ---------------------------------------------------------------------
// 1. Nothing spends outside the system without saying so.
// ---------------------------------------------------------------------
const undeclared = spending
  .filter((c) => !c.reserved && !DECLARED[shortName(c.route)])
  .map((c) => `${shortName(c.route)} [${c.kinds.join(",")}]`);
check(
  "every route that spends either reserves credits or is declared below",
  undeclared,
  []
);
if (undeclared.length) {
  console.log("        Add an entry to DECLARED saying what bounds it, or make it reserve.");
  console.log("        'It does not charge' is an answer to one question; 'what stops a thousand of these'");
  console.log("        is the other, and the four PDF routes answered the first and not the second.");
}

// ---------------------------------------------------------------------
// 2. A declared bound is verified against the tree, not believed.
// ---------------------------------------------------------------------
// A LIMITED ROUTE THAT REFUSES BY REDIRECT, NOT BY STATUS CODE.
// api/discord/callback (agent/discord, 2026-11-07) is Discord's own
// OAuth-return leg: the browser lands here mid-navigation, having already
// left Ionexa's origin and come back, so a JSON 429 would render as a
// blank page rather than anything the person could act on. It refuses
// the same as every other limited route — `if (!limited.allowed) return
// back("rate_limited")` stops the exchange before it starts — just
// through a 303 to /dashboard/discord?discord=rate_limited, read by
// dashboard.discord.flash.rate_limited (already named in limit-texts.
// test.mjs's SAID_ELSEWHERE for this exact route). The literal-429 check
// below is otherwise right across the tree; this is the one route whose
// refusal a status code cannot carry.
const REFUSES_BY_REDIRECT = new Set(["src/app/api/discord/callback/route.ts"]);
// Telegram sends again whatever is not answered 200, so what is over its limit is
// received and then not looked at: the update is dropped before anything is asked.
const REFUSES_IN_SILENCE = { "src/app/api/telegram/webhook/route.ts": /if \(!limit\.allowed\) update = null;/ };

const brokenClaims = [];
for (const [name, entry] of Object.entries(DECLARED)) {
  const found = classified.find((c) => shortName(c.route) === name);
  if (!found) {
    brokenClaims.push(`${name}: declared here but there is no such route`);
    continue;
  }
  if (found.kinds.length === 0) {
    brokenClaims.push(`${name}: declared as spending, but nothing in it spends any more — delete the entry`);
    continue;
  }
  if (entry.bound === "limited") {
    if (!found.limited) {
      brokenClaims.push(`${name}: declared "limited", but no checkRateLimit is reachable within one hop`);
    } else if (!entry.scope) {
      brokenClaims.push(`${name}: declared "limited" without naming the scope it consumes`);
    } else {
      const reach = [...reachableFrom(found.route)].filter(([, d]) => d <= 1).map(([f]) => SOURCE.get(f) || "");
      if (!reach.some((t) => t.includes(`"${entry.scope}"`))) {
        brokenClaims.push(`${name}: declared scope ${entry.scope}, but no reachable file names it`);
      }
    }
    // A limiter whose answer is never acted on is a counter. The route has
    // to be able to refuse.
    if (!/\b429\b/.test(SOURCE.get(found.route) || "") && !REFUSES_BY_REDIRECT.has(found.route) && !REFUSES_IN_SILENCE[found.route]?.test(SOURCE.get(found.route) || "")) {
      brokenClaims.push(`${name}: declared "limited", but the route never answers 429`);
    }
  }
  if (entry.bound === "none" && found.limited) {
    brokenClaims.push(`${name}: declared unbounded, but it IS rate limited now — say "limited"`);
  }
  if (!["limited", "none", "artefact"].includes(entry.bound)) {
    brokenClaims.push(`${name}: bound "${entry.bound}" is not one of limited / none / artefact`);
  }
  if (!entry.why || entry.why.length < 30) {
    brokenClaims.push(`${name}: the reason is too short to be an argument`);
  }
}
check("every declared bound is still true of the tree", brokenClaims, []);

// ---------------------------------------------------------------------
// 3. The inventory does not grow stale in the other direction either.
// ---------------------------------------------------------------------
const nowReserving = Object.keys(DECLARED).filter((name) => {
  const found = classified.find((c) => shortName(c.route) === name);
  return found && found.reserved;
});
check("no declared route has quietly started reserving (remove its entry)", nowReserving, []);

// ---------------------------------------------------------------------
// 3b. A ROUTE THAT REACHES A MODEL CALL AND DOES NOT ITSELF RESERVE.
//
// "Reserving within one hop" is what section 1 accepts, and for most
// routes the hop is their own estimator. For five it is not: three job
// readers, /api/jobs/[id]/continue and /api/research/[id]/continue reach
// reserveCredits through the runner they share, and the hold those
// routes rely on was taken by a DIFFERENT request — the one that started
// the job. So the question "what stops a thousand calls to continue" is
// not answered by the reservation at all.
//
// It is answered by an ATOMIC CLAIM: a conditional UPDATE that flips a
// flag only if it was not already set (`.eq("running", false)` /
// chunk_running), so of a thousand concurrent calls exactly one proceeds
// and the rest find the job already claimed. That is a real bound and it
// was the seventh kind in this tree; a census of bounds is only as honest
// as its list of what counts as one.
//
// Measured 2026-09-17: zero routes reach a model call with nothing
// bounding them.
// ---------------------------------------------------------------------
const CLAIMS = /claimJob\s*\(|claimChunk\s*\(|claim_activation_run|\.eq\(\s*"running"\s*,\s*false\s*\)/;
// "What stops a loop", not "does it reserve". A cron behind CRON_SECRET
// has no caller to loop it; a rate-limited route is bounded whether or
// not it also holds credits. Both were in the first version of this list
// as neither, which called five correct routes unbounded.
const BOUNDS_ITSELF = /\breserveCredits\s*\(|\bstartJob\s*\(|checkRateLimit\s*\(|checkCronAuth\s*\(/;
const modelRoutes = classified.filter((c) => c.kinds.includes("model"));
// A FLOOR THAT IS ACTUALLY NEAR THE NUMBER. It was 20 against a real 49,
// so the population could have lost more than half of itself — which is
// what it was quietly doing — without this line moving. 55 measured
// 2026-10-16, after the router's spelling was added to SPEND_KINDS.model
// above; raise it when the number rises, never lower it to meet a drop.
checkTrue(`routes that reach a model call (${modelRoutes.length})`, modelRoutes.length >= 50,
  "the model detector lost routes — a spelling it does not know, or a graph edge it stopped following");
// AND IT KNOWS BOTH SPELLINGS, driven rather than read: the regex is
// applied to each, so a migration that renames the router cannot leave
// this matching only the SDK.
checkTrue("the model detector sees a call through the router",
  SPEND_KINDS.model.test("const outcome = await runCompletion(request, { userId });"));
checkTrue("...and one straight through the SDK",
  SPEND_KINDS.model.test("await client.messages.create({ model, max_tokens: 10 });"));
checkTrue("...and matches neither on an unrelated call",
  !SPEND_KINDS.model.test("await supabase.from(\"x\").select(\"id\");"));

const CONTINUES_SOMEBODY_ELSES_HOLD = {
  "jobs/[id]/continue": {
    bound: "job_claim",
    why: "the hold was taken by the request that STARTED the job. This one verifies `user.id !== job.user_id`, refuses a job that is not active, and then claimJob does a conditional UPDATE on `running = false`, so concurrent calls resolve to exactly one runner.",
  },
  "research/[id]/continue": {
    bound: "job_claim",
    why: "the same shape one feature over: ownership by `.eq(\"user_id\", user.id)`, a status gate on researching/synthesising, and claimChunk as the compare-and-set. The reservation id is carried on the report row from the request that began it.",
  },
  "jobs/[id]": { bound: "reads_only", why: "a GET that returns one job's status to its owner; the model call is three hops away in the handler the job TYPE names, not in anything this route runs." },
  jobs: { bound: "reads_only", why: "the list of the caller's own jobs; same closure artefact as the single-job read above." },
  "websites/generate": {
    bound: "affordability_then_process",
    why: "it queues rather than generates: the model call and the hold both live in /api/websites/generate/process, against the SAME estimate this route computes. What stops a loop here is hasEnoughCredits — an account that cannot afford the generation is refused before the row is written, so the queue cannot outrun the balance.",
  },
  "speech/[id]": {
    bound: "take_claim",
    why: "the same as footage/[id] below, for a presenter's clips: GET looks at the ones that are being made, each moved on by a conditional UPDATE (lib/footage/make.ts, take), and starts a waiting one only through startClip, which reserves. PATCH writes the person's own plan, free, and DELETE removes it with its files.",
  },
  "footage/[id]": {
    bound: "take_claim",
    why: "GET finishes what api/footage/[id]/shoot asked and held for: it looks at a clip that is being made, and moves each row on by a conditional UPDATE from the state before (lib/footage/make.ts, take), so a page that asks a thousand times keeps and charges a clip once. It starts a clip that is waiting only by the same claim, and that take reserves in startClip. PATCH writes the person's own plan and DELETE removes it.",
  },
  "voice/usage": { bound: "reads_only", why: "reads a usage counter; the provider URL is a constant in voice-providers, imported to say whether voice is configured at all." },
  "voice/live/end": { bound: "reads_only", why: "closes a live voice session and saves the transcript. The model call is autoTitleFromMessage (conversation titling) and hangupLiveCall (a POST to the provider's hangup endpoint, not a generation). All spending was done by start and tick before this route runs; it reserves nothing and generates nothing." },
  "translate/glossary": { bound: "reads_only", why: "reads the person's own memory; the model it reaches by import is asked only when something new is learned (lib/memory/settle.ts), and this route learns nothing." },
  "system-health/keys": { bound: "reads_only", why: "owner-only; one GET per provider to a model or account LIST, never a generation, and only when the owner presses the button. There is no loop to stop." },
};
// ...or through a shared step it calls whose own body reserves
// (scripts/tests/lib/one-hop.mjs; the game routes, lib/games/charge.ts).
const unboundModel = modelRoutes
  .filter((c) => !BOUNDS_ITSELF.test(SOURCE.get(c.route)) && callsThroughImport(SOURCE.get(c.route), /\breserveCredits\s*\(/).length === 0)
  .filter((c) => !CONTINUES_SOMEBODY_ELSES_HOLD[shortName(c.route)])
  .map((c) => shortName(c.route));
check(
  "every route that reaches a model call either reserves, or says what else stops a loop",
  unboundModel,
  []
);

const claimBroken = [];
for (const [name, entry] of Object.entries(CONTINUES_SOMEBODY_ELSES_HOLD)) {
  const found = modelRoutes.find((c) => shortName(c.route) === name);
  if (!found) {
    claimBroken.push(`${name}: declared here but no longer reaches a model call`);
    continue;
  }
  if (BOUNDS_ITSELF.test(SOURCE.get(found.route))) {
    claimBroken.push(`${name}: it bounds itself now — drop the entry`);
  }
  if (entry.bound === "job_claim" && !CLAIMS.test(SOURCE.get(found.route))) {
    claimBroken.push(`${name}: declared bounded by an atomic claim, and there is none`);
  }
  // THE REFUSAL, not the call. A mutant that replaced the call with a
  // `{ ok: true }` literal left the NAME behind in its type annotation,
  // and a presence check went on calling the route bounded. What has to
  // be there is the branch that turns a negative answer into a refusal.
  if (entry.bound === "affordability_then_process") {
    const src = SOURCE.get(found.route);
    // THE REFUSAL ON THE FULL ESTIMATE, paired with the call that made
    // it. This route asks hasEnoughCredits TWICE — once for the tiny
    // clarification precheck and once for the whole generation — so
    // "contains a refusal branch" passed with the second one deleted.
    // What bounds the queue is the second.
    if (!/hasEnoughCredits\s*\(\s*user\.id\s*,\s*estimatedCost[\s\S]{0,120}?if\s*\(\s*!\s*[A-Za-z_$][\w$]*\.ok\s*\)/.test(src)) {
      claimBroken.push(`${name}: declared bounded by an affordability refusal on the full estimate, and that pair is not there`);
    }
  }
  if (!entry.why || entry.why.length < 60) claimBroken.push(`${name}: the reason is too short to be an argument`);
}
check("every claim-bounded route still holds its claim", claimBroken, []);

// ---------------------------------------------------------------------
// 4. POSITIVE CONTROLS — they drive classifyRoute, they do not describe it.
//    A control that re-states the regex passes while the regex is wrong.
// ---------------------------------------------------------------------
const chat = classified.find((c) => shortName(c.route) === "chat");
checkTrue("control: /api/chat classifies as a model spender", Boolean(chat && chat.kinds.includes("model")), "the model detector is not matching the largest model route in the tree");
checkTrue("control: /api/chat classifies as reserving", Boolean(chat && chat.reserved), "the reserve detector is not matching the route that reserves on every message");

const pptx = classified.find((c) => shortName(c.route) === "presentations/[id]/pptx");
checkTrue("control: the .pptx export is seen to spend compute", Boolean(pptx && pptx.kinds.includes("compute")), "pptxgenjs is no longer detected");
checkTrue("control: the .pptx export is seen to be limited, not reserving", Boolean(pptx && pptx.limited && !pptx.reserved), "export-guard.ts is not reachable within one hop of the route");

// A route with no spend of any kind must classify as none, or every
// assertion above is measuring the whole tree rather than the spenders.
const quiet = classified.filter((c) => c.kinds.length === 0);
checkTrue(`control: some routes spend nothing at all (${quiet.length})`, quiet.length >= 10, "EVERY route matched a spend kind — the classifier is matching something ubiquitous");

// And the classifier must actually look at the text it is given: an empty
// reachable set can produce no kinds, which is what makes the floors above
// necessary rather than decorative.
const blind = classifyRoute("src/app/api/chat/route.ts", new Map());
check("control: classifying with nothing reachable finds nothing", blind.kinds, []);

console.log(`\n${fail === 0 ? "ALL PASS" : "FAILURES"}: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
