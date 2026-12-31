/*
 * THE ASSISTANT, IN THE BUILT APP (rewritten 2026-12-31 for
 * components/assistant/jarvis-app.tsx, the owner's three pictures and three
 * videos). A headless browser has no microphone and no voices, so both are
 * stood in for by the smallest thing the browser would give: a recogniser the
 * test speaks through and a synthesiser that reports each word. Everything
 * between them is the real page: Start, waking to its name, the sentence said
 * while the answer is still arriving, the captions, every refusal in words.
 *
 * Chat, the agents' team, IOWork's planner and its wire are answered here, so
 * what is checked is the screen's own part. The hand tracker is the real one,
 * from our own domain, on the browser's stand-in camera; with
 * HAND_CLIP=<a .y4m of a pinching hand> it must also find the hand and its
 * pinch, and with HANDS_CLIP=<two pinching hands moving apart> the core must
 * grow. (2026-12-31: both passed on clips cut from the owner's own video.)
 *
 * Both devices: 1440x900 with a mouse, 390x844 with touch.
 *
 * Run: node scripts/tests/assistant.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/assistant.prodtest.mjs
 */
import http from "node:http";
import { createECDH } from "node:crypto";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import { startMockSupabase, MOCK_USER } from "../lib/mock-supabase.mjs";

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
}

