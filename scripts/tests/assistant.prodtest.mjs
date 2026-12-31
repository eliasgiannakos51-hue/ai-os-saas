/*
 * THE ASSISTANT, IN THE BUILT APP (the owner, 2026-12-29: a «Jarvis» of
 * his own — «να μιλάς και να κάνει πράγματα στον υπολογιστή και να
 * ψάχνει», each person naming theirs).
 *
 * Run: node scripts/tests/assistant.prodtest.mjs
 *      SKIP_BUILD=1 node scripts/tests/assistant.prodtest.mjs
 *
 * Typed sentences, because a headless browser has no microphone; what a
 * sentence becomes is the same function either way (lib/assistant/decide.ts,
 * held on its own by assistant-decide.test.mjs). Chat, IOWork's planner and
 * IOWork's command wire are answered by the test, so what is checked is the
 * screen's own part: that each kind of sentence goes where it should, that
 * a free answer calls nothing, and that the computer is asked only after a
 * press.
 *
 * Both devices: 1440x900 with a mouse, 390x844 with touch.
 */
import http from "node:http";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import { startMockSupabase, MOCK_USER } from "../lib/mock-supabase.mjs";

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
}

MOCK_USER.user_metadata = { subscription_tier: "growth" };
const supa = await startMockSupabase({
  port: 54391,
  tableRows: { user_credits: [{ user_id: MOCK_USER.id, credits_remaining: 3000, credits_total: 3000 }] },
});
const freePort = () => new Promise((resolve) => {
  const probe = http.createServer();
  probe.listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});
const base = {
  ...process.env,
  NODE_ENV: "production",
  NEXT_PUBLIC_SUPABASE_URL: supa.url,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: supa.anonKey,
  SUPABASE_SERVICE_ROLE_KEY: supa.serviceKey,
  ADMIN_EMAILS: "",
};
const servers = [];
let browser = null;
const cleanup = () => {
  for (const server of servers) { try { if (server?.pid) process.kill(-server.pid, "SIGKILL"); } catch {} }
  try { supa.close(); } catch {}
};
async function start(env) {
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const server = spawn("npx", ["next", "start", "-p", String(port)], { env: { ...env, PORT: String(port), NEXT_PUBLIC_SITE_URL: origin }, stdio: ["ignore", "pipe", "pipe"], detached: true });
  servers.push(server);
  for (let i = 0; i < 90; i++) {
    try { await new Promise((res, rej) => { const r = http.get(`${origin}/api/health`, () => res()); r.on("error", rej); }); return origin; }
    catch { await new Promise((r) => setTimeout(r, 1000)); }
  }
  throw new Error("the production server did not start");
}
const cookiesFor = (origin) => [
  { ...supa.authCookie, url: origin, httpOnly: false, secure: false, sameSite: "Lax" },
  { name: "NEXT_LOCALE", value: "el", url: origin },
].map(({ domain, path, ...c }) => c);

