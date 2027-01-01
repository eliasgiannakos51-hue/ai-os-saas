/*
 * THE DESKTOP APP'S WINDOW, IN A REAL BROWSER
 * (docs/design/approved/23-iowork.png; apps/iowork/desktop/ui).
 *
 * Run: node scripts/tests/iowork-window.prodtest.mjs
 *      SHOT_DIR=/tmp/shots node scripts/tests/iowork-window.prodtest.mjs
 *
 * The window's own files under the app's own content policy. The Rust half is stood in for by
 * a small one on this page that keeps the same promises (apps/iowork/agent/tests/agent.rs holds
 * the real one to them): the same commands, the same shapes, the same log lines. No Next build.
 */
import http from "node:http";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { chromiumPath } from "./lib/chromium.mjs";
import { scorer, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const UI = "apps/iowork/desktop/ui";
const csp = JSON.parse(readFileSync("apps/iowork/desktop/src-tauri/tauri.conf.json", "utf8")).app.security.csp;
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };
const server = http.createServer((req, res) => {
  const file = path.join(UI, path.normalize(new URL(req.url, "http://x").pathname === "/" ? "index.html" : new URL(req.url, "http://x").pathname).replace(/^(\.\.[/\\])+/, ""));
  if (req.url === "/favicon.ico") { res.writeHead(204); res.end(); return; }
  let bytes;
  try { bytes = readFileSync(file); } catch { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream", "Content-Security-Policy": csp });
  res.end(bytes);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;

/** The stand-in: runs in the page before the window's own script. */
function rust(seed) {
  const now = () => Math.floor(Date.now() / 1000), heard = [], calls = [], HOME = ["", "Users", "maria"].join("/");
  const state = { paired: true, account: "Μαρία Παπαδάκη", code: null, folders: ["Τιμολόγια 2026", "Προσφορές", "Φωτογραφίες προϊόντων"], waiting: [], stopped: false, trust: true, error: null, ...seed };
  const log = [
    [now() - 86_400 * 2, "old", `read ${HOME}/Παλιά/σημειώσεις.txt`, "done"],
    [now() - 90, "c1", `read ${HOME}/Προσφορές/Τιμοκατάλογος 2026.pdf`, "done"],
    [now() - 80, "c2", `create file ${HOME}/Προσφορές/Προσφορά_Νίκος.docx (2048 bytes)`, "done"],
    [now() - 70, "c3", "read Desktop/x", "refused: this is outside the folders you allowed"],
    [now() - 60, "c4", `list ${HOME}/Τιμολόγια 2026`, "done"],
  ];
  const say = () => heard.forEach((f) => f());
  const files = Array.from({ length: 14 }, (_, i) => `Τιμολόγιο_09${String(i + 2).padStart(2, "0")}.pdf`);
  const plan = { id: "p1", summary: "15 steps: …", screen: false, irreversible: false, steps: 15, needs_folders: [], lines: [{ what: "create_dir", from: "Τιμολόγια 2026/Σεπτέμβριος", to: "" }, ...files.map((f) => ({ what: "move", from: `Τιμολόγια 2026/${f}`, to: "Τιμολόγια 2026/Σεπτέμβριος/" }))] };
  const drop = (id) => { state.waiting = state.waiting.filter((w) => w.id !== id); };
  const answers = {
    status: () => structuredClone(state),
    activity: () => log.map((l) => l.join("\t")),
    folder_counts: () => state.folders.map((label, i) => ({ label, files: [38, 12, 5000, 3][i] ?? 0, more: i === 2 })),
    version_info: () => ({ build: "0a1b2c3", newer: false }),
    ask: async ({ words }) => {
      await new Promise((r) => setTimeout(r, 150));
      if (/σελίδα/.test(words)) return { queued: false, say: "", url: "https://www.gov.gr" };
      if (/άσχετο/.test(words)) throw "IONEXA answered 402 insufficient_credits";
      setTimeout(() => { state.waiting.push(/επανεκκίνηση/.test(words) ? { ...plan, id: "p2", irreversible: true, steps: 1, lines: [{ what: "restart", from: "", to: "" }] } : plan); log.push([now(), /επανεκκίνηση/.test(words) ? "p2" : "p1", /επανεκκίνηση/.test(words) ? "restart the computer (after a 60-second countdown)" : "15 steps", "waiting for approval"]); say(); }, 200);
      return { queued: true, say: /επανεκκίνηση/.test(words) ? "" : "Βρήκα 14 τιμολόγια του Σεπτεμβρίου στο «Τιμολόγια 2026».", url: null };
    },
    approve: ({ id }) => { drop(id); setTimeout(() => { log.push([now(), id, "15 steps", "done after 15 steps"]); say(); }, 250); },
    refuse: ({ id }) => { drop(id); log.push([now(), id, "15 steps", "refused by the person"]); },
    undo_here: ({ plan: p }) => { log.push([now(), "local-1", `undo ${p}`, "done"]); },
    allow_folders: ({ id }) => { state.folders.push("Έγγραφα"); answers.approve({ id }); },
    add_folder: () => { state.folders.push("Έγγραφα"); },
    remove_folder: ({ label }) => { state.folders = state.folders.filter((f) => f !== label); },
    set_trust: ({ on }) => { state.trust = on; },
    stop_all: () => { state.stopped = true; state.waiting.splice(0).forEach((w) => answers.refuse(w)); },
    resume: () => { state.stopped = false; },
    disconnect: () => { state.paired = false; state.account = null; },
    pair_start: () => { state.code = "K7QM-2W9D"; },
    hand_mode: ({ on }) => on,
  };
  window.__TAURI__ = { core: { invoke: async (name, args = {}) => { calls.push([name, args]); if (!answers[name]) throw `no ${name}`; return answers[name](args); } }, event: { listen: async (name, f) => { if (name === "iowork-changed") heard.push(f); return () => {}; } } };
  window.__rust = { state, log, calls, say, plan };
}

const browser = await chromium.launch({ executablePath: chromiumPath() });
/** A desk, and a laptop folded into a tablet: a small window, pressed with a finger. */
const WIDE = { width: 1440, height: 900 }, FOLDED = { width: 460, height: 760 };
async function open({ viewport = WIDE, touch = false, locale = "el-GR", seed = {} } = {}) {
  const context = await browser.newContext({ viewport, hasTouch: touch, locale }), page = await context.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.addInitScript(rust, seed);
  await page.goto(origin, { waitUntil: "networkidle" });
  const shot = async (name) => { if (process.env.SHOT_DIR) { mkdirSync(process.env.SHOT_DIR, { recursive: true }); await page.screenshot({ path: path.join(process.env.SHOT_DIR, `iowork-${name}.png`) }); } };
  const called = (name) => page.evaluate((n) => window.__rust.calls.filter((c) => c[0] === n).map((c) => c[1]), name);
  return { context, page, errors, shot, called, sideways: () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) };
}

try {
  console.log("\n== as approved ==");
  {
    const { page, context, errors, shot, called, sideways } = await open();
    const folders = async () => (await page.locator("#folders li").allInnerTexts()).map((t) => t.replace(/\s+/g, " "));
    check("the folders it may see, with how many files each holds", (await until(async () => (/38/.test((await folders())[0]) ? folders() : null), 5_000))?.length === 3 && /5\.000\+/.test((await folders())[2]), await folders());
    check("whose it is, and that it is connected", /Μαρία Παπαδάκη/.test(await page.locator("#state").innerText()) && (await page.locator("#state").getAttribute("class")).includes("live"));
    const events = async () => (await page.locator("#activity li").allInnerTexts()).map((t) => t.replace(/\s+/g, " "));
    const seen = await events();
    check("today, newest first, in words and not in paths", seen.length === 4 && /Είδε τι έχει ο φάκελος «Τιμολόγια 2026»/.test(seen[0]) && /Μπλοκαρίστηκε: ζήτησε κάτι έξω/.test(seen[1]) && /Έφτιαξε το Προσφορά_Νίκος\.docx/.test(seen[2]) && /Διάβασε «Τιμοκατάλογος 2026\.pdf»/.test(seen[3]) && !seen.join().includes("/Users/"), seen);
    await page.locator("#allActivity").click();
    check("and everything, when it is asked", (await until(async () => ((await events()).length === 5 ? true : null), 3_000)) === true && /σημειώσεις\.txt/.test((await events())[4]));
    await page.locator("#allActivity").click();
    await shot("hello");

    await page.locator("#words").fill("Βάλε τα τιμολόγια του Σεπτεμβρίου σε έναν φάκελο «Σεπτέμβριος».");
    await page.keyboard.press("Enter");
    const card = page.locator(".appr");
    await card.waitFor({ timeout: 5_000 });
    const said = (await page.locator("#said").innerText()).replace(/\s+/g, " ");
    check("the words go, and the answer stands under them", (await called("ask"))[0].words.startsWith("Βάλε τα τιμολόγια") && /Βρήκα 14 τιμολόγια/.test(said) && /έγκρινε/.test(said), said);
    const text = (await card.innerText()).replace(/\s+/g, " ");
    check("what will happen, before it does: every file and where it goes", /Μεταφορά 14 αρχείων σε νέο φάκελο/.test(text) && /Τίποτα δεν διαγράφεται/.test(text) && /Τιμολόγιο_0902\.pdf → Τιμολόγια 2026\/Σεπτέμβριος\//.test(text) && /και 10 ακόμα/.test(text) && (await card.locator(".mv").count()) === 4, text);
    check("it waits, and today says so", /Περιμένει την έγκρισή σου: Μεταφορά 14 αρχείων/.test((await events())[0]), await events());
    await shot("approve");
    await card.getByRole("button", { name: "Δείξε τα όλα" }).click();
    check("all of them, with one press", (await until(async () => ((await card.locator(".mv").count()) === 14 ? true : null), 3_000)) === true);
    check("nothing was approved by any of this", (await called("approve")).length === 0);
    await card.getByRole("button", { name: "Έγκριση" }).click();
    check("approved with one press, and told when it is done", (await called("approve")).length === 1 && Boolean(await until(async () => /Έγινε: Μεταφορά 14 αρχείων/.test(await page.locator("#said").innerText()), 5_000)), await page.locator("#said").innerText());
    await shot("done");
    await page.locator("#said").getByRole("button", { name: "Αναίρεση" }).click();
    check("and taken back with one more", (await called("undo_here"))[0]?.plan === "p1" && Boolean(await until(async () => /Αναιρέθηκε: Μεταφορά 14 αρχείων/.test(await page.locator("#said").innerText()), 5_000)));

    await page.locator("#words").fill("κάνε επανεκκίνηση");
    await page.keyboard.press("Enter");
    await page.locator(".appr").waitFor({ timeout: 5_000 });
    const go = page.locator(".appr").getByRole("button").last();
    await go.click();
    check("what cannot be undone asks twice", (await called("approve")).length === 1 && /ΔΕΝ αναιρείται/.test(await page.locator(".appr").innerText()) && (await go.innerText()) === "Πάτα ξανά για επιβεβαίωση");
    await page.evaluate(() => window.__rust.say());
    await page.waitForTimeout(150);
    check("and a word from the computer in between does not take the question away", (await go.innerText()) === "Πάτα ξανά για επιβεβαίωση");
    await page.locator("#stop").click();
    check("«Stop everything» empties what waits and says that it is stopped", Boolean(await until(async () => (await page.locator(".appr").count()) === 0, 3_000)) && /Σταματημένο/.test(await page.locator("#state").innerText()) && (await page.locator("#stop").innerText()) === "Συνέχεια");
    await shot("stopped");
    await page.locator("#stop").click();

    await page.locator("#words").fill("ποια σελίδα έχει τα πιστοποιητικά");
    await page.keyboard.press("Enter");
    check("a page is named, never opened by itself", Boolean(await until(async () => /https:\/\/www\.gov\.gr/.test(await page.locator("#said").innerText()), 5_000)) && (await page.locator("#said a").count()) === 0);
    await page.locator("#words").fill("κάτι άσχετο");
    await page.keyboard.press("Enter");
    check("a refusal is said where it was asked, in words", Boolean(await until(async () => /Δεν φτάνουν τα credits/.test(await page.locator("#said").innerText()), 5_000)));

    await page.locator("#addFolder").click();
    check("another folder, by the system's own picker", (await until(async () => ((await folders()).length === 4 ? true : null), 3_000)) === true && (await called("add_folder")).length === 1);
    const last = page.locator("#folders li").last();
    await last.hover();
    await last.getByRole("button").click();
    check("taking one away asks once more", (await folders()).length === 4 && (await last.getByRole("button").innerText()) === "Σίγουρα;");
    await last.getByRole("button").click();
    check("and then it is gone", (await until(async () => ((await folders()).length === 3 ? true : null), 3_000)) === true);
    await page.locator(".settings > summary").click();
    await page.locator("#trust").uncheck();
    check("the trust switch and the hands are still here", (await called("set_trust"))[0]?.on === false && (await page.locator("#hands").innerText()) === "Άνοιξε τα χέρια");
    await shot("settings");
    check("inside its window, with no error and nothing against its own policy", (await sideways()) <= 0 && errors.length === 0, errors);
    await context.close();
  }

  console.log("\n== not connected yet, a folder to allow, English, and a narrow window ==");
  {
    const { page, context, errors, shot, called } = await open({ seed: { paired: false, account: null, folders: [] } });
    check("first it is connected: nothing can be asked before", (await page.locator("#words").isDisabled()) && /Σύνδεση με το IONEXA/.test(await page.locator("#pairing").innerText()));
    await page.locator("#pair").click();
    check("with a code for the other side", Boolean(await until(async () => (await page.locator("#code").innerText()) === "K7QM-2W9D", 3_000)) && (await called("pair_start")).length === 1);
    await shot("connect");
    check("no errors", errors.length === 0, errors);
    await context.close();
  }
  {
    const { page, context, errors, shot, called, sideways } = await open({ viewport: FOLDED, touch: true, locale: "en-US", seed: { account: "Maria Papadaki", waiting: [{ id: "n1", summary: "read Documents/a.pdf", screen: false, irreversible: false, steps: 1, needs_folders: ["Documents"], lines: [] }] } });
    const card = page.locator(".appr");
    check("a folder it was not given is asked for by name", /It needs access to: Documents/.test(await card.innerText()) && (await card.getByRole("button", { name: "Approve" }).count()) === 0, await card.innerText());
    await card.getByRole("button", { name: "Allow and continue" }).tap();
    check("and only that press gives it", (await called("allow_folders"))[0]?.id === "n1");
    check("in a narrow window, with a finger, everything is there, one under the other", (await sideways()) <= 0 && (await page.locator("#folders").isVisible()) && (await page.locator("#ask").isVisible()) && errors.length === 0, [await sideways(), errors]);
    await shot("narrow");
    await context.close();
  }
} catch (err) {
  check("the walk reached its end", false, err?.stack ?? String(err));
} finally {
  await browser.close();
  server.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