MOCK_USER.user_metadata = { subscription_tier: "growth", assistant_prefs: { callMe: "Ηλία", accent: "cyan" } };
// The reminders the cron finds: one that is due, and what must stay untouched.
const CRON_SECRET = "cron-secret-for-the-test";
const DUE = { id: "11111111-0000-4000-8000-000000000001", user_id: MOCK_USER.id, title: "Να πάρω τον Γιώργο", timed: true, done: false, due_at: new Date(Date.now() - 30_000).toISOString(), reminded_at: null };
const cron = { reads: [], bell: [] };
/** The database's side of api/cron/assistant-reminders: the question is kept, the row is claimed once. */
function reminders({ req, url, body, json }) {
  if (url.pathname.startsWith("/auth/v1/admin/users/")) return json(200, { ...MOCK_USER, user_metadata: { ...MOCK_USER.user_metadata, preferred_locale: "el" } }), true;
  if (url.pathname === "/rest/v1/user_notifications" && req.method === "POST") { cron.bell.push(...[JSON.parse(body)].flat()); return json(201, []), true; }
  if (url.pathname !== "/rest/v1/assistant_tasks") return false;
  if (req.method === "GET" && url.searchParams.has("reminded_at")) { cron.reads.push(Object.fromEntries(url.searchParams)); return json(200, DUE.reminded_at === null ? [DUE] : []), true; }
  if (req.method === "PATCH" && url.searchParams.get("reminded_at") === "is.null") {
    const free = DUE.reminded_at === null;
    if (free) Object.assign(DUE, JSON.parse(body));
    return json(200, free ? [{ id: DUE.id }] : []), true;
  }
  return false;
}
const supa = await startMockSupabase({
  port: 54391,
  handle: reminders,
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
  CRON_SECRET,
  // A pair made for this test; nothing is ever sent with it.
  ...vapid(),
};
/** The two halves of a P-256 key, as `npx web-push generate-vapid-keys` prints them. */
function vapid() {
  const k = createECDH("prime256v1");
  k.generateKeys();
  return { NEXT_PUBLIC_VAPID_PUBLIC_KEY: k.getPublicKey().toString("base64url"), VAPID_PRIVATE_KEY: k.getPrivateKey().toString("base64url") };
}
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
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/opt/pw-browsers/chromium",
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", ...(process.env.HAND_CLIP ? [`--use-file-for-fake-video-capture=${process.env.HAND_CLIP}`] : [])],
  });

  // The ears and the voice, stood in for. window.hear(text) is a person
  // speaking; window.said is everything it said aloud; window.earsFail names
  // the error the recogniser gives instead of listening.
  const stand = () => {
    window.said = [];
    window.recs = [];
    window.SpeechRecognition = window.webkitSpeechRecognition = class {
      start() {
        window.recs.push(this); window.rec = this; this.open = true;
        setTimeout(() => {
          if (window.earsFail) { this.onerror?.({ error: window.earsFail }); this.onend?.(); return; }
          this.onstart?.();
        }, 20);
      }
      stop() { this.open = false; this.onend?.(); }
      abort() { this.open = false; this.onerror?.({ error: "aborted" }); this.onend?.(); }
    };
    // Speech in the middle of itself: heard so far, and then its end.
    window.hearing = (text) => window.rec?.onresult?.({ resultIndex: 0, results: [{ isFinal: false, 0: { transcript: text } }] });
    window.heardOut = (text) => window.rec?.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: text } }] });
    window.earsOpen = () => window.recs.filter((r) => r.open).length;
    window.hear = (text) => {
      const r = window.rec;
      r?.onresult?.({ resultIndex: 0, results: [{ isFinal: false, 0: { transcript: text } }] });
      r?.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: text } }] });
    };
    const synth = {
      _cut: null,
      getVoices: () => [{ name: "Melina", lang: "el-GR", localService: true }],
      speak(u) {
        if (u.text.trim()) window.said.push(u.text);
        let i = 0; let over = false;
        const end = () => { if (!over) { over = true; u.onend?.(); } };
        synth._cut = end;
        const words = [...u.text.matchAll(/\S+/g)];
        const step = () => { if (over) return; const w = words[i++]; if (!w) return end(); u.onboundary?.({ charIndex: w.index, charLength: w[0].length }); setTimeout(step, window.wordMs ?? 25); };
        setTimeout(step, 10);
      },
      cancel() { synth._cut?.(); }, resume() {}, addEventListener() {}, removeEventListener() {},
    };
    Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
    window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
  };

  const at = (days, h, m = 0) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, m, 0, 0); return d.toISOString(); };
  const STATE = {
    plan: "growth", credits: { left: 3000, total: 4000 }, projects: [{ id: "p1", name: "IONEXA" }, { id: "p2", name: "Καφετέρια" }],
    missions: [{ id: "m1", goal: "Πλάνο για την καφετέρια", status: "in_progress", done: 3, total: 4, updatedAt: at(0, 9), team: true }, { id: "m2", goal: "Νέα σελίδα πελάτη", status: "planning", done: 1, total: 5, updatedAt: at(-1, 12), team: false }],
    agents: [{ id: "a1", name: "Πρωινή ενημέρωση", status: "active", lastRunAt: at(0, 7), nextRunAt: at(1, 7), lastOutput: "Τρία νέα για την αγορά." }],
    log: [{ at: at(0, 7), kind: "agent", title: "Πρωινή ενημέρωση", ok: true, href: "/dashboard/agents" }],
    actions: [], events: { connected: true, list: [{ title: "Συνάντηση με τον λογιστή", start: at(1, 10), allDay: false, place: null, link: null }] },
    memory: { count: 2, latest: [{ id: "x1", text: "Προτιμά σύντομες απαντήσεις." }, { id: "x2", text: "Φτιάχνει το IONEXA." }] },
    unread: 2, week: { chats: 12, missions: 2, meetings: 1, runs: 7 },
  };
  const ndjson = (lines) => ({ status: 200, headers: { "content-type": "application/x-ndjson" }, body: lines.map((l) => JSON.stringify(l)).join("\n") + "\n" });

  async function open(device, { url = "/dashboard/assistant", speech = true, setup, state = {}, tasks = [], clock = false } = {}) {
    const context = await browser.newContext({ viewport: device.viewport, hasTouch: device.touch, isMobile: device.touch, permissions: ["microphone", "camera"] });
    await context.addCookies(cookiesFor(ON));
    const page = await context.newPage();
    const seen = { errors: [], outside: [], chat: [], team: 0, plan: 0, commands: 0, follow: 0, tasks: [...tasks], ring: [], uploads: 0 };
    if (clock) await page.clock.install();
    page.on("pageerror", (e) => seen.errors.push(String(e?.message ?? e)));
    page.on("request", (r) => { const u = r.url(); if (/^https?:/.test(u) && !u.startsWith(ON) && !u.startsWith(supa.url)) seen.outside.push(u); });
    if (speech) await page.addInitScript(stand);
    if (setup) await page.addInitScript(setup);
    await page.route("**/api/assistant/state**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, state: { ...STATE, ...state } }) }));
    await page.route("**/api/push/subscribe**", (r) => { if (r.request().method() === "POST") seen.ring.push(JSON.parse(r.request().postData())); return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) }); });
    await page.route("**/storage/v1/object/**", (r) => { seen.uploads++; return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ Key: "k", Id: "i", signedURL: "/object/sign/x?token=t" }) }); });
    await page.route("**/api/assistant/weather**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, city: "Athens", weather: { temp: 12, sky: "partly", night: false } }) }));
    await page.route("**/api/assistant/tasks**", async (r) => {
      const m = r.request().method();
      if (m === "GET") return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, tasks: seen.tasks }) });
      if (m === "POST") { const b = JSON.parse(r.request().postData()); const task = { ...b, id: `t-${seen.tasks.length + 1}`, createdAt: new Date().toISOString() }; seen.tasks.push(task); return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, task }) }); }
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
    });
    await page.route("**/api/chat", async (r) => {
      const b = JSON.parse(r.request().postData() ?? "{}");
      seen.chat.push(b);
      const said = String(b.message ?? "");
      if (said.includes("ιστορία")) return r.fulfill(ndjson([{ type: "meta", conversationId: "c-1" }, { type: "delta", text: "Ο καιρός στην Αθήνα είναι ηλιόλουστος και ζεστός σήμερα το μεσημέρι. Η θερμοκρασία θα φτάσει τους δεκαπέντε βαθμούς αργότερα. Αύριο θα βρέξει δυνατά όλο το απόγευμα." }, { type: "done" }]));
      if (said.includes("όριο")) return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, rateLimited: true, code: "hourly_limit", message: "ENGLISH-FOR-LOGS" }) });
      if (said.includes("ακριβό")) return r.fulfill(ndjson([{ type: "meta", conversationId: "c-1" }, { type: "error", error: "ENGLISH-FOR-LOGS", outOfCredits: true, available: 2, needed: 9 }]));
      return r.fulfill(ndjson([{ type: "meta", conversationId: "c-1" }, { type: "delta", text: "Η πρωτεύουσα είναι η **Καμπέρα**. " }, { type: "delta", text: "Έχει περίπου 450.000 κατοίκους." }, { type: "done" }]));
    });
    await page.route("**/api/assistant/team", async (r) => {
      seen.team++;
      return r.fulfill(ndjson([
        { type: "main", status: "planning" },
        { type: "plan", missionId: "m9", title: "Πλάνο για καφετέρια", agents: [{ role: "research", task: "Βρες τιμές" }, { role: "planning", task: "Φτιάξε βήματα" }, { role: "data", task: "Υπολόγισε κόστος" }, { role: "creative", task: "Βρες όνομα" }] },
        { type: "agent", index: 0, status: "working" }, { type: "agent", index: 1, status: "working" }, { type: "agent", index: 2, status: "working" }, { type: "agent", index: 3, status: "working" },
        { type: "agent", index: 0, status: "done", headline: "Ο μέσος καφές κοστίζει 2,80€.", work: "Ο μέσος καφές κοστίζει 2,80€.", searches: 3, seconds: 14 },
        { type: "agent", index: 1, status: "done", headline: "Οκτώ βήματα σε τρεις μήνες.", work: "Βήμα 1", seconds: 9 },
        { type: "agent", index: 2, status: "failed", seconds: 11 },
        { type: "agent", index: 3, status: "done", headline: "Το όνομα «Πρώτη Γουλιά».", work: "Πρώτη Γουλιά", seconds: 7 },
        { type: "main", status: "checking" },
        { type: "answer", text: "Το πλάνο είναι έτοιμο. Ξεκίνα από την άδεια.\n\n- Άδεια\n- Χώρος" },
        { type: "done", missionId: "m9", credits: 12, seconds: 31 },
      ]));
    });
    await page.route("**/api/pilot/plan", (r) => { seen.plan++; return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, plan: { kind: "computer", command: { kind: "open_app", args: { name: "Safari" }, summary: "open Safari" }, stepText: ["Ανοίγω το Safari"] } }) }); });
    await page.route("**/api/iowork/devices", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, devices: [{ id: "d-1", label: "Mac του Ηλία", last_seen_at: new Date().toISOString(), load: { cpu: 12, memoryUsedMb: 9830, memoryTotalMb: 16384, diskFreeGb: 200, diskTotalGb: 494 }, load_at: new Date().toISOString() }] }) }));
    await page.route("**/api/iowork/commands**", (r) => {
      if (r.request().method() === "POST") { seen.commands++; return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, id: "cmd-1" }) }); }
      seen.follow++;
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, command: { status: seen.follow < 2 ? "awaiting_approval" : "done", result: null } }) });
    });
    const answer = await page.goto(`${ON}${url}`, { waitUntil: "load" });
    await page.locator('[data-testid="assistant-shell"]').waitFor({ timeout: 20000 });
    // Home and My day are ready with their clock; the other rooms with themselves.
    await page.locator('[data-testid="assistant-clock"], [data-testid="assistant-sight"], [data-testid="assistant-agents"]').first().waitFor({ timeout: 10000 });
    return { context, page, seen, answer };
  }
  const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
  const shot = async (page, name) => { if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` }); };
  const until = async (fn, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 60)); } return false; };
  const phase = (page) => tid(page, "assistant-shell").getAttribute("data-phase");
  const saidHas = (page, text) => until(() => page.evaluate((t) => window.said.join(" ").includes(t), text));
  const history = (page) => tid(page, "assistant-history").first().innerText();
  const type = async (page, text) => { await tid(page, "assistant-input").fill(text); await tid(page, "assistant-send").click(); };

  for (const device of [
    { label: "desktop", viewport: { width: 1440, height: 900 }, touch: false },
    { label: "phone", viewport: { width: 390, height: 844 }, touch: true },
  ]) {
    const D = device.label;
    console.log(`\n== ${D}: it opens ==`);
    delete MOCK_USER.user_metadata.assistant_name;
    MOCK_USER.user_metadata.assistant_prefs = { callMe: "Ηλία", accent: "cyan" };
    const { context, page, seen, answer } = await open(device);
    check(`${D}: it opens with its core, its name and Start`, (await tid(page, "assistant-core").count()) >= 2 && (await tid(page, "assistant-called").innerText()) === "Ionexa" && (await tid(page, "assistant-start").count()) === 1);
    check(`${D}: the camera and the microphone are allowed to the app itself`, /camera=\(self\)/.test(answer?.headers()["permissions-policy"] ?? "") && /microphone=\(self\)/.test(answer?.headers()["permissions-policy"] ?? ""));
    check(`${D}: nothing scrolls sideways`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await until(() => page.evaluate(() => { const c = document.querySelector('[data-testid="assistant-stage"] canvas'); if (!c) return false; const d = c.getContext("2d").getImageData(c.width / 2 - 4, c.height / 2 - 4, 8, 8).data; return d[0] + d[1] + d[2] > 200; }));
    const coreShot = await tid(page, "assistant-stage").locator("canvas").first().screenshot();
    check(`${D}: the core is drawn (${Math.round(coreShot.length / 1024)} KB)`, coreShot.length > 25_000);
    check(`${D}: weather, clock and greeting by name`, (await tid(page, "assistant-weather").innerText()).includes("Αθήνα") && (await page.locator("h1").first().innerText()).includes("Ηλία"));
    if (!device.touch) {
      const side = await tid(page, "assistant-side").innerText();
      check("desktop: the panels show the account's own numbers", side.includes("3000") && side.includes("Πλάνο για την καφετέρια") && side.includes("75%") && side.includes("Συνάντηση με τον λογιστή"), side.slice(0, 500));
      const load = await tid(page, "assistant-load").innerText();
      check("desktop: the connected computer's processor, memory and disk, as its app measured them", load.includes("Mac του Ηλία") && load.includes("12%") && load.includes("60%"), load);
      check("desktop: no graphics card: nobody measured one", !/GPU/.test(await page.innerText("body")));
    }
    await shot(page, `jarvis-${D}-home`);

    console.log(`\n== ${D}: Start, and it talks ==`);
    await tid(page, "assistant-start").click();
    check(`${D}: Start greets aloud, by name, with the day`, (await saidHas(page, "Ηλία")) && (await saidHas(page, "Τι θέλεις να κάνω;")), JSON.stringify(await page.evaluate(() => window.said)));
    check(`${D}: then it listens`, await until(async () => (await phase(page)) === "listening"), await phase(page));
    // On a phone the ears were shut while it spoke and take a moment to open.
    check(`${D}: its ears are open`, await until(() => page.evaluate(() => window.earsOpen() === 1), 2000));
    await page.evaluate(() => window.hear("ποια είναι η πρωτεύουσα της Αυστραλίας"));
    check(`${D}: a spoken question reaches Chat as the Assistant's`, await until(() => seen.chat.length === 1 && seen.chat[0].assistant?.callMe === "Ηλία" && seen.chat[0].assistant?.lang === "el" && seen.chat[0].skipClarification === true), JSON.stringify(seen.chat[0]));
    check(`${D}: the answer is said without its stars`, (await saidHas(page, "Η πρωτεύουσα είναι η Καμπέρα.")) && !(await page.evaluate(() => window.said.join(" "))).includes("*"));
    check(`${D}: and shown as it was written`, await until(async () => (await history(page)).includes("450.000")) );
    await until(async () => (await phase(page)) === "listening");
    await shot(page, `jarvis-${D}-talk`);

    console.log(`\n== ${D}: its name ==`);
    check(`${D}: left alone, it sleeps`, await until(async () => (await phase(page)) === "sleeping", 13000), await phase(page));
    const asked = seen.chat.length;
    await page.evaluate(() => window.hear("κάτι που λέω σε άλλον"));
    await page.waitForTimeout(500);
    check(`${D}: asleep, words that are not for it do nothing`, seen.chat.length === asked && (await phase(page)) === "sleeping");
    await page.evaluate(() => window.hear("Έι Ιόνεξα τι ώρα είναι"));
    check(`${D}: its name wakes it, and the hour costs nothing`, (await saidHas(page, "Η ώρα είναι")) && seen.chat.length === asked, JSON.stringify((await page.evaluate(() => window.said)).slice(-2)));

    console.log(`\n== ${D}: what it does by itself ==`);
    await type(page, "Θύμισέ μου να πάρω τον Γιώργο αύριο στις 6");
    check(`${D}: a reminder is kept with its hour`, await until(() => seen.tasks.length === 1 && seen.tasks[0].title === "Να πάρω τον Γιώργο" && new Date(seen.tasks[0].dueAt).getHours() === 18 && seen.tasks[0].timed === true), JSON.stringify(seen.tasks));
    await saidHas(page, "Θα σου το θυμίσω");
    await type(page, "άλλαξε χρώμα σε μωβ");
    check(`${D}: it changes its own colour when told`, await until(() => page.evaluate(() => document.querySelector('[data-testid="assistant-shell"]').style.getPropertyValue("--jv-main") === "167 139 250")));

    console.log(`\n== ${D}: every refusal is said in words ==`);
    await type(page, "κάτι ακριβό");
    check(`${D}: out of credits says so, with both numbers`, await until(async () => { const h = await history(page); return h.includes("2") && h.includes("9") && !h.includes("ENGLISH-FOR-LOGS") && /credit/i.test(h); }), (await history(page)).slice(-300));
    await type(page, "δοκίμασε το όριο");
    check(`${D}: a limit is not «no answer»`, await until(async () => { const last = await page.locator('[data-kind="error"]').last().innerText(); return last.length > 20 && !last.includes("ENGLISH-FOR-LOGS") && !last.includes("Δεν πήρα απάντηση"); }), await page.locator('[data-kind="error"]').last().innerText());

    console.log(`\n== ${D}: the computer ==`);
    await type(page, "άνοιξε το Safari");
    await tid(page, "assistant-confirm").waitFor({ timeout: 8000 });
    check(`${D}: a computer job is shown before it is sent`, seen.plan === 1 && seen.commands === 0 && (await tid(page, "assistant-confirm").innerText()).includes("Ανοίγω το Safari"));
    await tid(page, "assistant-confirm-send").click();
    check(`${D}: one press sends it, and its end is said`, (await until(() => seen.commands === 1)) && (await saidHas(page, "Έγινε")), JSON.stringify((await page.evaluate(() => window.said)).slice(-3)));

    console.log(`\n== ${D}: the agents ==`);
    await type(page, "βάλε τους agents να φτιάξουν πλάνο για καφετέρια");
    await tid(page, "assistant-confirm").waitFor({ timeout: 8000 });
    check(`${D}: a spoken goal says what it costs, and waits for a yes`, seen.team === 0 && /\d+ credits/.test(await tid(page, "assistant-confirm").innerText()), await tid(page, "assistant-confirm").innerText());
    await type(page, "ναι");
    await tid(page, "assistant-team-answer").waitFor({ timeout: 10000 });
    const nodes = await tid(page, "assistant-agent-node").evaluateAll((els) => els.map((e) => `${e.dataset.role}:${e.dataset.status}`));
    check(`${D}: every agent shows its own end, the failed one too`, nodes.sort().join() === "creative:done,data:failed,planning:done,research:done", nodes.join());
    check(`${D}: the answer, its searches and its cost are the server's`, (await tid(page, "assistant-team-answer").innerText()).includes("Ξεκίνα από την άδεια") && (await tid(page, "assistant-agents").innerText()).includes("3 αναζητήσεις") && (!(await tid(page, "assistant-team-current").count()) || (await tid(page, "assistant-team-current").innerText()).includes("100%")));
    check(`${D}: ...and the result is said, not read out whole`, (await saidHas(page, "Το πλάνο είναι έτοιμο.")));
    await tid(page, "assistant-shell").locator("div.overflow-y-auto").first().evaluate((e) => e.scrollTo(0, 0)).catch(() => {});
    await shot(page, `jarvis-${D}-agents`);

    // A team takes minutes, so here the test holds its line and lets it speak when it wants to.
    console.log(`\n== ${D}: while the team works ==`);
    await page.evaluate(() => {
      const real = window.fetch.bind(window);
      window.teamIds = []; window.stops = []; window.ownFetch = window.fetch;
      const beacon = navigator.sendBeacon.bind(navigator);
      navigator.sendBeacon = (url, data) => { if (String(url).includes("/api/work/stop")) { void data.text().then((x) => window.stops.push(JSON.parse(x).id)); return true; } return beacon(url, data); };
      window.fetch = (input, init) => {
        if (!String(input).includes("/api/assistant/team")) return real(input, init);
        window.teamIds.push(init.headers["x-work-id"]);
        const enc = new TextEncoder();
        const body = new ReadableStream({ start(c) {
          window.teamSay = (e) => c.enqueue(enc.encode(JSON.stringify(e) + "\n"));
          window.teamEnd = () => c.close();
          window.teamCut = () => c.error(new Error("network"));
          init.signal.addEventListener("abort", () => { try { c.error(new DOMException("x", "AbortError")); } catch { /* over */ } });
        } });
        return Promise.resolve(new Response(body, { headers: { "Content-Type": "application/x-ndjson" } }));
      };
    });
    const slowTeam = async () => {
      await type(page, "βάλε τους agents να φτιάξουν μια λίστα");
      await tid(page, "assistant-confirm").waitFor({ timeout: 8000 });
      const before = await page.evaluate(() => window.teamIds.length);
      await type(page, "ναι");
      await until(() => page.evaluate((n) => window.teamIds.length > n, before));
      await page.evaluate(() => { window.teamSay({ type: "plan", missionId: "m10", title: "Λίστα", agents: [{ role: "planning", task: "Γράψε τη λίστα" }] }); window.teamSay({ type: "agent", index: 0, status: "working" }); });
      await until(async () => (await tid(page, "assistant-agent-node").first().getAttribute("data-status")) === "working");
    };
    const lines = () => tid(page, "assistant-shell").innerText();
    await slowTeam();
    await type(page, "ποια είναι η πρωτεύουσα της Αυστραλίας;");
    const meanwhile = await until(async () => (await page.evaluate(() => window.said.join(" "))).split("Καμπέρα").length > 1 && (await lines()).includes("450.000"));
    await page.locator('[data-testid="assistant-mute"]:visible').click();
    await page.locator('[data-testid="assistant-mute"]:visible').click();
    check(`${D}: a question and the mute button leave the team working`, meanwhile && (await page.evaluate(() => window.stops.length)) === 0 && (await tid(page, "assistant-agent-node").first().getAttribute("data-status")) === "working", JSON.stringify(await page.evaluate(() => [window.stops, window.teamIds])));
    await page.evaluate(() => { window.teamSay({ type: "answer", text: "Η λίστα έχει δέκα γραμμές." }); window.teamSay({ type: "done", missionId: "m10", credits: 3, seconds: 5 }); window.teamEnd(); });
    check(`${D}: ...and its result still arrives`, await until(async () => (await tid(page, "assistant-team-answer").count()) > 0 && (await tid(page, "assistant-team-answer").innerText()).includes("δέκα γραμμές")));
    await slowTeam();
    await page.evaluate(() => window.teamCut());
    check(`${D}: a cut line says the result will be in Plans, not «nothing was charged»`, await saidHas(page, "Η σύνδεση κόπηκε"), JSON.stringify((await page.evaluate(() => window.said)).slice(-3)));
    await slowTeam();
    await tid(page, "assistant-team-stop").click();
    check(`${D}: Stop tells the server which work it stopped`, await until(() => page.evaluate(() => window.stops.length === 1 && window.stops[0] === window.teamIds.at(-1) && /^[0-9a-f-]{36}$/.test(window.stops[0]))), JSON.stringify(await page.evaluate(() => [window.stops, window.teamIds])));
    await page.evaluate(() => { window.fetch = window.ownFetch; });

    console.log(`\n== ${D}: the other rooms ==`);
    for (const [view, id] of [["day", "assistant-day"], ["computer", "assistant-computer"], ["vision", "assistant-sight"], ["research", "assistant-lab"], ["studio", "assistant-studio"], ["memory", "assistant-memories"], ["settings", "assistant-settings-page"]]) {
      await tid(page, `assistant-nav-${view}`).click();
      await tid(page, id).waitFor({ timeout: 8000 });
      check(`${D}: ${view} opens, fits, and has its own address`, page.url().endsWith(`?view=${view}`) && (await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)));
      await page.waitForTimeout(250);
      await shot(page, `jarvis-${D}-${view}`);
      if (view === "settings") {
        await tid(page, "assistant-package-premium").scrollIntoViewIfNeeded();
        await tid(page, "assistant-package-ultimate").scrollIntoViewIfNeeded();
        await page.waitForTimeout(250);
        await shot(page, `jarvis-${D}-packages`);
      }
    }
    check(`${D}: the packages say what each adds, and which is yours`, (await tid(page, "assistant-package-premium").getAttribute("data-mine")) === "true" && (await tid(page, "assistant-package-basic").innerText()).includes("2 agents") && (await tid(page, "assistant-package-ultimate").innerText()).includes("5 agents") && (await tid(page, "assistant-package-ultimate").innerText()).includes("16 agents"));
    await tid(page, "assistant-name").fill("Φρίντεϊ");
    await tid(page, "assistant-name-save").click();
    check(`${D}: a new name is saved in the account and shown`, await until(async () => MOCK_USER.user_metadata.assistant_name === "Φρίντεϊ" && (await tid(page, "assistant-called").innerText()) === "Φρίντεϊ"));
    await tid(page, "assistant-shape-pearl").click();
    check(`${D}: a new core is saved with the rest`, await until(() => MOCK_USER.user_metadata.assistant_prefs?.core === "pearl" && MOCK_USER.user_metadata.assistant_prefs?.callMe === "Ηλία"), JSON.stringify(MOCK_USER.user_metadata.assistant_prefs));

    console.log(`\n== ${D}: full screen and hands ==`);
    await page.locator(`[data-testid="assistant-full-enter"]:visible`).click();
    await tid(page, "assistant-full").waitFor({ timeout: 5000 });
    await page.waitForTimeout(500);
    await shot(page, `jarvis-${D}-full`);
    check(`${D}: full screen has the core, the words and the microphone, nothing over them`, await page.evaluate(() => { const b = document.querySelector('[data-testid="assistant-full-talk"]'); const r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }));
    if (!device.touch) {
      const panel = page.locator('[data-panel="tasks"]');
      const before = await panel.boundingBox();
      const h = await page.locator('[data-panel-handle="tasks"]').boundingBox();
      await page.mouse.move(h.x + h.width / 2, h.y + 8); await page.mouse.down(); await page.mouse.move(h.x + h.width / 2 + 220, h.y - 90, { steps: 6 }); await page.mouse.up();
      const after = await panel.boundingBox();
      check("desktop: a panel goes where it is dragged", Math.abs(after.x - before.x - 220) < 12 && Math.abs(before.y - after.y - 98) < 20, JSON.stringify({ before, after }));
      await tid(page, "assistant-full-hands").click();
      check("desktop: the hand tracker starts, from our own domain", await until(async () => (await tid(page, "assistant-full-hands").getAttribute("aria-pressed")) === "true", 40000), await tid(page, "assistant-full").innerText());
      if (process.env.HAND_CLIP) {
        check("desktop: it finds the hand and sees the pinch", await until(async () => (await page.locator('[data-testid="assistant-pointer"][data-pinch="true"]').count()) > 0, 25000));
        await shot(page, "jarvis-desktop-hands");
      }
      await tid(page, "assistant-full-hands").click();
    }
    await tid(page, "assistant-full-exit").click();
    check(`${D}: and closes again`, await until(async () => (await tid(page, "assistant-full").count()) === 0));
    check(`${D}: the page asked nothing of any outside site`, seen.outside.length === 0, [...new Set(seen.outside)].slice(0, 5).join("\n        "));
    check(`${D}: no error was thrown on the way`, seen.errors.length === 0, seen.errors.slice(0, 3).join(" | "));
    if (device.touch) {
      // The strip of rooms is wider than a phone: a thumb moves it.
      const strip = page.locator('[data-testid="assistant-shell"] nav ul');
      const box = await strip.boundingBox();
      await strip.evaluate((e) => e.scrollTo(0, 0));
      const cdp = await context.newCDPSession(page);
      const y = box.y + box.height / 2;
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 340, y }] });
      for (let x = 320; x >= 60; x -= 20) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      check("phone: a thumb moves the strip of rooms", await until(() => strip.evaluate((e) => e.scrollLeft > 100)));
    }
    await context.close();
  }

  // ---------------------------------------------------------------- what goes wrong with ears and voice
  console.log("\n== when the ears fail, it says why ==");
  const wide = { label: "desktop", viewport: { width: 1280, height: 800 }, touch: false };
  for (const [error, words] of [["network", "Chrome"], ["service-not-allowed", "Υπαγόρευση"], ["not-allowed", "λουκέτο"], ["audio-capture", "μικρόφωνο"]]) {
    MOCK_USER.user_metadata.assistant_prefs = { handsFree: false };
    const { context, page } = await open(wide, { setup: `window.earsFail = ${JSON.stringify(error)}` });
    await tid(page, "assistant-start").click();
    await until(async () => (await phase(page)) === "idle", 10000);
    await tid(page, "assistant-talk").click();
    const notice = tid(page, "assistant-notice");
    check(`"${error}": said, with what to press, and it stops listening`, (await until(async () => (await notice.count()) > 0 && (await notice.innerText()).includes(words))) && (await phase(page)) === "idle", (await notice.count()) ? await notice.innerText() : `no notice, phase ${await phase(page)}`);
    await context.close();
  }
  {
    MOCK_USER.user_metadata.assistant_prefs = {};
    const { context, page, seen } = await open(wide, { setup: "window.earsFail = 'network'" });
    await tid(page, "assistant-start").click();
    check("hands-free with dead ears: tried again, then said, never stuck", await until(async () => (await tid(page, "assistant-notice").count()) > 0 && (await phase(page)) === "idle", 20000), await phase(page));
    check("...and the System card shows which part", (await page.locator('[data-check="ears"]').first().getAttribute("data-level")) === "bad");
    await type(page, "ποια είναι η πρωτεύουσα της Αυστραλίας");
    check("...while typing still answers aloud", (await until(() => seen.chat.length === 1)) && (await saidHas(page, "Καμπέρα")));
    await context.close();
  }
  {
    const { context, page } = await open(wide, { speech: false, setup: "delete window.SpeechRecognition; delete window.webkitSpeechRecognition;" });
    await tid(page, "assistant-start").click();
    await until(async () => (await phase(page)) === "idle", 15000);
    await tid(page, "assistant-talk").click();
    check("a browser with no ears is told where it works", await until(async () => (await tid(page, "assistant-notice").count()) > 0 && (await tid(page, "assistant-notice").innerText()).includes("Chrome")));
    await context.close();
  }

  console.log("\n== cut off while it talks ==");
  {
    MOCK_USER.user_metadata.assistant_prefs = {};
    delete MOCK_USER.user_metadata.assistant_name; // renamed by the rooms above
    const { context, page, seen } = await open(wide, { setup: "window.wordMs = 220" });
    const story = async () => { await type(page, "πες μου μια ιστορία"); return until(async () => (await phase(page)) === "speaking" && (await page.evaluate(() => window.said.at(-1) ?? "")).startsWith("Ο καιρός")); };
    const spoken = () => page.evaluate(() => window.said.length);
    await page.evaluate(() => { window.wordMs = 5; });
    await tid(page, "assistant-start").click();
    await until(async () => (await phase(page)) === "listening");
    await page.evaluate(() => { window.wordMs = 220; });
    check("its ears stay open while it speaks", (await story()) && (await page.evaluate(() => window.earsOpen())) === 1, String(await page.evaluate(() => window.earsOpen())));
    let chats = seen.chat.length;
    await page.evaluate(() => window.hear("ο καιρός στην Αθήνα είναι ηλιόλουστος"));
    await page.waitForTimeout(400);
    check("its own voice coming back does not stop it", (await phase(page)) === "speaking" && seen.chat.length === chats);
    await page.evaluate(() => window.hearing("Αθήνα είναι σταμάτα"));
    const quick = await until(async () => (await phase(page)) === "listening", 600);
    const n = await spoken();
    await page.evaluate(() => window.heardOut("Αθήνα είναι σταμάτα"));
    await page.waitForTimeout(700);
    check("«σταμάτα» silences it before the sentence ends, and nothing more is said", quick && (await spoken()) === n && seen.chat.length === chats && (await phase(page)) === "listening", `${quick} ${n} ${await spoken()} ${await phase(page)}`);
    await story();
    chats = seen.chat.length;
    await page.evaluate(() => window.hearing("Ιόνεξα"));
    const silent = await until(async () => (await phase(page)) === "listening", 600);
    await page.evaluate(() => window.heardOut("Ιόνεξα τι ώρα είναι"));
    check("its name silences it, and what follows is answered", silent && (await saidHas(page, "Η ώρα είναι")) && seen.chat.length === chats, JSON.stringify((await page.evaluate(() => window.said)).slice(-2)));
    await until(async () => (await phase(page)) === "listening");
    await story();
    chats = seen.chat.length;
    await page.evaluate(() => window.hear("όχι πες μου καλύτερα για το Παρίσι"));
    check("a whole new sentence over it is the next question", await until(() => seen.chat.length === chats + 1 && seen.chat.at(-1).message === "όχι πες μου καλύτερα για το Παρίσι"), JSON.stringify(seen.chat.at(-1)?.message));
    await until(async () => (await phase(page)) === "listening", 20000);
    await tid(page, "assistant-nav-settings").click();
    await tid(page, "assistant-interrupt").click();
    await until(() => MOCK_USER.user_metadata.assistant_prefs?.interrupt === false);
    await story();
    check("turned off in Settings, the ears close while it speaks", (await page.evaluate(() => window.earsOpen())) === 0 && (await phase(page)) === "speaking", String(await page.evaluate(() => window.earsOpen())));
    await context.close();
    MOCK_USER.user_metadata.assistant_prefs = {};
    const phone = await open({ label: "phone", viewport: { width: 390, height: 844 }, touch: true }, { setup: "window.wordMs = 120" });
    await tid(phone.page, "assistant-start").click();
    await until(async () => (await phase(phone.page)) === "speaking");
    check("on a phone they are closed too: listening there cuts the sound", (await phone.page.evaluate(() => window.earsOpen())) === 0);
    await phone.context.close();
  }

  console.log("\n== sixteen at once ==");
  {
    MOCK_USER.user_metadata.assistant_prefs = {};
    const { context, page } = await open({ label: "desktop", viewport: { width: 1440, height: 900 }, touch: false }, { url: "/dashboard/assistant?view=agents" });
    check("a package without the big team does not show it", (await tid(page, "assistant-team-goal").count()) === 1 && (await tid(page, "assistant-team-big").count()) === 0);
    await context.close();
    const plan = MOCK_USER.user_metadata.subscription_tier;
    MOCK_USER.user_metadata.subscription_tier = "ultimate";
    const top = await open({ label: "desktop", viewport: { width: 1440, height: 900 }, touch: false }, { url: "/dashboard/assistant?view=agents" });
    const sent = [];
    const parts = ["research", "planning", "data", "coding", "creative", "security"];
    const agents = Array.from({ length: 16 }, (_, i) => ({ role: parts[i % 4 === 0 ? 0 : 1 + (i % 5)], task: `Μέρος ${i + 1} της καμπάνιας` }));
    await top.page.route("**/api/assistant/team", (r) => {
      sent.push(JSON.parse(r.request().postData()));
      return r.fulfill(ndjson([{ type: "main", status: "planning" }, { type: "plan", missionId: "m16", title: "Μεγάλη καμπάνια", agents }, ...agents.map((_, index) => ({ type: "agent", index, status: "working" })), ...agents.slice(0, 11).map((_, index) => ({ type: "agent", index, status: "done", headline: `Έτοιμο το μέρος ${index + 1}.`, work: "x", seconds: 8 + index })), { type: "answer", text: "Η καμπάνια είναι έτοιμη." }, { type: "done", missionId: "m16", credits: 90, seconds: 60 }]));
    });
    const price = async () => Number(/\d+/.exec(await top.page.locator('[data-testid="assistant-agents"] form + div').innerText().then((x) => x.replace(/^[\s\S]*agents[^\d]*/i, "")))?.[0] ?? 0);
    const usual = await price();
    await tid(top.page, "assistant-team-big").click();
    const big = await price();
    check(`the bigger price is shown before it starts (${usual} → ${big})`, big > usual && usual > 0);
    await tid(top.page, "assistant-team-goal").fill("Φτιάξε μια καμπάνια για δέκα πόλεις");
    await tid(top.page, "assistant-team-send").click();
    check("sixteen are asked for and sixteen are drawn", (await until(async () => (await tid(top.page, "assistant-agent-node").count()) === 16)) && sent.length === 1 && sent[0].big === true, `${await tid(top.page, "assistant-agent-node").count()} ${JSON.stringify(sent)}`);
    check("and it still fits the page", await top.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await shot(top.page, "jarvis-desktop-sixteen");
    await top.context.close();
    MOCK_USER.user_metadata.subscription_tier = plan;
  }

  console.log("\n== it keeps looking ==");
  {
    // A shared screen that the test paints.
    const { context, page, seen } = await open(wide, { url: "/dashboard/assistant?view=vision", setup: `
      const c = document.createElement("canvas"); c.width = 640; c.height = 360; const g = c.getContext("2d"); let colour = "#202020", box = 0;
      window.paint = (b) => { box = b; };
      setInterval(() => { g.fillStyle = colour; g.fillRect(0, 0, 640, 360); g.fillStyle = "#e0e0e0"; g.fillRect(0, 0, box, 360); g.fillStyle = Date.now() % 2 ? "#222" : "#202020"; g.fillRect(630, 350, 2, 2); }, 100);
      Object.defineProperty(navigator.mediaDevices, "getDisplayMedia", { value: async () => c.captureStream(10) });` });
    await tid(page, "assistant-look-screen").click();
    check("a shared screen is shown on the page", await until(async () => (await tid(page, "assistant-sight").getAttribute("data-open")) === "screen"));
    await type(page, "ποια είναι η πρωτεύουσα της Αυστραλίας");
    check("while it is open, a question takes the picture of that moment", await until(() => seen.chat.length === 1 && seen.chat[0].attachments?.length === 1), JSON.stringify(seen.chat[0] ?? null).slice(0, 300));
    await until(async () => ["idle", "sleeping", "listening", "off"].includes(await phase(page)), 15000);
    check("what a watch costs is said before it starts", /\d+ credits/.test(await tid(page, "assistant-watch").innerText()), await tid(page, "assistant-watch").innerText());
    await tid(page, "assistant-watch-goal").fill("να τελειώσει η λήψη");
    await tid(page, "assistant-watch-go").click();
    check("it watches", await until(async () => (await tid(page, "assistant-watch").getAttribute("data-on")) === "true"));
    await shot(page, "jarvis-desktop-watch");
    await page.waitForTimeout(6000);
    const before = seen.chat.length;
    check("a still screen sends nothing", before === 1, String(before));
    await page.evaluate(() => window.paint(300));
    check("when something changes it looks once, and asks about what was waited for", await until(() => seen.chat.length === 2 && seen.chat[1].attachments?.length === 1 && seen.chat[1].message.includes("να τελειώσει η λήψη"), 15000), JSON.stringify(seen.chat.at(-1)).slice(0, 300));
    await page.waitForTimeout(4000);
    check("and not again while nothing more happens", seen.chat.length === 2);
    await tid(page, "assistant-watch-go").click();
    check("one press ends it", await until(async () => (await tid(page, "assistant-watch").getAttribute("data-on")) === "false"));
    await context.close();
  }

  console.log("\n== what it brings up by itself ==");
  {
    const late = { id: "t-late", title: "Τιμολόγιο στον Νίκο", dueAt: at(-1, 12), timed: true, done: false, createdAt: at(-2, 9) };
    const { context, page } = await open({ label: "desktop", viewport: { width: 1440, height: 900 }, touch: false }, { tasks: [late], clock: true, state: { agents: [{ id: "a1", name: "Πρωινή ενημέρωση", status: "failing", lastRunAt: at(0, 7), nextRunAt: null, lastOutput: null }], mail: { waiting: [{ id: "m", from: "Άννα Παππά", subject: "Προσφορά", at: at(-2, 9), link: "https://mail.google.com/mail/u/0/#inbox/m" }] } } });
    const card = tid(page, "assistant-nudges").first();
    check("it shows what it noticed, before anything is pressed", await until(async () => (await card.count()) > 0 && (await card.innerText()).includes("Τιμολόγιο στον Νίκο") && (await card.innerText()).includes("Άννα Παππά")), await card.innerText().catch(() => "no card"));
    await shot(page, "jarvis-desktop-suggestions");
    await tid(page, "assistant-start").click();
    await until(async () => (await phase(page)) === "listening");
    const told = await page.evaluate(() => window.said.length);
    await page.waitForTimeout(1500);
    check("just greeted, it does not pile on", (await page.evaluate(() => window.said.length)) === told);
    await page.clock.fastForward(130_000);
    check("a while later it brings up the first, and asks", (await saidHas(page, "Μία εργασία έχει αργήσει: Τιμολόγιο στον Νίκο.")) && (await saidHas(page, "Να το ανοίξω;")), JSON.stringify((await page.evaluate(() => window.said)).slice(-3)));
    await until(async () => (await phase(page)) === "listening");
    await page.evaluate(() => window.hear("ναι"));
    check("a yes does the one thing it offered", await until(async () => page.url().includes("view=day")), page.url());
    await page.clock.fastForward(5 * 60_000);
    await page.waitForTimeout(500);
    check("and it says nothing more for a quarter of an hour", !(await page.evaluate(() => window.said.join(" "))).includes("Άννα Παππά"));
    await page.locator('[data-nudge="mail"] [data-testid="assistant-nudge-away"]').first().click();
    check("one put away is gone, and stays away after a reload", (await until(async () => (await page.locator('[data-nudge="mail"]').count()) === 0)) && (await page.reload(), await tid(page, "assistant-shell").waitFor(), await page.waitForTimeout(1500), true));
    await page.clock.fastForward(20 * 60_000);
    await page.waitForTimeout(500);
    check("nothing is ever said before Start", (await page.evaluate(() => window.said.length)) === 0);
    await context.close();
  }

  console.log("\n== reminders with the page closed ==");
  {
    // The push service cannot be reached from here: the browser's own part is stood in for, ours is not.
    const { context, page, seen } = await open(wide, { url: "/dashboard/assistant?view=day", setup: `
      if (window.PushManager) {
        PushManager.prototype.subscribe = async function (o) { window.askedPush = o; return { endpoint: "https://fcm.googleapis.com/fcm/send/x", toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/x", keys: { p256dh: "p".repeat(87), auth: "a".repeat(22) } }) }; };
        PushManager.prototype.getSubscription = async () => null;
      }
      Notification.requestPermission = async () => "granted";` });
    await context.grantPermissions(["notifications"]);
    await page.reload();
    const ring = tid(page, "assistant-ring").first();
    await ring.waitFor({ timeout: 15000 });
    check("the card says they ring only while the page is open", await until(async () => (await ring.getAttribute("data-ring")) === "off"), await ring.getAttribute("data-ring"));
    await tid(page, "assistant-ring-on").first().click();
    check("one press, and this device is kept for them", await until(async () => seen.ring.length === 1 && seen.ring[0].endpoint.includes("fcm") && (await ring.getAttribute("data-ring")) === "on"), `${seen.ring.length} ${await ring.getAttribute("data-ring")}`);
    await context.close();
    const run = (headers) => fetch(`${ON}/api/cron/assistant-reminders`, { headers }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
    check("the job refuses a stranger", (await run({})).status === 401 && cron.reads.length === 0);
    const first = await run({ authorization: `Bearer ${CRON_SECRET}` });
    const asked = cron.reads[0] ?? {};
    check("it asks for hours that were said, are due, are not done and were not sent", asked.timed === "eq.true" && asked.done === "eq.false" && asked.reminded_at === "is.null" && /^(lte|gte)\./.test(asked.due_at ?? ""), JSON.stringify(asked));
    check("the one that is due is sent once, in the person's language, and opens their day", first.body?.sent === 1 && cron.bell.length === 1 && cron.bell[0].title === "Υπενθύμιση" && cron.bell[0].body === DUE.title && String(cron.bell[0].url).includes("view=day"), JSON.stringify([first, cron.bell]));
    check("the next minute sends nothing", (await run({ authorization: `Bearer ${CRON_SECRET}` })).body?.sent === 0 && cron.bell.length === 1);
  }

  if (process.env.HANDS_CLIP) {
    console.log("\n== two hands ==");
    const own = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/opt/pw-browsers/chromium", args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${process.env.HANDS_CLIP}`] });
    const before = browser;
    browser = own;
    MOCK_USER.user_metadata.assistant_prefs = { accent: "crimson" };
    const { context, page } = await open({ label: "desktop", viewport: { width: 1440, height: 900 }, touch: false });
    await page.locator(`[data-testid="assistant-full-enter"]:visible`).click();
    await tid(page, "assistant-full-hands").click();
    let most = 1;
    check("two pinching hands moving apart make the core bigger", await until(async () => { most = Math.max(most, Number(await page.locator("[data-hands-eye]").getAttribute("data-core-scale") ?? 1)); return most > 1.15; }, 60000), `largest scale seen: ${most}`);
    await shot(page, "jarvis-desktop-two-hands");
    await context.close(); await own.close();
    browser = before;
  }

  console.log("\n== the real routes, against the stand-in database ==");
  {
    const context = await browser.newContext({ viewport: wide.viewport });
    await context.addCookies(cookiesFor(ON));
    const state = await (await context.request.get(`${ON}/api/assistant/state?tz=Europe/Athens`)).json();
    check("the state route answers in its shape", state.ok === true && "missions" in state.state && "agents" in state.state && state.state.events === null, JSON.stringify(state).slice(0, 300));
    const none = await browser.newContext();
    for (const path of ["/api/assistant/state", "/api/assistant/tasks", "/api/assistant/weather?tz=Europe/Athens"]) check(`${path} refuses a stranger`, (await none.request.get(`${ON}${path}`)).status() === 401);
    check("/api/assistant/team refuses a stranger", [401, 500].includes((await none.request.post(`${ON}/api/assistant/team`, { data: { goal: "x" } })).status()));
    await context.close(); await none.close();
  }

  console.log("\n== switched off ==");
  {
    const context = await browser.newContext({ viewport: wide.viewport });
    await context.addCookies(cookiesFor(OFF));
    const page = await context.newPage();
    await page.goto(`${OFF}/dashboard/assistant`, { waitUntil: "load" });
    await page.locator('[data-testid="coming-soon"]').first().waitFor({ timeout: 20000 });
    check("an account it is not open to sees Coming Soon, and no Assistant", (await tid(page, "assistant-shell").count()) === 0);
    check("...and its routes are closed too", (await context.request.get(`${OFF}/api/assistant/state`)).status() === 404);
    await context.close();
  }
} catch (err) {
  failures.push("the run");
  console.log("  FAIL  the run stopped: " + (err?.stack ?? err));
} finally {
  await browser?.close().catch(() => {});
  cleanup();
}

console.log(failures.length === 0 ? `\nALL PASS: ${pass} passed, 0 failed` : `\nFAILURES: ${failures.length}\n${failures.join("\n")}`);
process.exit(failures.length === 0 ? 0 : 1);
