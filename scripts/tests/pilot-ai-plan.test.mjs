// Run: node scripts/tests/pilot-ai-plan.test.mjs
// Pilot's fallback (src/lib/pilot/ai-plan.ts, src/app/api/pilot/plan/route.ts):
// what a model may hand back is narrowed to an https page or an app link on
// the allowlist, the route charges like every other model call, and the
// screen asks it only when the rules (src/lib/pilot/intent.ts) did not know.
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";

let pass = 0, fail = 0;
function check(name, ok, detail = "") { if (ok) { pass++; console.log(`  PASS  ${name}`); } else { fail++; console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ""}`); } }

const a = await loadTs("src/lib/pilot/ai-plan.ts");

console.log("\n== 1. the web address ==");
check("https is kept", a.safeWebUrl("https://www.binance.com/en/trade/BTC_USDT") === "https://www.binance.com/en/trade/BTC_USDT");
check("http is upgraded to https", a.safeWebUrl("http://example.com/a") === "https://example.com/a");
for (const bad of ["javascript:alert(1)", "data:text/html,<b>x</b>", "file:///etc/passwd", "blob:https://x.com/1", "https://user:pw@example.com/", "https://localhost/", "ftp://example.com/", "", 42, null]) {
  check(`refused: ${JSON.stringify(bad)}`, a.safeWebUrl(bad) === null);
}

console.log("\n== 2. the app address ==");
check("Spotify search", a.safeAppUrl("spotify:search:drake") === "spotify:search:drake");
check("a Telegram chat", a.safeAppUrl("tg://resolve?domain=grwm") === "tg://resolve?domain=grwm");
for (const bad of ["ms-msdt:/id PCWDiagnostic", "search-ms:query=x&crumb=location:\\\\evil\\share", "ms-word:ofe|u|https://evil/x.docx", "javascript:alert(1)", "file:///C:/x.exe", "vbscript:x", "shell:startup", "tg://resolve?domain=a b"]) {
  check(`refused: ${bad}`, a.safeAppUrl(bad) === null);
}

console.log("\n== 3. the whole answer ==");
const ok = a.readAiPlan({ possible: true, app_name: "Binance", web_url: "https://www.binance.com/en/trade/BTC_USDT", app_url: "ms-msdt:x", steps: ["Άνοιγμα Binance", "", "Ζεύγος BTC/USDT"], note: "Η αγορά γίνεται από σένα." });
check("an open plan keeps the safe parts", ok.kind === "open" && ok.url === "https://www.binance.com/en/trade/BTC_USDT" && ok.appLabel === "Binance");
check("…drops an unsafe app link rather than the whole plan", ok.kind === "open" && ok.appUrl === undefined);
check("…drops empty steps", ok.kind === "open" && ok.stepText.length === 2);
check("…keeps the note", ok.kind === "open" && ok.note === "Η αγορά γίνεται από σένα.");
check("possible:false is unsupported, with its note", a.readAiPlan({ possible: false, note: "x" }).kind === "unsupported" && a.readAiPlan({ possible: false, note: "x" }).note === "x");
check("an unsafe web address makes the plan unsupported", a.readAiPlan({ possible: true, app_name: "x", web_url: "javascript:1", steps: ["a"] }).kind === "unsupported");
check("no steps is unsupported", a.readAiPlan({ possible: true, app_name: "x", web_url: "https://x.com", steps: [] }).kind === "unsupported");
check("garbage is unsupported", a.readAiPlan("nonsense").kind === "unsupported" && a.readAiPlan(null).kind === "unsupported");
check("the prompt forbids paying, sending money, deleting and signing in", /pays, sends money, places an order, deletes anything or signs in/.test(a.pilotSystemPrompt("el")));
check("the prompt forbids inventing ids", /Never invent identifiers/.test(a.pilotSystemPrompt("el")));

console.log("\n== 3b. no note about something nobody read ==");
const g = await loadTs("src/lib/text/greek-keyboard.ts");
const his = "uelv na naoijeis to kanali sto youtube panos moyroy na deis ola t abinteo ai na pareis oloi thn gnosh kai na htn graxcesi sths simeiosies";
check("his command (2026-12-03) is about content nobody here can read", a.asksAboutUnreadable(his, g.decodeGreekKeyboard(his)));
check("…and so is one in Greek and one in English", a.asksAboutUnreadable("κάνε περίληψη του άρθρου", "") && a.asksAboutUnreadable("summarise this video", ""));
check("a recipe is not: the model may write that note", !a.asksAboutUnreadable("κράτα μου σημειώσεις για το πώς φτιάχνεται καρμπονάρα", ""));
check("the prompt says MUST be open, never note", /action MUST be open[\s\S]{0,120}NEVER note/.test(a.pilotSystemPrompt("el")));
// The planner itself is shared with the desktop app's own field (lib/pilot/plan-words.ts); the route is the page's door to it.
const planner = readFileSync("src/lib/pilot/plan-words.ts", "utf8").replace(/\/\/.*$/gm, "");
const routeSrc = planner;
check("the route drops such a note whatever the model said", /read\.kind === "note" && asksAboutUnreadable\(command, decodeGreekKeyboard\(command\)\)[\s\S]{0,120}reason: "content_not_readable"/.test(routeSrc));

console.log("\n== 4. the route ==");
const route = `${readFileSync("src/app/api/pilot/plan/route.ts", "utf8").replace(/\/\/.*$/gm, "")}\n${planner}`;
check("behind the same switch as the page", /isFeatureOn\("iowork-tool", user\)/.test(route));
check("reserves before the call, settles after, releases on nothing", /reserveCredits\(/.test(route) && /settleReservation\(/.test(route) && (route.match(/releaseReservation\(/g) ?? []).length >= 2);
check("the circuit breaker runs first", route.indexOf("checkAiCallAllowed(") < route.indexOf("runCompletion("));
check("the answer is the forced tool, read through readAiPlan", /toolChoice: \{ type: "tool", name: PILOT_AI_TOOL\.name \}/.test(route) && /readAiPlan\(call\.input\)/.test(route));

console.log("\n== 5. the screen asks only when the rules did not know ==");
const shell = readFileSync("src/components/pilot/pilot-shell.tsx", "utf8").replace(/\/\/.*$/gm, "");
check("askModel is called only for an unsupported plan", /if \(plan\.kind === "unsupported"\) void askModel\(/.test(shell));
check("a model's plan waits for Confirm like any other", /settle\(\{\s*status: "awaiting",/.test(shell));
check("402 is said as not enough credits, anything else as a failure", /res\.status === 402\) return settle\(\{ status: "noCredits" \}\)/.test(shell) && /settle\(\{ status: "aiFailed" \}\)/.test(shell));

console.log("\n== 5. on a connected computer (IOWork, 2026-12-03) ==");
{
  const open = a.readAiPlan({ action: "computer", computer_kind: "open_app", computer_args: { name: "Steam" }, steps: ["Άνοιγμα Steam"] });
  check("one named operation is kept", open.kind === "computer" && open.command.kind === "open_app" && open.command.args.name === "Steam");
  check("a kind outside the list is unsupported", a.readAiPlan({ action: "computer", computer_kind: "shell", computer_args: { cmd: "rm -rf /" }, steps: ["x"] }).kind === "unsupported");
  check("an app name carrying a command is unsupported", a.readAiPlan({ action: "computer", computer_kind: "open_app", computer_args: { name: "calc & del /q *" }, steps: ["x"] }).kind === "unsupported");
  check("a full path is unsupported (labels only)", a.readAiPlan({ action: "computer", computer_kind: "trash", computer_args: { path: "C:/Users/x" }, steps: ["x"] }).kind === "unsupported");
  check("no steps falls back to the command's own summary", a.readAiPlan({ action: "computer", computer_kind: "list", computer_args: { path: "" } }).stepText?.[0] === "list the allowed folders");
  check("the prompt names the computer when one is connected, and still plans for it when none is", /"Ηλίας-PC" is connected through the IOWork app/.test(a.pilotSystemPrompt("el", "Ηλίας-PC")) && /has not connected a computer yet; plan computer operations anyway/.test(a.pilotSystemPrompt("el", null)));
  check("the prompt forbids shell text in any field", /Never put commands, scripts or shell text/.test(a.pilotSystemPrompt("el", "PC")));
  check("the route KEEPS a computer plan when no computer is connected (device null)", !/no_computer/.test(route) && /device: aiPlan\.kind === "computer" && device && Date\.now\(\) - Date\.parse\(device\.last_seen_at\) < LISTENING_WITHIN_MS \? \{ id: device\.id, label: device\.label \} : null/.test(route));
  check("…and hands over only a computer that is listening now", /const LISTENING_WITHIN_MS = 90_000;/.test(route));
  check("the route offers only a non-idle device of the user's own", /from\("iowork_devices"\)[\s\S]{0,120}\.eq\("user_id", user\.id\)/.test(route) && /isDeviceIdle\(d\.last_seen_at\)/.test(route));
  check("the screen sends it through api/iowork/commands, never runs it itself", /fetch\("\/api\/iowork\/commands"/.test(shell));
  check("…and says done only when the computer said done", /c\.status === "done"\) return patchComputer\(id, "computerDone"/.test(shell) && !/patchComputer\(id, "computerDone"\)(?!.)/.test(shell));
}

console.log("\n== 6. a paragraph of commands (2026-12-04) ==");
{
  const many = a.readAiPlan({ action: "computer", computer_steps: [
    { kind: "create_dir", args: { path: "Documents/Δοκιμή" } },
    { kind: "screenshot", args: { folder: "Documents/Δοκιμή" } },
    { kind: "open_app", args: { name: "Spotify" } },
  ], steps: ["Φτιάχνω φάκελο", "Παίρνω στιγμιότυπο", "Ανοίγω Spotify"] });
  check("computer_steps become one batch", many.kind === "computer" && many.command.kind === "batch");
  check("one line per step, in the person's words", JSON.stringify(many.stepText) === JSON.stringify(["Φτιάχνω φάκελο", "Παίρνω στιγμιότυπο", "Ανοίγω Spotify"]));
  const wrongCount = a.readAiPlan({ action: "computer", computer_steps: [{ kind: "open_app", args: { name: "A" } }, { kind: "open_app", args: { name: "B" } }], steps: ["only one"] });
  check("…else the steps' own summaries, never a mismatched list", JSON.stringify(wrongCount.stepText) === JSON.stringify(["open A", "open B"]));
  // 2026-12-14: one bad step no longer refuses a list; it is left out and named.
  const oneBad = a.readAiPlan({ action: "computer", computer_steps: [{ kind: "open_app", args: { name: "A" } }, { kind: "shell", args: {} }, { kind: "open_app", args: { name: "B" } }], steps: ["Ανοίγω A", "Τρέχω shell", "Ανοίγω B"] });
  check("a bad step is left out and the rest still goes", oneBad.kind === "computer" && oneBad.command.kind === "batch" && oneBad.command.args.steps.length === 2);
  check("…its line is named in the note and the others keep the person's words",
    JSON.stringify(oneBad.stepText) === JSON.stringify(["Ανοίγω A", "Ανοίγω B"]) && /✗ Τρέχω shell/.test(oneBad.note ?? ""), JSON.stringify(oneBad));
  const mism = a.readAiPlan({ action: "computer", computer_steps: [
    { kind: "research", args: { task: "Τιμές AirPods στο Skroutz", path: "Desktop/s.txt" } },
    { kind: "create_dir", args: { path: "Desktop/Τεστ" } },
  ], steps: ["μία γραμμή μόνο"] });
  check("lines that do not match fall back to the task in the person's words, not «research: …» (2026-12-16)",
    mism.stepText?.[0] === "Τιμές AirPods στο Skroutz", JSON.stringify(mism.stepText));
  check("only bad steps is still unsupported", a.readAiPlan({ action: "computer", computer_steps: [{ kind: "shell", args: {} }], steps: [] }).kind === "unsupported");
  const folded = a.readAiPlan({ action: "computer", computer_steps: [
    { kind: "screen_task", args: { task: "Βρες πτήσεις στο Google Flights" } },
    { kind: "write_file", args: { path: "Desktop/Ρώμη/πτήσεις.txt", content: "x" } },
    { kind: "create_dir", args: { path: "Desktop/Ρώμη" } },
  ], steps: ["Ψάχνω πτήσεις", "Γράφω πτήσεις.txt", "Φτιάχνω φάκελο"] });
  check("a folded save keeps the person's words, joined to its screen line (2026-12-14: they fell back to English)",
    JSON.stringify(folded.stepText) === JSON.stringify(["Ψάχνω πτήσεις → Γράφω πτήσεις.txt", "Φτιάχνω φάκελο"]), JSON.stringify(folded.stepText));
  check("the prompt asks for ALL of them, no limit", /ALL of them in computer_steps/.test(a.pilotSystemPrompt("el", "PC")) && /no limit/.test(a.pilotSystemPrompt("el", "PC")));
}

console.log("\n== 7. a long paragraph reaches the model (2026-12-05) ==");
{
  // The owner's test paragraph was 1116 characters; at MAX_COMMAND 1000 it
  // was refused before any model saw it, and the screen said «could not find
  // an answer». A paragraph of many steps must fit.
  const max = Number(route.match(/export const MAX_COMMAND = (\d+);/)?.[1] ?? 0);
  check("MAX_COMMAND fits a long paragraph of steps (≥ 8000)", max >= 8000);
  check("too long is said as too long, not as «no answer»", /code: "too_long"/.test(route) && /data\?\.code === "too_long"\) return settle\(\{ status: "unsupported", note: t\("tooLong"\) \}\)/.test(shell));
}

console.log("\n== 8. no computer yet: the plan is kept, never a dead end (2026-12-05) ==");
// Since 2026-12-11 a computer that is not LISTENING counts as none: the
// plan waits, and goes by itself once one is (waitForComputer).
check("a computer plan without a listening computer keeps the plan with what to do", /const live = data\.device \? await liveDevice\(\) : null;\s*if \(!live\) \{[\s\S]{0,200}settle\(\{ status: "needsComputer", waitingComputer: waiting \}\);\s*void waitForComputer\(id, waiting\);/.test(shell));
check("«Στείλ' το τώρα» looks for a listening computer and sends the kept plan", /const liveDevice = async[\s\S]{0,200}fetch\("\/api\/iowork\/devices"\)[\s\S]{0,400}LIVE_WITHIN_MS/.test(shell) && /const sendWhenConnected = async[\s\S]{0,120}await liveDevice\(\)[\s\S]{0,800}void sendToComputer\(id, comp\)/.test(shell));
check("the download links come from one place (lib/iowork/downloads.ts)", /IOWORK_DOWNLOADS\.mac/.test(shell) && /IOWORK_DOWNLOADS\.windows/.test(shell));

console.log("\n== 9. a paragraph is never cut to its first step (2026-12-05) ==");
{
  // The owner's 16-step paragraph came back as ONE step, «list the allowed
  // folders»: the prompt said "ONE operation" and "first use list".
  const p = a.pilotSystemPrompt("el", null);
  check("the prompt never asks for ONE operation on the computer", !/with ONE operation/.test(p) && !/first use list/.test(p));
  check("…it asks for EVERY operation, and never to stop at listing folders", /put EVERY operation the person asked for in computer_steps/.test(p) && /Never stop at listing folders/.test(p));
  check("…and says either folder name works", /"Έγγραφα\/…" or "Documents\/…" both work/.test(p));
}

// 2026-12-12: a screen task's findings are written by that task, never
// by a write_file the planner guessed before the task looked at anything.
{
  const plan = a.readAiPlan({ action: "computer", computer_steps: [
    { kind: "create_dir", args: { path: "Desktop/Ρώμη" } },
    { kind: "screen_task", args: { task: "Στο Google Flights: βρες τις 5 φθηνότερες πτήσεις." } },
    { kind: "write_file", args: { path: "Desktop/Ρώμη/πτήσεις.txt", text: "Πτήσεις: (θα συμπληρωθούν)" } },
    { kind: "write_file", args: { path: "Desktop/Ρώμη/σημείωση.txt", text: "known" } },
    { kind: "open_folder", args: { path: "Desktop/Ρώμη" } },
  ] });
  const st = plan.command?.args?.steps ?? [];
  check("a guessed write_file after a screen task is folded into it", st.length === 3 && st[1].kind === "screen_task" && /save_text to "Desktop\/Ρώμη\/πτήσεις\.txt"/.test(st[1].args.task) && /save_text to "Desktop\/Ρώμη\/σημείωση\.txt"/.test(st[1].args.task));
  const lone = a.readAiPlan({ action: "computer", computer_steps: [{ kind: "create_dir", args: { path: "Desktop/b" } }, { kind: "write_file", args: { path: "Desktop/b/a.txt", text: "x" } }] });
  check("a write_file NOT after a screen task stays", (lone.command?.args?.steps ?? [])[1]?.kind === "write_file");
}

console.log(`\n${fail === 0 ? "ALL PASS" : "FAILURES"}: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
