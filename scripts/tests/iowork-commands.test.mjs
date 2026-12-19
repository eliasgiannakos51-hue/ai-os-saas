// Run: node scripts/tests/iowork-commands.test.mjs
// The commands Pilot may ask a computer for (src/lib/iowork/commands.ts),
// and the three routes that carry them: src/app/api/iowork/commands/route.ts,
// src/app/api/iowork/device/poll/route.ts, src/app/api/iowork/device/result/route.ts.
// The computer checks every command again (apps/iowork/core); this is the early "no".
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";

let pass = 0, fail = 0;
function check(name, ok, detail = "") { if (ok) { pass++; console.log(`  PASS  ${name}`); } else { fail++; console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ""}`); } }

const c = await loadTs("src/lib/iowork/commands.ts");

console.log("\n== 1. only named operations, only label paths ==");
check("an unknown kind is refused (no 'shell', no 'run')", ["shell", "run", "exec", "delete", "", null].every((k) => c.readCommand(k, {}) === null));
check("list with no path lists the allowed folders", c.readCommand("list", { path: "" })?.args.path === "");
check("a label path is kept", c.readCommand("read", { path: "Documents/report.pdf" })?.args.path === "Documents/report.pdf");
check("backslashes become slashes", c.readCommand("read", { path: "Documents\\a\\b.txt" })?.args.path === "Documents/a/b.txt");
for (const bad of ["/etc/passwd", "C:/Windows/system32", "c:\\x", "~/.ssh/id_rsa", "Documents/../../x", "./x", "a\0b", "\\\\server\\share"]) {
  check(`refused: ${JSON.stringify(bad)}`, c.readCommand("read", { path: bad }) === null);
}
check("trash needs a path, never the empty 'everything'", c.readCommand("trash", { path: "" }) === null);
check("copy needs both ends", c.readCommand("copy", { from: "A/x" }) === null && c.readCommand("copy", { from: "A/x", to: "A/y" })?.summary === "copy A/x → A/y");
check("rename takes one plain name", c.readCommand("rename", { path: "A/x", new_name: "../y" }) === null && c.readCommand("rename", { path: "A/x", new_name: "y.txt" }) !== null);
check("write_file is bounded", c.readCommand("write_file", { path: "A/n.txt", text: "x".repeat(1_000_001) }) === null && c.readCommand("write_file", { path: "A/n.txt", text: "hi" }) !== null);
check("undo takes a plan id, not a path", c.readCommand("undo", { plan_id: "../x" }) === null && c.readCommand("undo", { plan_id: "6f1c2e7a-1b2c-4d5e-8f90-123456789abc" }) !== null);

console.log("\n== 2. apps by name, the same alphabet as apps/iowork/core/src/apps.rs ==");
for (const ok of ["Microsoft Excel", "Spotify", "Notepad++", "Τηλεγράφημα"]) check(`app name kept: ${ok}`, c.readCommand("open_app", { name: ok })?.args.name === ok);
for (const bad of ["a & calc", "x\"; rm", "/Applications/X.app", "C:\\cmd.exe", "a|b", "%COMSPEC%", "-a Terminal", "x".repeat(81)]) {
  check(`app name refused: ${JSON.stringify(bad).slice(0, 30)}`, c.readCommand("open_app", { name: bad }) === null);
}
check("reading kinds are exactly list/read/search", [...c.READ_ONLY_KINDS].sort().join() === "list,read,search");

console.log("\n== 3. the token and the clock ==");
check("a bearer token is read", c.bearerToken("Bearer " + "a".repeat(43)) === "a".repeat(43));
check("anything else is not", [null, "", "Basic abc", "Bearer short", "Bearer a b"].every((h) => c.bearerToken(h) === null));
check("a command older than the TTL is stale", c.isCommandStale(new Date(Date.now() - (c.COMMAND_TTL_MINUTES + 1) * 60000).toISOString()));
check("a fresh one is not", !c.isCommandStale(new Date().toISOString()));
check("an unreadable date is stale (refuse, never run)", c.isCommandStale("nope"));

console.log("\n== 4. the routes bind every row to its owner ==");
const create = stripComments(readFileSync("src/app/api/iowork/commands/route.ts", "utf8"));
const poll = stripComments(readFileSync("src/app/api/iowork/device/poll/route.ts", "utf8"));
const result = stripComments(readFileSync("src/app/api/iowork/device/result/route.ts", "utf8"));
const auth = stripComments(readFileSync("src/lib/iowork/device-auth.ts", "utf8"));
check("create: behind the iowork-tool switch", /isFeatureOn\("iowork-tool", user\)/.test(create));
check("create: the command goes through readCommand", /readCommand\(body\.kind, body\.args\)/.test(create));
check("create: the device must be the user's own", /from\("iowork_devices"\)[\s\S]{0,120}\.eq\("user_id", user\.id\)/.test(create));
check("create: the row carries user.id", /insert\(\{ user_id: user\.id, device_id: device\.id/.test(create));
check("read back: only the user's own row", /from\("iowork_commands"\)[\s\S]{0,200}\.eq\("user_id", user\.id\)/.test(create));
check("poll: authenticated by device token", /authenticateDevice\(admin, request\)/.test(poll));
check("poll: only this device's pending rows", /\.eq\("device_id", device\.id\)\s*\.eq\("status", "pending"\)\s*\.order/.test(poll));
check("poll: hands out only rows it moved from pending (no double delivery)", /update\(\{ status: "delivered"[\s\S]{0,160}\.eq\("status", "pending"\)/.test(poll));
check("poll: stale commands expire instead of running late", /status: "expired"[\s\S]{0,200}lt\("created_at", staleBefore\)/.test(poll));
{
  // 2026-12-07: an old copy of the app (no "started" in its poll) kept
  // taking the owner's list ahead of the new one. It gets no commands, and
  // the refusal happens BEFORE the select that hands any out.
  const gate = poll.search(/typeof body\.started !== "boolean"/);
  const hand = poll.search(/update\(\{ status: "delivered"/);
  check("poll: an old copy of the app gets no commands (426 before any is handed out)", gate > 0 && hand > gate && /status: 426/.test(poll.slice(gate, hand)) && /return NextResponse\.json\([\s\S]{0,300}update_required/.test(poll.slice(gate, hand)));
  check("poll: an old copy closes only commands no new copy took in time", /\.eq\("status", "pending"\)\.lt\("created_at", new Date\(now - OLD_COPY_GRACE_MS\)/.test(poll));
  const client = readFileSync("apps/iowork/agent/src/client.rs", "utf8");
  check("the app sends started in every poll", /json!\(\{ "started": started/.test(client));
}
{
  // 2026-12-08, the Stop button: the person's own row (RLS read first),
  // only what is not finished, and the computer is told on its poll.
  const cmds = readFileSync("src/app/api/iowork/commands/route.ts", "utf8");
  const del = cmds.slice(cmds.indexOf("export async function DELETE"));
  check("stop: only the person's own command, read under RLS first", /supabase\.from\("iowork_commands"\)\.select\("id"\)\.eq\("id", id\)\.eq\("user_id", user\.id\)/.test(del) && /if \(!own\) return/.test(del));
  check("stop: only what is not finished becomes cancelled", /status: "cancelled"[\s\S]{0,200}\.in\("status", \["pending", "delivered", "awaiting_approval", "running"\]\)/.test(del));
  check("stop: the computer hears it on its poll", /\.eq\("status", "cancelled"\)[\s\S]{0,200}cancelled: \(stopped \?\? \[\]\)/.test(poll));
}
{
  // 2026-12-10, one press: the desktop app opens IONEXA with its code; the
  // code reaches the PREVIEW only — a link can never connect a computer.
  const dev = readFileSync("src/components/iowork/iowork-devices.tsx", "utf8");
  const auto = dev.slice(dev.indexOf("const autoPreviewed"), dev.indexOf("async function previewCode"));
  check("a code from the link is previewed, never confirmed by itself", /void previewCode\(initialCode\)/.test(auto) && !/confirm/.test(auto.replace(/\/\/.*$/gm, "")));
  const page = readFileSync("src/app/dashboard/iowork/page.tsx", "utf8");
  check("the page takes only a code-shaped ?pair", /\/\^\[A-Za-z0-9-\]\{4,16\}\$\/\.test\(pairRaw\)/.test(page));
  const app = readFileSync("apps/iowork/desktop/src-tauri/src/main.rs", "utf8");
  check("the desktop app opens IONEXA with its code", /\/dashboard\/iowork\?pair=\{\}/.test(app));
}
{
  // 2026-12-12, connect with no code: only a pairing still waiting, asked
  // for from the SAME address as the signed-in person, in its 10 minutes —
  // and binding still needs the person's press (action "confirm").
  const near = readFileSync("src/app/api/iowork/pair/nearby/route.ts", "utf8");
  check("nearby: same address, unclaimed, within the code's life", /\.eq\("requester_ip", ip\)/.test(near) && /\.is\("user_id", null\)/.test(near) && /\.is\("claimed_at", null\)/.test(near) && /PAIRING_TTL_MINUTES \* 60_000/.test(near));
  check("nearby: signed in and on the switch, and it binds nothing", /if \(!user\) return/.test(near) && /isFeatureOn\("iowork-tool", user\)/.test(near) && !/\.update\(|\.insert\(|\.delete\(/.test(near));
  const sh = readFileSync("src/components/pilot/pilot-shell.tsx", "utf8");
  check("the page binds only on the person's press", /onClick=\{\(\) => void joinNearby\(nearby\.code\)\}/.test(sh) && /action: "confirm"/.test(sh.slice(sh.indexOf("const joinNearby"), sh.indexOf("const refuseNearby"))));
}
check("result: only this device's rows", /\.eq\("device_id", device\.id\)/.test(result));
check("result: a final status is never overwritten", /\.not\("status", "in"/.test(result));
check("result: the server cannot be told 'cancelled'/'expired' by the computer", !c.DEVICE_STATUSES.includes("cancelled") && !c.DEVICE_STATUSES.includes("expired"));
check("device auth: looks up the hash, never the token", /eq\("token_hash", hashSecret\(token\)\)/.test(auth));
check("device auth: a token idle 30 days is deleted", /isDeviceIdle\(row\.last_seen_at\)[\s\S]{0,120}delete\(\)/.test(auth));

const mig = readFileSync("supabase/migrations/20261204000000_iowork_commands.sql", "utf8");
check("migration: RLS on, select own only, no client writes", /enable row level security/.test(mig) && /for select using \(auth\.uid\(\) = user_id\)/.test(mig) && /revoke insert, update, delete on public\.iowork_commands from anon, authenticated/.test(mig));
check("migration: the kinds column is bounded and statuses are a closed list", /char_length\(kind\) <= 40/.test(mig) && /status in \('pending'/.test(mig));

console.log("\n== 5. settings, install, uninstall, restart (§9, 2026-12-03) ==");
check("volume 0–100 only", c.readCommand("setting", { name: "volume", value: 40 })?.args.value === "40" && c.readCommand("setting", { name: "volume", value: 101 }) === null && c.readCommand("setting", { name: "volume", value: -1 }) === null);
check("dark mode on/off", c.readCommand("setting", { name: "dark_mode", value: "on" })?.args.value === "on" && c.readCommand("setting", { name: "dark_mode", value: true })?.args.value === "on" && c.readCommand("setting", { name: "dark_mode", value: "maybe" }) === null);
check("no other setting can be named", ["firewall", "filevault", "uac", "password", "updates"].every((n) => c.readCommand("setting", { name: n, value: "off" }) === null));
check("settings pages: ordinary ones only", c.readCommand("open_settings", { page: "Sound" })?.args.page === "sound" && ["privacy", "security", "users", "update", "ms-settings:privacy"].every((p) => c.readCommand("open_settings", { page: p }) === null));
check("the page list matches the computer's (system.rs SETTINGS_PAGES)", (() => { const rs = readFileSync("apps/iowork/core/src/system.rs", "utf8"); const m = rs.match(/pub const SETTINGS_PAGES: &\[&str\] = &\[([\s\S]*?)\];/); return !!m && JSON.stringify([...m[1].matchAll(/"([a-z]+)"/g)].map((x) => x[1])) === JSON.stringify([...c.SETTINGS_PAGES]); })());
for (const bad of ["--source=evil", "-h", "https://evil.example/x.exe", "C:\\x.exe", "a;b", "a && calc", "../x", ""]) {
  check(`package refused: ${JSON.stringify(bad)}`, c.readCommand("install", { package: bad }) === null && c.readCommand("uninstall", { package: bad }) === null);
}
check("a catalogue id is kept", c.readCommand("install", { package: "Valve.Steam" })?.args.package === "Valve.Steam");
check("restart carries nothing and says it counts down", c.readCommand("restart", { now: true })?.summary.includes("60-second countdown") && JSON.stringify(c.readCommand("restart", {}).args) === "{}");
check("open_folder and screenshot take label paths only", c.readCommand("open_folder", { path: "Documents/Invoices" })?.args.path === "Documents/Invoices" && c.readCommand("screenshot", { folder: "Pictures" })?.args.folder === "Pictures" && c.readCommand("open_folder", { path: "/etc" }) === null && c.readCommand("screenshot", { folder: "C:/Windows" }) === null);
check("none of them is a reading kind", ["setting", "open_settings", "install", "uninstall", "restart", "open_folder", "screenshot"].every((k) => !c.READ_ONLY_KINDS.has(k)));

console.log("\n== 6. a paragraph: one batch, one approval (2026-12-04) ==");
{
  const b = c.readCommand("batch", { steps: [
    { kind: "create_dir", args: { path: "Documents/Δοκιμή" } },
    { kind: "screenshot", args: { folder: "Documents/Δοκιμή" } },
    { kind: "open_folder", args: { path: "Documents/Δοκιμή" } },
  ] });
  check("several steps become one batch", b?.kind === "batch" && b.args.steps.length === 3 && b.summary.startsWith("3 steps"));
  check("one bad step refuses the whole list", c.readCommand("batch", { steps: [{ kind: "create_dir", args: { path: "Documents/x" } }, { kind: "read", args: { path: "/etc/passwd" } }] }) === null);
  check("no batch inside a batch", c.readCommand("batch", { steps: [{ kind: "batch", args: { steps: [] } }] }) === null);
  check("an unknown step kind refuses the list", c.readCommand("batch", { steps: [{ kind: "shell", args: { cmd: "rm -rf /" } }] }) === null);
  check("a list of one is just that command", c.readCommand("batch", { steps: [{ kind: "open_app", args: { name: "Spotify" } }] })?.kind === "open_app");
  check("bounded at MAX_BATCH, the same number as wire.rs", c.MAX_BATCH === 1000 && /pub const MAX_BATCH: usize = 1000;/.test(readFileSync("apps/iowork/agent/src/wire.rs", "utf8")) && c.readCommand("batch", { steps: Array(1001).fill({ kind: "list", args: { path: "" } }) }) === null && c.readCommand("batch", { steps: Array(1000).fill({ kind: "list", args: { path: "" } }) })?.kind === "batch");
  check("empty is refused", c.readCommand("batch", { steps: [] }) === null);
}

console.log("\n== 7. the desktop app talks to the IONEXA that answers (2026-12-05) ==");
{
  // ionexa.ai does not answer for the app; a computer pointed there could
  // never pair. The app's default is the same production address the
  // prodtests use.
  const client = readFileSync("apps/iowork/agent/src/client.rs", "utf8");
  const prod = readFileSync("scripts/tests/public-route-speed.prodtest.mjs", "utf8").match(/const BASE = process\.env\.BASE_URL \?\? "([^"]+)"/)?.[1];
  check("the app's default address is production's", !!prod && client.includes(`None => "${prod}"`));
}

console.log("\n== 8. a failure says why (2026-12-06) ==");
{
  // The owner's first «Send it now» said only «It did not happen».
  const shell = readFileSync("src/components/pilot/pilot-shell.tsx", "utf8");
  check("a missing table is named as a migration to run", /code: missing \? "migration_missing" : "failed"/.test(create) && /code === "migration_missing" \? t\("failMigration"\)/.test(shell));
  check("every failure of the send carries a reason", /return patchComputer\(id, "computerFailed", \{ result: \{ reason \} \}\);/.test(shell) && !/patchComputer\(id, "computerFailed", \{ result: null \}\);\s*const commandId/.test(shell));
}


console.log("\n== what a model writes as often as the exact shape (2026-12-14) ==");
check("«skroutz.gr» opens as https://skroutz.gr", c.readCommand("open_url", { url: "skroutz.gr" })?.args.url === "https://skroutz.gr");
check("«http://…» opens as https://…", c.readCommand("open_url", { url: "http://www.public.gr/x" })?.args.url === "https://www.public.gr/x");
check("…but a script address is still refused", c.readCommand("open_url", { url: "javascript:alert(1)" }) === null);
check("write_file takes «content» as well as «text»", c.readCommand("write_file", { path: "Desktop/a.txt", content: "γεια" })?.args.text === "γεια");
const longTask = "Ψάξε ".repeat(1000);
check("an over-long screen task is kept to the limit, not dropped", [...(c.readCommand("screen_task", { task: longTask })?.args.task ?? "")].length === c.IOWORK_LIMITS.task);


console.log("\n== research: finding out on the web, saved as a file (2026-12-15) ==");
const rs = c.readCommand("research", { task: "τιμές AirPods Pro 2 στο Skroutz", path: "Desktop/Τεστ/skroutz.txt" });
check("a research step keeps its task and file", rs?.kind === "research" && rs.args.path === "Desktop/Τεστ/skroutz.txt" && rs.args.task.startsWith("τιμές"));
check("…never without a file or a task", c.readCommand("research", { task: "x" }) === null && c.readCommand("research", { task: " ", path: "Desktop/a.txt" }) === null);
check("…and it goes in a list", c.readCommand("batch", { steps: [{ kind: "research", args: { task: "καιρός Αθήνα", path: "Desktop/καιρός.txt" } }, { kind: "open_folder", args: { path: "Desktop" } }] })?.kind === "batch");
const est = readFileSync("src/app/api/iowork/device/research/route.ts", "utf8");
const r = await loadTs("src/lib/iowork/research.ts");
check(`the searches reserved for are the searches allowed (${r.RESEARCH_SEARCHES})`, new RegExp(`expectedWebSearches: ${r.RESEARCH_SEARCHES},`).test(est) && /ask\(MODEL, RESEARCH_SEARCHES,/.test(est));
check("the computer reads the same kind (wire.rs)", /"research" => \{/.test(readFileSync("apps/iowork/agent/src/wire.rs", "utf8")));


console.log("\n== make_file: Word, Excel, PowerPoint, CSV, PDF, a report — made by IONEXA, saved on the computer (2026-12-17) ==");
for (const [file, ok] of [["Desktop/Προσφορά.docx", true], ["Desktop/Π.xlsx", true], ["Desktop/deck.pptx", true], ["Desktop/t.csv", true], ["Desktop/r.pdf", true], ["Desktop/r.txt", true], ["Desktop/run.command", false], ["Desktop/x.exe", false], ["Desktop/noext", false]]) {
  const made = c.readCommand("make_file", { task: "μια προσφορά", path: file });
  check(`${file}: ${ok ? "a kind IONEXA makes" : "never — not a document"}`, ok ? made?.kind === "make_file" && made.args.path === file : made === null);
}
check("…never without words for what goes in it", c.readCommand("make_file", { task: " ", path: "Desktop/a.docx" }) === null);
check("the computer refuses the same kinds (wire.rs MAKE_KINDS)", /pub const MAKE_KINDS: &\[&str\] = &\["docx", "pdf", "md", "txt", "xlsx", "csv", "pptx", "svg", "png"\];/.test(readFileSync("apps/iowork/agent/src/wire.rs", "utf8")));

console.log("\n== make_file FROM the person's own files: change, translate, compare, type out a photo (2026-12-18) ==");
const m = await loadTs("src/lib/iowork/make.ts");
const from = (sources) => c.readCommand("make_file", { task: "μετάφρασε", path: "Documents/en.docx", sources });
check("one to three of the person's files, kept as label paths", from(["Documents/Προσφορά.docx"])?.args.sources?.[0] === "Documents/Προσφορά.docx" && from(["A/a.pdf", "A/b.xlsx", "A/c.jpg"])?.args.sources.length === 3);
check("…never four, never none, never a single string", from(["A/a.txt", "A/b.txt", "A/c.txt", "A/d.txt"]) === null && from([]) === null && from("A/a.txt") === null);
check("…never a program or a path outside the folders", from(["A/run.command"]) === null && from(["/etc/passwd.txt"]) === null && from(["A/../../x.txt"]) === null);
check("without sources a made file stays as it was", c.readCommand("make_file", { task: "x", path: "A/x.docx" })?.args.sources === undefined);
check("the computer reads the same kinds (wire.rs SOURCE_KINDS)", readFileSync("apps/iowork/agent/src/wire.rs", "utf8").includes(`pub const SOURCE_KINDS: &[&str] = &[${m.SOURCE_KINDS.map((k) => `"${k}"`).join(", ")}];`));
check("…and the same 3 MB for all of them together (agent.rs MAX_SOURCE_BYTES)", m.MAX_SOURCE_BYTES === 3 * 1024 * 1024 && readFileSync("apps/iowork/agent/src/agent.rs", "utf8").includes("pub const MAX_SOURCE_BYTES: u64 = 3 * 1024 * 1024;"));
check("a file the computer writes may be as big as one IONEXA makes, and as a download (ops.rs MAX_WRITE)", m.MAX_MADE_BYTES === 8 * 1024 * 1024 && readFileSync("apps/iowork/core/src/ops.rs", "utf8").includes("pub const MAX_WRITE: usize = 50 * 1024 * 1024;") && readFileSync("apps/iowork/agent/src/download.rs", "utf8").includes("pub const MAX_DOWNLOAD: u64 = 50 * 1024 * 1024;"));
check("«6 διαφάνειες» makes 6, «12 slides» 12, none says 8", m.slidesAsked("Πλάνο με 6 διαφάνειες") === 6 && m.slidesAsked("a 12 slides deck") === 12 && m.slidesAsked("μια παρουσίαση") === 8);
check("…kept within 3–20", m.slidesAsked("1 διαφάνεια") === 3 && m.slidesAsked("50 slides") === 20);
const withSrc = m.taskWithSources("μετάφρασε στα αγγλικά", [{ name: "a.docx", text: "Α".repeat(50_000) }, { name: "b.txt", text: "Β".repeat(50_000) }]);
check("each source is named and gets its share, the second not crowded out", withSrc.includes("«a.docx»") && withSrc.includes("«b.txt»") && withSrc.split("Β").length - 1 === 30_000 && withSrc.includes("(beginning only)"));
check("no sources: the task as it was", m.taskWithSources("x", []) === "x");
const route = stripComments(readFileSync("src/app/api/iowork/device/make/route.ts", "utf8"));
check("the route takes only the files named when confirmed", /sent\.length !== named\.length/.test(route) && /!named\.includes\(f\.name\)/.test(route));
check("…and refuses more than 3 MB of them", /> MAX_SOURCE_BYTES/.test(route));
check("a picture is read with eyes that need vision", /requires: \["vision"\]/.test(route));

console.log("\n== a logo or graphic, drawn as SVG: one plain picture, nothing that runs (2026-12-18) ==");
const svg = await loadTs("src/lib/iowork/svg.ts");
const good = '<svg viewBox="0 0 512 512"><defs><linearGradient id="g"/></defs><rect fill="url(#g)" width="512" height="512"/><use href="#g"/><text>Φούρνος</text></svg>';
const kept = svg.plainSvg("```svg\n" + good + "\n```");
check("a plain drawing is kept, with its namespace added and the fences gone", kept?.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox') && kept.includes("Φούρνος"));
for (const [why, bad] of [
  ["a script", '<svg viewBox="0 0 1 1"><script>x()</script></svg>'],
  ["an event attribute", '<svg viewBox="0 0 1 1" onload="x()"></svg>'],
  ["an event attribute, spaced and upper-case", '<svg viewBox="0 0 1 1"><rect ONCLICK = "x()"/></svg>'],
  ["a javascript: link", '<svg viewBox="0 0 1 1"><a href="javascript:x()"/></svg>'],
  ["a picture from another site", '<svg viewBox="0 0 1 1"><image href="https://evil.example/x.png"/></svg>'],
  ["a style reaching out", '<svg viewBox="0 0 1 1"><rect style="fill:url(https://evil.example/f)"/></svg>'],
  ["HTML inside", '<svg viewBox="0 0 1 1"><foreignObject><div/></foreignObject></svg>'],
  ["an entity", '<!DOCTYPE svg [<!ENTITY x "y">]><svg viewBox="0 0 1 1"></svg>'],
  ["no viewBox (does not scale)", '<svg width="10" height="10"></svg>'],
  ["two drawings", '<svg viewBox="0 0 1 1"></svg><svg viewBox="0 0 1 1"></svg>'],
  ["text around it", 'Here it is: <svg viewBox="0 0 1 1"></svg>'],
]) check(`refused: ${why}`, svg.plainSvg(bad) === null);
check("a .svg and a .png are made, as a drawing (make.ts)", m.makeKindOf("Desktop/Λογότυπο.svg") === "svg" && m.makeKindOf("Desktop/logo.PNG") === "png" && m.MAKER.svg.maker === "graphic" && m.MAKER.png.feature === "iowork_graphic");
check("the computer refuses the same markers before it saves (agent.rs svg_is_plain)", /pub fn svg_is_plain/.test(readFileSync("apps/iowork/agent/src/agent.rs", "utf8")) && /!svg_is_plain\(bytes\)/.test(readFileSync("apps/iowork/agent/src/agent.rs", "utf8")));
check("the drawing prompt forbids copying a brand's logo or a known character", /Never copy or imitate an existing brand's logo/.test(svg.GRAPHIC_SYSTEM_PROMPT));

console.log("\n== many files renamed by one rule, on the computer (2026-12-18) ==");
const rn = (args) => c.readCommand("rename_many", args);
const r1 = rn({ folder: "Pictures/Νάξος", match: "*.jpg", template: "Νάξος 2026 - {n:3}", order: "date", start: 1 });
check("a rule is kept as the computer reads it (start as text)", r1?.args.template === "Νάξος 2026 - {n:3}" && r1.args.order === "date" && r1.args.start === "1" && r1.args.match === "*.jpg");
check("…a find/replace carries its replacement, even an empty one", rn({ folder: "A", find: "_", template: "{name}" })?.args.replace_with === "");
for (const [why, args] of [["a path in the new name", { folder: "A", template: "../x {n}" }], ["no folder", { template: "x" }], ["an unknown case", { folder: "A", case: "shout" }], ["an unknown order", { folder: "A", order: "size" }], ["a negative start", { folder: "A", start: -1 }], ["an empty template", { folder: "A", template: "  " }]]) check(`refused: ${why}`, rn(args) === null);
check("the computer applies it itself, with undo (core rename.rs, ops.rs RenameMany)", /pub fn plan_renames/.test(readFileSync("apps/iowork/core/src/rename.rs", "utf8")) && /Op::RenameMany \{ folder, rule \} =>/.test(readFileSync("apps/iowork/core/src/ops.rs", "utf8")));

console.log("\n== an SEO check of a real page: measured from its HTML, not guessed (2026-12-18) ==");
const seo = await loadTs("src/lib/iowork/seo.ts");
const html = `<!doctype html><html lang="el"><head><title>Φούρνος Ελένη – Ψωμί</title><meta name="viewport" content="width=device-width"><meta property="og:title" content="x"><link rel="canonical" href="https://fournos.gr/"></head><body><h1>Ψωμί κάθε πρωί</h1><h1>Δεύτερο</h1><h2>Τιμές</h2><img src="a.jpg" alt="ψωμί"><img src="b.jpg"><img src="c.jpg" alt=""><a href="/menu">Μενού</a><a href="https://www.fournos.gr/x">x</a><a href="https://maps.google.com">χάρτης</a><a href="#top">πάνω</a><script>var a = "<h1>όχι</h1>"</script><p>Ζεστό ψωμί και γλυκά.</p></body></html>`;
const f = seo.seoFacts("https://fournos.gr/", html);
check("title and its length, the page's language, canonical, viewport, Open Graph", f.title === "Φούρνος Ελένη – Ψωμί" && f.titleLength === 20 && f.lang === "el" && f.canonical === "https://fournos.gr/" && f.viewport && f.openGraph);
check("a missing description is reported as missing", f.description === "" && /meta description: MISSING/.test(seo.seoBrief(f)));
check("two H1 are counted (a script's text is not one)", f.h1.length === 2 && f.h2.length === 1);
check("images without alt text: an empty alt counts as missing", f.images === 3 && f.imagesWithoutAlt === 2);
check("internal links include www. and relative ones; # and other sites apart", f.links.internal === 2 && f.links.external === 1);
check("the page named in the words: https, a bare domain, never a file name", seo.pageInTask("Κάνε SEO στο https://fournos.gr/menu.") === "https://fournos.gr/menu" && seo.pageInTask("έλεγξε το fournos.gr για SEO") === "https://fournos.gr" && seo.pageInTask("γράψε το seo-report.md") === null);
check("an SEO request is recognised in Greek and English", seo.asksForSeo("λέξεις-κλειδιά για το site") && seo.asksForSeo("SEO audit") && !seo.asksForSeo("τιμές στο Skroutz"));
const research = readFileSync("src/app/api/iowork/device/research/route.ts", "utf8");
check("a page's words, without its scripts, with table cells apart", seo.pageText(html).includes("Ζεστό ψωμί και γλυκά") && !seo.pageText(html).includes("var a"));
check("…and any page the person names is read whole for a research step", /if \(page && !seo\)/.test(research) && /pageText\(read\.html\)/.test(research));
check("…but only an address written as one (a bare «node.js» is not fetched unless it is an SEO check)", /const page = seo \|\| \/https\?:\\\/\\\/\|www\\\.\/i\.test\(task\) \? pageInTask\(task\) : null;/.test(research));
check("the research step reads the page through the Rebuild tool's guard and hands the model the measurements", /readPublicHtml\(page\)/.test(research) && /seoBrief\(seoFacts\(read\.url, read\.html\)\)/.test(research) && /content: question/.test(research));

console.log("\n== a file from the web saved in a folder: https, documents and media only (2026-12-18) ==");
const dl = (args) => c.readCommand("download", args);
check("an https address and a folder; a bare domain becomes https", dl({ url: "https://x.gr/menu.pdf", folder: "Downloads" })?.args.url === "https://x.gr/menu.pdf" && dl({ url: "http://x.gr/a.pdf", folder: "Downloads" })?.args.url === "https://x.gr/a.pdf");
check("a name the person gave is kept when it is a document", dl({ url: "https://x.gr/a", folder: "Downloads", name: "Κατάλογος.pdf" })?.args.name === "Κατάλογος.pdf");
for (const [why, args] of [["a program's name", { url: "https://x.gr/a", folder: "D", name: "setup.exe" }], ["an archive's name", { url: "https://x.gr/a", folder: "D", name: "a.zip" }], ["javascript:", { url: "javascript:alert(1)", folder: "D" }], ["no folder", { url: "https://x.gr/a.pdf" }], ["a path as the name", { url: "https://x.gr/a", folder: "D", name: "../x.pdf" }]]) check(`refused: ${why}`, dl(args) === null);
const rustKinds = [.../pub const DOWNLOAD_KINDS: &\[&str\] = &\[([\s\S]*?)\];/.exec(readFileSync("apps/iowork/agent/src/download.rs", "utf8"))[1].matchAll(/"([a-z0-9]+)"/g)].map((m) => m[1]);
check("the same kinds as the computer (download.rs DOWNLOAD_KINDS)", rustKinds.join() === c.DOWNLOAD_KINDS.join(), rustKinds.join());
const prog = await loadTs("src/lib/iowork/progress.ts");
check("a download's saved file gets its «open» button", prog.madeFiles({ kind: "batch", args: { steps: [{ kind: "download", args: { url: "https://x.gr/a.pdf", folder: "Downloads" } }] } }, { steps: [{ status: "done", result: { saved: "Downloads/a.pdf" } }] })[0] === "Downloads/a.pdf");

console.log("\n== personal emails to the people in the person's own list (2026-12-18) ==");
const em = (args) => c.readCommand("email_many", args);
check("a task and 1–3 text files", em({ task: "ευχαριστήριο για την παραγγελία", sources: ["Documents/Πελάτες.xlsx"] })?.args.sources[0] === "Documents/Πελάτες.xlsx");
check("…never a picture, never none, never four", em({ task: "x", sources: ["A/a.jpg"] }) === null && em({ task: "x", sources: [] }) === null && em({ task: "x", sources: ["A/a.csv", "A/b.csv", "A/c.csv", "A/d.csv"] }) === null);
const list = "Όνομα\tEmail\nΜαρία\tmaria@example.gr\nΝίκος\tnikos@example.com";
const listKept = m.keepListEmails([
  { to: "maria@example.gr", subject: "Ευχαριστούμε", body: "Γεια σου Μαρία" },
  { to: "MARIA@example.gr", subject: "x", body: "δεύτερη φορά" },
  { to: "invented@example.gr", subject: "x", body: "δεν είναι στη λίστα" },
  { to: "nikos@example.com?bcc=x@y.z", subject: "x", body: "x" },
  { to: "nikos@example.com", subject: "Ευχαριστούμε", body: "" },
], list);
check("only addresses that ARE in the list, each once, with a text", listKept.length === 1 && listKept[0].to === "maria@example.gr");
check("never more than 25", m.keepListEmails(Array.from({ length: 40 }, (_, i) => ({ to: `p${i}@x.gr`, subject: "s", body: "b" })), Array.from({ length: 40 }, (_, i) => `p${i}@x.gr`).join(" ")).length === 25);
const makeRoute = readFileSync("src/app/api/iowork/device/make/route.ts", "utf8");
check("the route makes them from the confirmed list and keeps only the list's addresses", /\.in\("kind", \["make_file", "email_many", "batch"\]\)/.test(makeRoute) && /keepListEmails\(input\?\.emails, listText\)/.test(makeRoute));
check("the computer opens each through its own mail-link check", /mail_link\(std::slice::from_ref\(to\), subject, body\)/.test(readFileSync("apps/iowork/desktop/src-tauri/src/main.rs", "utf8")));

console.log("\n== IOWork work on a schedule: days and a time in the person's zone (2026-12-18) ==");
const sch = await loadTs("src/lib/iowork/schedule.ts");
const at = (iso) => new Date(iso);
check("Friday 15:00 Athens → next Monday 09:00 Athens is 07:00 UTC (winter)", sch.nextRun([1], 540, "Europe/Athens", at("2026-12-18T13:00:00Z")).toISOString() === "2026-12-21T07:00:00.000Z");
check("…and 06:00 UTC in summer", sch.nextRun([1], 540, "Europe/Athens", at("2027-06-05T10:00:00Z")).toISOString() === "2027-06-07T06:00:00.000Z");
check("later the same day when the time has not come yet", sch.nextRun([5], 1110, "Europe/Athens", at("2026-12-18T13:00:00Z")).toISOString() === "2026-12-18T16:30:00.000Z");
check("exactly at the time: strictly after, so a week on (a run never repeats its slot)", sch.nextRun([5], 900, "Europe/Athens", at("2026-12-18T13:00:00Z")).toISOString() === "2026-12-25T13:00:00.000Z");
check("the morning the clocks go forward", sch.nextRun([0], 540, "Europe/Athens", at("2027-03-27T12:00:00Z")).toISOString() === "2027-03-28T06:00:00.000Z");
check("days and «H:MM» read; a day 7, a day twice or 24:00 refused", JSON.stringify(sch.readSchedule([3, 1], "9:05")) === JSON.stringify({ days: [1, 3], atMinute: 545 }) && sch.readSchedule([7], "09:00") === null && sch.readSchedule([1, 1], "09:00") === null && sch.readSchedule([1], "24:00") === null);
check("a zone the platform does not know is not taken", sch.knownTimeZone("Europe/Athens") === "Europe/Athens" && sch.knownTimeZone("Mars/Olympus") === null);
const schedRoute = readFileSync("src/app/api/iowork/schedules/route.ts", "utf8");
const cronRoute = readFileSync("src/app/api/cron/iowork-schedules/route.ts", "utf8");
check("a schedule is made only from the person's own confirmed command, checked again", /from\("iowork_commands"\)\.select\("id, device_id, kind, args"\)\.eq\("id", body\.commandId\)\.eq\("user_id", user\.id\)/.test(schedRoute) && /readCommand\(command\.kind, command\.args\)/.test(schedRoute));
check("each run: claimed first (a slot never runs twice), steps checked again, IOWork still on", /\.eq\("next_run_at", row\.next_run_at\)/.test(cronRoute) && /readCommand\(row\.kind, row\.args\)/.test(cronRoute) && /isFeatureOn\("iowork-tool", account\.user\)/.test(cronRoute));
check("the cron is scheduled every 15 minutes", /"path": "\/api\/cron\/iowork-schedules",\s*"schedule": "\*\/15 \* \* \* \*"/.test(readFileSync("vercel.json", "utf8")));

console.log("\n== email: written in the computer's mail app, the person presses Send (2026-12-18) ==");
const mail = (args) => c.readCommand("email", args);
check("addresses as a list or «a, b», subject and text kept", mail({ to: "maria@example.gr, nikos@example.com", subject: "Προσφορά", body: "Γεια σας" })?.args.to.length === 2 && mail({ to: ["άννα@παράδειγμα.ελ"], body: "x" })?.args.to[0] === "άννα@παράδειγμα.ελ");
for (const bad of ["a@x.com?bcc=evil@z.com", "a@x.com&cc=b@y.com", "<a@x.com>", "no-at", "a@b", "a@.x.com", "a b@x.com"]) check(`refused address ${JSON.stringify(bad)}`, mail({ to: bad, body: "x" }) === null);
check("never without a text, never to nobody, never to 21", mail({ to: "a@x.com", body: " " }) === null && mail({ to: [], body: "x" }) === null && mail({ to: Array(21).fill("a@x.com"), body: "x" }) === null);
const core = readFileSync("apps/iowork/core/src/system.rs", "utf8");
check("the computer builds the link itself, with only subject and body (system.rs mail_link)", /pub fn mail_link/.test(core) && /mailto:\{\}\?subject=\{\}&body=\{\}/.test(core));
check("the plan may ask for it, and is told the person presses Send", /"email"/.test(readFileSync("src/lib/pilot/ai-plan.ts", "utf8")) && /PERSON presses Send/.test(readFileSync("src/lib/pilot/ai-plan.ts", "utf8")));

console.log(`\n${fail === 0 ? "ALL PASS" : "FAILED"}: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