try {
  if (process.env.SKIP_BUILD) console.log("SKIP_BUILD=1 — reusing the existing .next");
  else {
    console.log("running `next build` (production) ...");
    const build = spawn("npx", ["next", "build"], { env: base, stdio: ["ignore", "pipe", "pipe"] });
    let log = "";
    build.stdout.on("data", (d) => (log += d));
    build.stderr.on("data", (d) => (log += d));
    if ((await new Promise((r) => build.on("close", r))) !== 0) { console.log("  FAIL  next build failed\n" + log.slice(-3000)); cleanup(); process.exit(1); }
  }
  const ON = await start({ ...base, TEST_ACCOUNT_EMAILS: MOCK_USER.email });
  const OFF = await start({ ...base, TEST_ACCOUNT_EMAILS: "" });
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/opt/pw-browsers/chromium" });

  for (const device of [
    { label: "desktop", viewport: { width: 1440, height: 900 }, touch: false },
    { label: "phone", viewport: { width: 390, height: 844 }, touch: true },
  ]) {
    console.log(`\n== ${device.label} ==`);
    // The name the last device saved is in the stand-in's user; each device starts from none.
    delete MOCK_USER.user_metadata.assistant_name;
    const context = await browser.newContext({ viewport: device.viewport, hasTouch: device.touch, isMobile: device.touch });
    await context.addCookies(cookiesFor(ON));
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e?.message ?? e)));

    // What the screen asks of the server, answered here and counted.
    const asked = { chat: 0, plan: 0, commands: 0, follow: 0 };
    await page.route("**/api/chat", async (route) => {
      asked.chat++;
      const msg = String(JSON.parse(route.request().postData() ?? "{}").message ?? "");
      // Chat's three real outcomes: an answer, a question back, an error.
      const lines = msg.includes("θολό")
        ? [{ type: "meta", conversationId: "c-1" }, { type: "clarify", questions: ["Τι ακριβώς θέλεις να μάθεις;"] }, { type: "done" }]
        : msg.includes("ακριβό")
          ? [{ type: "meta", conversationId: "c-1" }, { type: "error", error: "ROUTE-SAYS-2-OF-9 · no credits were charged." }]
          : [{ type: "meta", conversationId: "c-1" }, { type: "delta", text: "Η πρωτεύουσα είναι η " }, { type: "delta", text: "Καμπέρα." }, { type: "done" }];
      await route.fulfill({ status: 200, headers: { "content-type": "application/x-ndjson" }, body: lines.map((l) => JSON.stringify(l)).join("\n") + "\n" });
    });
    await page.route("**/api/pilot/plan", async (route) => {
      asked.plan++;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, plan: { kind: "computer", command: { kind: "open_app", args: { name: "Safari" }, summary: "open Safari" }, stepText: ["Ανοίγει το Safari"] }, device: { id: "d-1", label: "Mac του Ηλία" } }) });
    });
    await page.route("**/api/iowork/devices", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, devices: [{ id: "d-1", label: "Mac του Ηλία", last_seen_at: new Date().toISOString() }] }) }));
    await page.route("**/api/iowork/commands**", async (route) => {
      if (route.request().method() === "POST") {
        asked.commands++;
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, id: "cmd-1" }) });
      }
      asked.follow++;
      const status = asked.follow < 2 ? "awaiting_approval" : "done";
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, command: { status, result: null } }) });
    });

    const resp = await page.goto(`${ON}/dashboard/assistant`, { waitUntil: "load" });
    const shell = page.locator('[data-testid="assistant-shell"]');
    await shell.waitFor({ timeout: 20000 });
    // The orb sits inside the HUD square, which is drawn once its space is measured.
    await page.locator('[data-testid="assistant-orb"]').waitFor({ timeout: 10000 }).catch(() => {});
    check(`${device.label}: the screen opens, with its orb and its name`, (await page.locator('[data-testid="assistant-orb"]').count()) === 1 && (await page.locator("h1", { hasText: "Ionexa" }).count()) === 1);
    // The camera is allowed to the app itself — `camera=()` made the hands and
    // the glow impossible in production (the owner's «The camera did not start»).
    check(`${device.label}: the server lets this page ask for the camera (camera=(self))`, /camera=\(self\)/.test(resp?.headers()["permissions-policy"] ?? ""), resp?.headers()["permissions-policy"]);
    // A full screen: the left rail (Chat / Coding / All tools) is not drawn here.
    check(`${device.label}: no left rail on the Assistant — it is a full screen`, (await page.locator('[data-testid="sidebar"]').count()) === 0);

    // THE ORB IS DRAWN, not an empty square: a blank canvas compresses to
    // a few hundred bytes of PNG; ~100k glowing grains do not.
    await page.waitForTimeout(2500);
    const orbShot = await page.locator('[data-testid="assistant-orb"]').screenshot();
    // Drawn vs blank: a blank orb is a few hundred bytes of PNG, a drawn one is
    // tens of KB (137 KB on desktop). The floor was 20 KB, tuned to the old
    // layout; since the voice toggle (2026-12-30) made the control row one
    // button taller, the phone orb is a touch shorter (~18 KB) — still ~40×
    // a blank orb, so the floor is 8 KB, which a blank orb still fails.
    check(`${device.label}: the orb is drawn (${Math.round(orbShot.length / 1024)} KB of picture)`, orbShot.length > 8_000);
    // THE JARVIS HUD around the orb (2026-12-31): its rings are a separate
    // 2D canvas. A blank one is a few hundred bytes; the tick scale, arcs and
    // orbit dots make tens of KB even at idle.
    const hudShot = await page.locator('[data-testid="assistant-hud-core"]').screenshot();
    check(`${device.label}: the HUD rings are drawn around the orb (${Math.round(hudShot.length / 1024)} KB)`, hudShot.length > 8_000);
    if (device.label === "desktop") {
      const left = await page.locator('[data-testid="assistant-readout-left"]').innerText();
      const hhmm = String(new Date().getHours()).padStart(2, "0");
      check(`desktop: the left readout shows the live time and the state`, left.includes(hhmm) && (await page.locator('[data-testid="assistant-readout-state"]').innerText()).trim().length > 0, left);
      check(`desktop: the right readout names the connected computer`, (await page.locator('[data-testid="assistant-readout-computer"]').innerText()).includes("Mac του Ηλία"));
    } else {
      check(`phone: the readouts step aside for the core`, !(await page.locator('[data-testid="assistant-readout-left"]').isVisible()));
    }
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/assistant-${device.label}.png` });
    const history = page.locator('[data-testid="assistant-history"]');
    // A finger on the phone, a mouse and the keyboard on the computer.
    const press = (loc) => (device.touch ? loc.tap() : loc.click());
    const say = async (text) => {
      await page.locator('[data-testid="assistant-input"]').fill(text);
      if (device.touch) await page.locator('[data-testid="assistant-send"]').tap();
      else await page.keyboard.press("Enter");
    };
    const lastAnswer = () => history.locator('[data-who="assistant"]').last().innerText().catch(() => "");

    // 1. instant, free
    await say("Τι ώρα είναι;");
    await history.locator('[data-who="assistant"]').first().waitFor({ timeout: 10000 });
    const hhmm = new Date().toLocaleTimeString("el", { hour: "2-digit", minute: "2-digit" }).slice(0, 2);
    const time = await lastAnswer();
    check(`${device.label}: «Τι ώρα είναι;» is answered on the device with the time`, time.includes("Η ώρα είναι") && time.includes(hhmm), time);
    check(`${device.label}: ...and nothing was asked of Chat for it`, asked.chat === 0);

    // 1a. greeklish «geia» is answered on the device, not sent to Chat (the
    // screenshot bug: it used to say «I got no answer»).
    await say("geia");
    await page.waitForTimeout(500);
    check(`${device.label}: «geia» (greeklish) gets a greeting, not «no answer»`, (await lastAnswer()).length > 0 && asked.chat === 0, await lastAnswer());

    // 1b. the «make something» launcher is there; the Basic makers show at
    // every tier (the per-tier counts are held in assistant-tiers.test.mjs).
    for (const key of ["image", "document", "games"]) {
      check(`${device.label}: the ${key} maker button is shown`, (await page.locator(`[data-testid="assistant-make-${key}"]`).count()) === 1);
    }
    // 1c. the name can be edited straight from the page (a pencil by the name)
    await press(page.locator('[data-testid="assistant-rename"]'));
    check(`${device.label}: the rename affordance opens the name form`, (await page.locator('[data-testid="assistant-name-form"]').count()) === 1);
    await press(page.locator('[data-testid="assistant-settings"]')); // close it again, restore the screen
    await page.locator('[data-testid="assistant-name-form"]').waitFor({ state: "detached", timeout: 5000 }).catch(() => {});

    // 2. a question, answered from Chat and shown whole
    await say("Ποια είναι η πρωτεύουσα της Αυστραλίας;");
    await history.locator('[data-who="assistant"]', { hasText: "Καμπέρα" }).waitFor({ timeout: 15000 });
    check(`${device.label}: a question goes to Chat once, and the streamed answer is shown`, asked.chat === 1 && (await lastAnswer()).includes("Η πρωτεύουσα είναι η Καμπέρα."));

    // 2b. when Chat asks back (a short/unclear message), the question IS said —
    // this was the live «I got no answer» (screenshot, 2026-12-30).
    await say("κάτι θολό");
    await history.locator('[data-who="assistant"]', { hasText: "Τι ακριβώς θέλεις να μάθεις;" }).waitFor({ timeout: 15000 });
    check(`${device.label}: Chat's question back is spoken, not «no answer»`, (await lastAnswer()).includes("Τι ακριβώς θέλεις να μάθεις;"));
    // 2c. when Chat says why it cannot answer, those words are shown
    await say("κάτι ακριβό");
    await page.waitForFunction(() => document.body.innerText.includes("ROUTE-SAYS-2-OF-9"), null, { timeout: 15000 }).catch(() => {});
    check(`${device.label}: Chat's real error (credits) is shown, not a generic «no answer»`, (await page.locator("body").innerText()).includes("ROUTE-SAYS-2-OF-9"));

    // 3. the computer: planned, shown, and sent only after the press
    await say("Άνοιξε το Safari");
    const pending = page.locator('[data-testid="assistant-pending"]');
    await pending.waitFor({ timeout: 15000 });
    check(`${device.label}: a computer job is planned once and shown with its steps and the computer's name`, asked.plan === 1 && (await pending.innerText()).includes("Ανοίγει το Safari") && (await pending.innerText()).includes("Mac του Ηλία"));
    check(`${device.label}: ...and NOTHING is sent before the press`, asked.commands === 0);
    await press(page.locator('[data-testid="assistant-confirm"]'));
    await history.locator('[data-who="assistant"]', { hasText: "Έγινε." }).waitFor({ timeout: 20000 });
    check(`${device.label}: after «Κάν' το»: sent once, followed through approval to «Έγινε.»`, asked.commands === 1 && asked.follow >= 2 && (await history.innerText()).includes("Πάτα «Έγκριση» στον υπολογιστή σου."));

    // 4. a spoken «ναι» is the press, too
    asked.commands = 0; asked.follow = 0;
    await say("Άνοιξε το Safari");
    await pending.waitFor({ timeout: 15000 });
    await say("Ναι");
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="assistant-history"] [data-who="assistant"]').length > 0 && [...document.querySelectorAll('[data-testid="assistant-history"] [data-who="assistant"]')].filter((n) => n.textContent.includes("Έγινε.")).length >= 2, null, { timeout: 20000 }).catch(() => {});
    check(`${device.label}: «Ναι» sends the waiting job, once`, asked.commands === 1);
    // A FULL CONVERSATION COVERS NOTHING (2026-12-29: on a phone it once lay
    // over the field and Send). The field and Send answer at their own spot.
    const covered = await page.evaluate(() => ["assistant-input", "assistant-send", "assistant-talk"].filter((id) => {
      const el = document.querySelector(`[data-testid="${id}"]`);
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !(top === el || el.contains(top));
    }));
    check(`${device.label}: with a full conversation, the field, Send and Speak are not covered`, covered.length === 0, covered.join(", "));
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/assistant-${device.label}-full.png` });

    // 5. stop
    await press(page.locator('[data-testid="assistant-stop"]'));
    await history.locator('[data-who="assistant"]', { hasText: "Σταμάτησα." }).first().waitFor({ timeout: 10000 });
    check(`${device.label}: «Σταμάτα» stops and says so`, (await lastAnswer()).includes("Σταμάτησα."));

    // 5b. the voice toggle (basic ↔ high-quality) is present and flips
    const hq = page.locator('[data-testid="assistant-hqvoice"]');
    check(`${device.label}: the voice toggle starts on the basic (free) voice`, (await hq.getAttribute("aria-pressed")) === "false");
    await press(hq);
    check(`${device.label}: it can switch to the high-quality voice`, (await hq.getAttribute("aria-pressed")) === "true");
    await press(hq);

    // 5c. the person-glow toggle is present and on by default (the glow itself
    // needs a camera and the MediaPipe model, which only run on a real device).
    const glow = page.locator('[data-testid="assistant-glow-toggle"]');
    check(`${device.label}: the person-glow toggle is on by default`, (await glow.getAttribute("aria-pressed")) === "true");
    await press(glow);
    check(`${device.label}: the person glow can be turned off`, (await glow.getAttribute("aria-pressed")) === "false");
    await press(glow);

    // 6. its own name
    await press(page.locator('[data-testid="assistant-settings"]'));
    await page.locator("#assistant-name").fill("Άρης");
    await press(page.locator('[data-testid="assistant-name-form"] button[type="submit"]'));
    await page.locator('[data-testid="assistant-name-form"]', { hasText: "«Άρης»" }).waitFor({ timeout: 10000 });
    check(`${device.label}: a name is saved and shown`, (await page.locator("h1", { hasText: "Άρης" }).count()) === 1);
    await page.locator("#assistant-name").fill("<b>");
    await press(page.locator('[data-testid="assistant-name-form"] button[type="submit"]'));
    check(`${device.label}: ...a name that is not letters is refused`, (await page.locator('[data-testid="assistant-name-form"]').innerText()).includes("Από 2 έως 24 γράμματα."));

    // 7. FULL SCREEN («Iron Man mode»): the orb, the panels, dragging, exit.
    await press(page.locator('[data-testid="assistant-immersive"]'));
    const hud = page.locator('[data-testid="assistant-hud"]');
    await hud.waitFor({ timeout: 10000 });
    check(`${device.label}: full screen opens with the orb and the four panels`,
      (await hud.locator('[data-testid="assistant-orb"]').count()) === 1 && (await hud.locator("[data-panel-handle]").count()) === 4);
    const timePanel = hud.locator('[data-panel-handle="clock"]');
    check(`${device.label}: the clock panel shows the time`, /\d\d?[:.]\d\d/.test(await timePanel.innerText()), await timePanel.innerText());
    if (!device.touch) {
      // Drag the clock panel with the mouse and see it move.
      const before = await timePanel.boundingBox();
      await page.mouse.move(before.x + 20, before.y + 10);
      await page.mouse.down();
      await page.mouse.move(before.x + 220, before.y + 160, { steps: 8 });
      await page.mouse.up();
      const after = await timePanel.boundingBox();
      check(`${device.label}: a panel is dragged where you move it`, Math.abs(after.x - before.x) > 120 && Math.abs(after.y - before.y) > 80, `${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
    }
    // A full question still works, and its answer shows in the result panel.
    await page.locator('[data-testid="immersive-input"]').fill("Ποια είναι η πρωτεύουσα της Αυστραλίας;");
    if (device.touch) await page.locator('[data-testid="immersive-input"]').press("Enter"); else await page.keyboard.press("Enter");
    await hud.locator('[data-panel-handle="result"]', { hasText: "Καμπέρα" }).waitFor({ timeout: 15000 });
    check(`${device.label}: a question answered in full screen lands in the result panel`, (await hud.locator('[data-panel-handle="result"]').innerText()).includes("Καμπέρα"));
    // On a phone nothing may lie over the core or over the field (2026-12-31:
    // the panels covered the core and the bottom bar covered the field).
    if (device.touch) {
      const core = await hud.locator('[data-testid="immersive-core"]').boundingBox();
      const boxes = await hud.locator("[data-panel-handle]").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { id: e.dataset.panelHandle, top: r.top, bottom: r.bottom }; }));
      const over = boxes.filter((b) => b.top < core.y + core.height - 1 && b.bottom > core.y + 1);
      check("phone: no panel covers the core in full screen", boxes.length === 4 && over.length === 0, JSON.stringify({ core, over }));
      const onTop = await hud.locator('[data-testid="immersive-input"]').evaluate((e) => { const r = e.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === e; });
      check("phone: the field is on top, with nothing over it", onTop);
    }
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/assistant-${device.label}-immersive.png` });
    await press(page.locator('[data-testid="immersive-exit"]'));
    await hud.waitFor({ state: "detached", timeout: 10000 });
    check(`${device.label}: Exit returns to the normal screen`, (await shell.locator('[data-testid="assistant-talk"]').count()) === 1);
    if (device.touch) check("phone: ...and the bottom bar is back", await page.evaluate(() => { const n = [...document.querySelectorAll("nav")].find((e) => e.className.includes("bottom-0")); return !!n && getComputedStyle(n).display !== "none"; }));

    // 8. a tile by its name opens it
    await say("Άνοιξε τις Αναρτήσεις");
    await page.waitForURL("**/dashboard/posts", { timeout: 20000 }).catch(() => {});
    check(`${device.label}: «Άνοιξε τις Αναρτήσεις» opens Posts`, new URL(page.url()).pathname === "/dashboard/posts", page.url());

    check(`${device.label}: no page error`, errors.length === 0, errors.join(" | "));
    await context.close();
  }

  // Behind the switch: anyone it is not open to gets Coming Soon.
  const off = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await off.addCookies(cookiesFor(OFF));
  const offPage = await off.newPage();
  await offPage.goto(`${OFF}/dashboard/assistant`, { waitUntil: "load" });
  await offPage.waitForTimeout(1500);
  check("switched off: the Coming Soon screen, not the assistant", (await offPage.locator('[data-testid="assistant-shell"]').count()) === 0 && (await offPage.locator('[data-testid="coming-soon"]').count()) === 1);
  await off.close();

  // THE RAIL IS STILL EVERYWHERE ELSE — hiding it on the Assistant must not
  // hide it on the rest of the dashboard.
  const elsewhere = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await elsewhere.addCookies(cookiesFor(ON));
  const elsePage = await elsewhere.newPage();
  await elsePage.goto(`${ON}/dashboard/editing`, { waitUntil: "load" });
  check("the left rail is still drawn on other pages (Edit)", (await elsePage.locator('[data-testid="sidebar"]').count()) === 1);
  await elsewhere.close();

  // THE TWO MICROPHONE REFUSALS SAY WHAT TO PRESS (the owner's «This browser
  // gives no microphone»). A stand-in recogniser refuses the way a real
  // browser does: "not-allowed" (permission) and "service-not-allowed"
  // (Safari with Dictation off). No transcription key here, so no fallback.
  for (const [kind, needle] of [["not-allowed", "λουκέτο"], ["service-not-allowed", "Υπαγόρευση"]]) {
    const mic = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "el-GR" });
    await mic.addCookies(cookiesFor(ON));
    await mic.addInitScript((err) => {
      class FakeRec { constructor() { this.onerror = null; this.onend = null; this.onresult = null; }
        start() { setTimeout(() => { this.onerror?.({ error: err }); this.onend?.(); }, 50); }
        stop() {} abort() {} }
      window.SpeechRecognition = FakeRec; window.webkitSpeechRecognition = FakeRec;
    }, kind);
    const micPage = await mic.newPage();
    await micPage.goto(`${ON}/dashboard/assistant`, { waitUntil: "load" });
    await micPage.locator('[data-testid="assistant-shell"]').first().waitFor({ timeout: 20000 });
    // The HUD core is drawn by an effect, so once it exists the page is
    // hydrated and «Μίλα» has its handler; a click before that is lost.
    await micPage.locator('[data-testid="assistant-hud-core"]').first().waitFor({ timeout: 15000 });
    await micPage.locator('[data-testid="assistant-talk"]').click();
    await micPage.waitForFunction((n) => document.body.innerText.includes(n), needle, { timeout: 8000 }).catch(() => {});
    check(`mic refused (${kind}): the notice says what to press, not «no microphone»`, (await micPage.locator("body").innerText()).includes(needle));
    await mic.close();
  }
} catch (err) {
  failures.push(`harness: ${err?.message ?? err}`);
  console.log(`  FAIL  harness: ${err?.stack ?? err}`);
} finally {
  await browser?.close().catch(() => {});
  cleanup();
}

console.log(failures.length ? `\nFAILURES: ${failures.length}\n${failures.join("\n")}` : `\nALL PASS: ${pass} passed, 0 failed`);
process.exit(failures.length === 0 ? 0 : 1);
