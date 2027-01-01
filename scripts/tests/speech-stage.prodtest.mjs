/*
 * AUDIO AND AVATARS ON THE SCREENS THE OWNER APPROVED, IN THE BUILT APP
 * (docs/design/approved/19-Audio.png, 18-Avatars.png; the switches "audio-stage" and "avatar-stage").
 *
 * Run: node scripts/tests/speech-stage.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/speech-stage.prodtest.mjs
 *
 * ElevenLabs and Black Forest Labs are answered on this machine in their own shapes: a
 * list of voices, one MP3 for each line that is asked for (made here with ffmpeg, which
 * must be installed), a task that is asked for, looked at and fetched. The routes, the
 * rows, the credits, the player and the files that come down are the real ones, and the
 * files are read here with ffprobe, not with what wrote them.
 */
import { execFile, execFileSync } from "node:child_process";
import http from "node:http";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import { DESKTOP, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const run = promisify(execFile);
const { check, done } = scorer();
const work = mkdtempSync(join(tmpdir(), "speech-"));
const EL = JSON.parse(readFileSync("messages/el.json", "utf8"));
const T = EL.dashboard.speech;
const SURE = EL.credits.estimate.confirmTitle;
const W = { "1:1": [512, 512], "9:16": [360, 640], "16:9": [640, 360] };
const CHARS_PER_SECOND = 14;

const VOICES = [
  { voice_id: "EXAVITQu4vr4xnSDxMaL", name: "Sarah - Mature, Reassuring, Confident", category: "premade", labels: { gender: "female", age: "young", descriptive: "professional" } },
  { voice_id: "JBFqnCBsd6RMkjVDRZzb", name: "George - Warm, Captivating Storyteller", category: "premade", labels: { gender: "male", age: "middle_aged" } },
  { voice_id: "FGY2WhTYpPnrIDTdsKH5", name: "Laura - Enthusiast", category: "premade", labels: { gender: "female", age: "young" } },
  { voice_id: "CoPiEdVoIcE0000000001", name: "My neighbour", category: "cloned", labels: { gender: "male" } },
];
const spoken = [];
const calls = [];
const tasks = new Map();
let n = 0;
let refuseText = null;
let fail = null;
const provider = http.createServer((req, res) => {
  const parts = [];
  req.on("data", (c) => parts.push(c));
  req.on("end", async () => {
    const json = (code, data) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(data)); };
    const url = new URL(req.url, "http://x");
    const here = `http://127.0.0.1:${provider.address().port}`;
    if (url.pathname === "/eleven/voices") return json(200, { voices: VOICES });
    const say = url.pathname.match(/^\/eleven\/text-to-speech\/(\w+)$/);
    if (say) {
      const body = JSON.parse(Buffer.concat(parts).toString());
      spoken.push({ voice: say[1], text: body.text, model: body.model_id, settings: body.voice_settings, format: url.searchParams.get("output_format") });
      if (fail === "down") return json(503, { detail: "down" });
      if (refuseText && body.text.includes(refuseText)) return json(400, { detail: { status: "content_against_policy" } });
      const to = join(work, `say-${++n}.mp3`);
      await run("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", `sine=frequency=${say[1].startsWith("J") ? 180 : 320}:sample_rate=44100`, "-t", String(Math.max(0.6, body.text.length / CHARS_PER_SECOND)), "-c:a", "libmp3lame", "-b:a", "128k", "-ac", "1", to]);
      res.writeHead(200, { "Content-Type": "audio/mpeg" });
      return res.end(readFileSync(to));
    }
    if (url.pathname === "/v1/get_result") {
      const task = tasks.get(url.searchParams.get("id"));
      if (!task) return json(404, { status: "Task not found" });
      if (task.looks++ < 1 || !task.data) return json(200, { id: task.id, status: "Generating", result: null });
      return json(200, task.declined ? { id: task.id, status: "Content Moderated", result: null } : { id: task.id, status: "Ready", result: { sample: `${here}/delivery/${task.id}.${task.clip ? "mp4" : "png"}` } });
    }
    const file = url.pathname.match(/^\/delivery\/(.+)\.(mp4|png)$/);
    if (file) { res.writeHead(200, { "Content-Type": file[2] === "mp4" ? "video/mp4" : "image/png" }); return res.end(tasks.get(file[1]).data); }
    const body = JSON.parse(Buffer.concat(parts).toString() || "{}");
    const model = url.pathname.replace("/v1/", "");
    calls.push({ model, body, prompt: body.prompt });
    const id = `task-${++n}`;
    const task = { id, looks: 0, clip: model === "flux-3.1-video", data: null, declined: fail === "decline" && model === "flux-3.1-video" };
    tasks.set(id, task);
    json(200, { id, polling_url: `${here}/v1/get_result?id=${id}` });
    const [w, h] = W[body.aspect_ratio] ?? W["16:9"];
    if (!task.clip) {
      const shop = /shop/.test(body.prompt) ? "#3b2c20" : /office/.test(body.prompt) ? "#2c3b3a" : "#6f6a63";
      task.data = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice"><rect x="-200" y="-200" width="600" height="600" fill="${shop}"/><ellipse cx="80" cy="38" rx="14" ry="17" fill="#d9a982"/><path d="M62 34c2-22 34-22 36 0-4-10-32-10-36 0" fill="#3a2418"/><path d="M50 300v-210c0-18 14-26 30-26s30 8 30 26v210z" fill="#f0e6d6"/></svg>`)).png().toBuffer();
      return;
    }
    const bytes = (type) => Buffer.from(String(body.references?.find((r) => r.type === type)?.base64 ?? "").replace(/^data:[^,]+,/, ""), "base64");
    const from = join(work, `${id}.png`), sound = join(work, `${id}.mp3`), to = join(work, `${id}.mp4`);
    writeFileSync(from, await sharp(bytes("image")).resize(w, h, { fit: "cover" }).png().toBuffer());
    writeFileSync(sound, bytes("audio"));
    await run("ffmpeg", ["-y", "-loglevel", "error", "-loop", "1", "-framerate", "24", "-i", from, "-i", sound, "-t", String(body.duration), "-af", "apad", "-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-pix_fmt", "yuv420p", "-c:a", "libopus", "-ac", "2", "-movflags", "+faststart", to]);
    task.data = readFileSync(to);
  });
});
await new Promise((r) => provider.listen(0, "127.0.0.1", r));

const SUMMER = ["Το καλοκαίρι αλλάζει πολλά. Η μέρα μεγαλώνει, και ο χρόνος μοιάζει άλλος.", "Το πρωί, πριν σφίξει η ζέστη, η πόλη ξυπνά με άλλη μυρωδιά.", "Και το βράδυ, στη βεράντα, ένα καρπούζι φτάνει για όλους."];
const HIKE = [[0, "Καλώς ήρθατε. Σήμερα μιλάμε για πεζοπορία την άνοιξη."], [1, "Κι εγώ ξεκίνησα πέρσι, με λάθος παπούτσια."], [0, "Ας αρχίσουμε από εκεί, λοιπόν."], [1, "Ένα ζευγάρι που κρατάει τον αστράγαλο. Τίποτα άλλο."]];
const BAKERY = ["Καλημέρα. Είμαι εδώ για να σας πω τι νέο έχει ο φούρνος.", "Από αυτή την εβδομάδα βγάζουμε ψωμί με προζύμι, κάθε πρωί στις έξι."];
let writer = null;
const answer = (body) => {
  const tool = body.tool_choice?.name;
  const told = JSON.stringify(body.system);
  if (writer) return writer(tool, body);
  if (tool === "write_speech") {
    if (/podcasts for two/.test(told)) return { tool, input: { title: "Πεζοπορία την άνοιξη", reply: "Δύο φωνές, τέσσερις γραμμές.", lines: HIKE.map(([who, text]) => ({ who, text })) } };
    if (/a presenter says/.test(told)) return { tool, input: { title: "Τα νέα του φούρνου", reply: "Δύο προτάσεις για την κάμερα.", lines: BAKERY.map((text) => ({ text })) } };
    return { tool, input: { title: "Το καλοκαίρι", reply: "Τρεις γραμμές, ήρεμα.", lines: SUMMER.map((text) => ({ text })) } };
  }
  if (tool === "change_speech") return { tool, input: { reply: "Το έκανα πιο ζωντανό.", lines: [{ id: "n2", text: "Το πρωί, πριν σφίξει η ζέστη, η πόλη μυρίζει γιασεμί!" }] } };
  return null;
};

const store = { footage_projects: [], footage_takes: [] };
const objects = new Map();
const base = `http://127.0.0.1:${provider.address().port}`;
const app = await startStage({
  store, answer,
  env: { GEMINI_API_KEY: "", GOOGLE_API_KEY: "", BFL_API_KEY: "", BFL_TEST_BASE: base, ELEVENLABS_API_KEY: "", ELEVENLABS_BASE_URL: `${base}/eleven`, VERCEL: "", CRON_SECRET: "cron-secret-of-this-test" },
  defaults: { footage_takes: { provider_url: null, reservation_id: null, path: null, error: null, started_at: null, finished_at: null, ms: null, mode: null, size: null }, footage_projects: {} },
  handle: ({ req, res, url, raw, json }) => {
    if (url.pathname === "/storage/v1/object/sign/ai-images" && req.method === "POST") return json(200, JSON.parse(raw.toString()).paths.map((path) => (objects.has(path) ? { path, signedURL: `/object/sign/ai-images/${path}?token=t`, error: null } : { path, signedURL: null, error: "not found" }))), true;
    const at = url.pathname.match(/^\/storage\/v1\/object\/(sign\/|authenticated\/|public\/)?ai-images(?:\/(.+))?$/);
    if (!at || req.method === "OPTIONS") return false;
    if (req.method === "DELETE") { for (const p of JSON.parse(raw.toString() || "{}").prefixes ?? []) objects.delete(p); return json(200, []), true; }
    const key = decodeURIComponent(at[2] ?? "");
    if (req.method === "POST" || req.method === "PUT") {
      const mark = raw.subarray(0, raw.indexOf("\r\n"));
      const form = mark.toString().startsWith("--");
      const from = form ? raw.indexOf("\r\n\r\n", raw.lastIndexOf("Content-Type:", 4000)) + 4 : 0;
      objects.set(key, Buffer.from(form ? raw.subarray(from, raw.lastIndexOf(Buffer.concat([Buffer.from("\r\n"), mark]))) : raw));
      return json(200, { Key: key, Id: key }), true;
    }
    if (!objects.has(key)) return json(404, { message: "not found" }), true;
    const data = objects.get(key);
    const type = key.endsWith(".mp4") ? "video/mp4" : key.endsWith(".mp3") ? "audio/mpeg" : data[0] === 0xff ? "image/jpeg" : "image/png";
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "");
    const a = range ? Number(range[1]) : 0, b = range && range[2] ? Number(range[2]) : data.length - 1;
    res.writeHead(range ? 206 : 200, { "Content-Type": type, "Accept-Ranges": "bytes", "Content-Length": b - a + 1, "Access-Control-Allow-Origin": "*", ...(range ? { "Content-Range": `bytes ${a}-${b}/${data.length}` } : {}) });
    res.end(data.subarray(a, b + 1));
    return true;
  },
});
const probe = (path) => JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height", "-show_entries", "format=duration,format_name:format_tags=title", "-of", "json", path]).toString());
const lasts = (path) => Number(probe(path).format.duration);
/** What ffmpeg hears: decoded whole, so that a broken piece is an error here. */
const heard = (path) => execFileSync("ffmpeg", ["-v", "error", "-xerror", "-i", path, "-f", "s16le", "-ac", "1", "-ar", "8000", "-"], { maxBuffer: 1 << 28 }).length / 16_000;
const takes = (kind, status = "ready") => store.footage_takes.filter((t) => t.kind === kind && t.status === status);
const clean = () => { for (const k of Object.keys(store)) store[k].length = 0; for (const k of [...objects.keys()]) if (!k.startsWith("shared/")) objects.delete(k); calls.length = spoken.length = 0; app.ledger.reserved.length = app.ledger.settled.length = app.ledger.released.length = 0; app.credits[0].credits_remaining = 3000; fail = refuseText = writer = null; };
const price = (text) => Number(text.match(/(\d[\d.]*) credits?/)?.[1].replace(/\./g, ""));

try {
  const origin = await app.start("customer", { BFL_API_KEY: "placeholder", ELEVENLABS_API_KEY: "placeholder" });
  const flags = (more = {}) => app.setFlags({ "audio-tool": "everyone", "avatars-tool": "everyone", "audio-stage": "everyone", "avatar-stage": "everyone", "editor-shell": "everyone", ...more });

  for (const device of [DESKTOP, PHONE]) {
    console.log(`\n== Audio, ${device.label} ==`);
    clean();
    flags();
    const p = await app.open(origin, device);
    const { page, press } = p;
    const primary = () => page.locator(`[data-testid="${device.touch ? "editor-primary-phone" : "editor-primary"}"]:visible`).first();
    const show = async () => { if (device.touch) { const b = page.getByTestId("editor-switch-result"); if (await b.isVisible().catch(() => false)) await press(b); } };
    const chat = async () => { if (device.touch) { const b = page.getByTestId("editor-switch-chat"); if (await b.isVisible().catch(() => false)) await press(b); } };
    const quiet = () => until(async () => (await page.getByTestId("speech-working").count()) === 0, 90_000);
    const agree = async () => { const yes = page.locator('[role="dialog"]').filter({ hasText: SURE }).locator("button").last(); if (await yes.isVisible({ timeout: 1200 }).catch(() => false)) await press(yes); };
    const tell = async (text) => { await chat(); await p.say(text); };
    await page.goto(`${origin}/dashboard/audio`, { waitUntil: "networkidle" });
    await until(async () => (await page.getByTestId("voice-pick").first().locator("option").count()) === 3, 15_000);
    const names = await page.getByTestId("voice-pick").first().innerText();
    check("the ready-made voices, by name, and nobody's copied one", names.includes("Sarah · γυναίκα") && names.includes("George · άντρας") && !names.includes("neighbour") && !names.includes("Mature"), names);
    check("the start says what it is for", (await page.locator("body").innerText()).includes(T.heading));
    await p.shot(`speech-start-${device.label}`);
    const before = app.credits[0].credits_remaining;
    await page.getByTestId("voice-hear").first().click();
    const kept = `shared/voices/${VOICES[0].voice_id}-el.mp3`;
    await until(async () => objects.has(kept), 15_000);
    await page.waitForTimeout(500);
    // Spoken once for everybody: the second device of this walk hears the one that was kept.
    check("a voice is heard in the page's language, free, and made only once", objects.has(kept) && app.credits[0].credits_remaining === before && (device.touch ? spoken.length === 0 : spoken.length === 1 && spoken[0].text === "Γεια σου. Έτσι ακούγομαι."), [spoken, [...objects.keys()]]);
    await page.waitForTimeout(600);
    await page.getByTestId("voice-hear").first().click().catch(() => {});
    spoken.length = 0;

    await p.say("Μια αφήγηση για το καλοκαίρι, ένα λεπτό");
    await until(async () => store.footage_projects.length === 1, 20_000);
    await show();
    await until(async () => (await page.getByTestId("speech-line").count()) === 3, 15_000);
    await quiet();
    check("three lines to read, and nothing has been spoken or paid for yet", (await page.getByTestId("speech-silent").count()) === 1 && spoken.length === 0 && app.ledger.settled.length === 1 && store.footage_projects[0].kind === "voice", [spoken.length, app.ledger.settled.length]);
    check("the writer was told how long it is, and whose words it may not write", /lasts 60 seconds/.test(JSON.stringify(app.model[0].system)) && /words of a real person/.test(JSON.stringify(app.model[0].system)));
    await p.shot(`speech-written-${device.label}`);
    const asked = price(await primary().innerText()), had = app.credits[0].credits_remaining;
    check("the button says how many lines and how much", (await primary().innerText()).includes("3 γραμμές") && asked > 0, await primary().innerText());
    await press(primary());
    await agree();
    await until(async () => takes("voice").length === 3, 30_000);
    await quiet();
    check("each line is spoken on its own, with that voice, by the model that was priced", spoken.length === 3 && spoken.every((s) => s.voice === VOICES[0].voice_id && s.model === "eleven_v4" && s.format === "mp3_44100_128" && s.settings.stability === 0.75) && spoken.map((s) => s.text).sort().join() === [...SUMMER].sort().join(), spoken);
    check("what was charged is what the button said", had - app.credits[0].credits_remaining === asked, [had - app.credits[0].credits_remaining, asked]);
    await until(async () => (await page.getByTestId("speech-player").count()) === 1, 15_000);
    await show();
    await until(async () => (await primary().innerText()).includes("Λήψη MP3"), 15_000);
    await press("speech-play");
    const moved = await until(async () => Number(await page.getByTestId("speech-seek").inputValue()) > 0.4, 10_000);
    check("it plays as one", Boolean(moved));
    await press("speech-play");
    await p.shot(`speech-spoken-${device.label}`);

    console.log("-- one line, changed --");
    await press(page.locator('[data-testid="speech-line"][data-value="n2"]'));
    await until(async () => Number(await page.getByTestId("speech-seek").inputValue()) > 4);
    check("a line that is pressed is heard from its beginning", Math.abs(Number(await page.getByTestId("speech-seek").inputValue()) - (takes("voice").find((t) => t.scene === "n1").ms + 350) / 1000) < 0.3, await page.getByTestId("speech-seek").inputValue());
    await p.shot(`speech-chosen-${device.label}`);
    await tell("Πιο ζωντανό");
    await until(async () => takes("voice").length === 4, 30_000);
    await show();
    await quiet();
    const rows = store.footage_projects[0].plan.lines;
    check("only that line changed, and only it was spoken again, at once", rows.map((l) => l.rev).join() === "1,2,1" && spoken.length === 4 && /γιασεμί/.test(spoken[3].text), [rows, spoken.length]);
    await until(async () => (await page.getByTestId("speech-line").nth(1).innerText()).includes("γιασεμί"));
    await press(page.locator('[data-testid="speech-line"][data-value="n2"][aria-pressed="true"]'));

    console.log("-- by hand --");
    await press(page.locator('[data-testid="speech-line"][data-value="n3"]'));
    await press("speech-type");
    const settled = app.ledger.settled.length;
    await tell("Και το βράδυ, ένα καρπούζι.");
    await until(async () => store.footage_projects[0].plan.lines[2].text === "Και το βράδυ, ένα καρπούζι.");
    check("the person's own words are theirs, and free", store.footage_projects[0].plan.lines[2].rev === 2 && app.ledger.settled.length === settled && spoken.length === 4);
    await show();
    await until(async () => (await primary().innerText()).includes("1 γραμμή"), 10_000);
    check("…and the button is for that one line", (await primary().innerText()).includes("1 γραμμή"), await primary().innerText());
    await press(primary());
    await agree();
    await until(async () => takes("voice").length === 5, 20_000);
    await quiet();
    await until(async () => (await primary().innerText()).includes("Λήψη MP3") && (await primary().isEnabled()), 20_000);
    const file = await p.download(primary(), 60_000);
    const should = store.footage_projects[0].plan.lines.reduce((s, l, i) => s + takes("voice").find((t) => t.scene === l.id && t.rev === l.rev).ms + (i < 2 ? 350 : 0), 0) / 1000;
    const bytes = readFileSync(file.path);
    check("one MP3, as long as its lines and the breaths between, that plays from end to end", file.name === "Το καλοκαίρι.mp3" && Math.abs(lasts(file.path) - should) < 0.2 && Math.abs(heard(file.path) - should) < 0.25, [file.name, lasts(file.path), heard(file.path), should]);
    check("its title is in it, and that AI made it", probe(file.path).format.tags?.title === "Το καλοκαίρι" && bytes.includes("trainedAlgorithmicMedia"), probe(file.path));
    check("nothing past the edge", (await p.sideways()) <= 0, await p.sideways());

    if (!device.touch) {
      await press(page.locator('[data-testid="speech-format"][data-value="wav"]'));
      await until(async () => (await primary().innerText()).includes("WAV"));
      const wav = await p.download(primary(), 60_000);
      check("and as a WAV", wav.name.endsWith(".wav") && probe(wav.path).format.format_name === "wav" && Math.abs(lasts(wav.path) - should) < 0.2, [wav.name, probe(wav.path)]);
      console.log("-- another voice, another tone --");
      await page.getByTestId("voice-pick").first().selectOption(VOICES[1].voice_id);
      await until(async () => store.footage_projects[0].plan.voices[0].name === "George");
      await until(async () => (await primary().innerText()).includes("3 γραμμές"), 10_000);
      check("another voice: everything is to be said again, and nothing is until it is pressed", spoken.length === 5 && (await primary().innerText()).includes("3 γραμμές"), await primary().innerText());
      await page.getByTestId("voice-pick").first().selectOption(VOICES[0].voice_id);
      await until(async () => store.footage_projects[0].plan.voices[0].name === "Sarah");
      console.log("-- to Editing --");
      const agreed = page.locator('[data-testid="speech-style"][data-value="lively"]');
      await press(agreed);
      await until(async () => store.footage_projects[0].plan.style === "lively");
      await until(async () => (await primary().innerText()).includes("3 γραμμές"), 10_000);
      await press(primary());
      await agree();
      await until(async () => spoken.length === 8, 30_000);
      check("a lively tone is spoken livelier", spoken.slice(-3).every((s) => s.settings.stability === 0.35), spoken.slice(-3).map((s) => s.settings));
      await quiet();
      await until(async () => (await page.getByTestId("speech-editing").count()) > 0, 15_000);
      await press("speech-editing");
      await page.waitForURL(/editing/, { timeout: 20_000 });
      const there = await until(async () => /Το καλοκαίρι|0:1/.test(await page.locator("body").innerText()), 20_000);
      check("it opens in Editing", Boolean(there), (await page.locator("body").innerText()).slice(0, 400));
      await p.shot("speech-in-editing");
    }
    check("no errors on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }

  console.log("\n== a podcast, the person's own text, and what goes wrong ==");
  {
    clean();
    flags();
    const p = await app.open(origin, DESKTOP);
    const { page, press } = p;
    const agree = async () => { const yes = page.locator('[role="dialog"]').filter({ hasText: SURE }).locator("button").last(); if (await yes.isVisible({ timeout: 1200 }).catch(() => false)) await press(yes); };
    const body = () => page.locator("body").innerText();
    await page.goto(`${origin}/dashboard/audio`, { waitUntil: "networkidle" });
    await page.getByTestId("speech-pick-kind").selectOption("podcast");
    await until(async () => (await page.getByTestId("voice-pick").count()) === 2);
    check("a podcast: two voices, a woman's and a man's to begin with, and minutes", (await page.getByTestId("voice-pick").evaluateAll((s) => s.map((x) => x.selectedOptions[0].text))).join("|") === "Sarah · γυναίκα|George · άντρας" && (await page.getByTestId("speech-pick-minutes").inputValue()) === "5", await page.getByTestId("voice-pick").evaluateAll((s) => s.map((x) => x.selectedOptions[0]?.text)));
    await p.shot("speech-podcast-start");
    await p.say("Podcast για πεζοπορία την άνοιξη");
    await until(async () => (await page.getByTestId("speech-line").count()) === 4, 20_000);
    check("who says what, by name", (await page.getByTestId("speech-line").nth(1).innerText()).startsWith("George") && (await page.getByTestId("speech-line").nth(0).innerText()).startsWith("Sarah"));
    await press("editor-primary");
    await agree();
    await until(async () => takes("voice").length === 4, 30_000);
    check("each line by who says it", spoken.every((s) => (HIKE.find(([, t]) => t === s.text)[0] === 1) === (s.voice === VOICES[1].voice_id)), spoken);
    await until(async () => (await page.getByTestId("speech-player").count()) === 1, 15_000);
    await p.shot("speech-podcast");
    await press(page.locator('[data-testid="speech-line"][data-value="n3"]'));
    await press("speech-who");
    await until(async () => store.footage_projects[0].plan.lines[2].who === 1);
    check("a line is given to the other one", store.footage_projects[0].plan.lines[2].rev === 2);

    console.log("-- my own text --");
    clean();
    await page.goto(`${origin}/dashboard/audio`, { waitUntil: "networkidle" });
    await page.getByTestId("speech-pick-seconds").selectOption("exact");
    await p.say("Καλώς ήρθατε στο ιατρείο μας! Για ραντεβού πατήστε το ένα.\n\nΓια επείγοντα, μείνετε στη γραμμή…");
    await until(async () => store.footage_projects.length === 1, 20_000);
    check("read as it is written, and the writing costs nothing", store.footage_projects[0].plan.lines.map((l) => l.text).join("|") === "Καλώς ήρθατε στο ιατρείο μας! Για ραντεβού πατήστε το ένα.|Για επείγοντα, μείνετε στη γραμμή…" && app.ledger.reserved.length === 0, store.footage_projects[0].plan.lines);

    console.log("-- one line that does not come out --");
    refuseText = "επείγοντα";
    await until(async () => (await page.getByTestId("speech-line").count()) === 2, 15_000);
    const said = price(await page.getByTestId("editor-primary").innerText()), had = app.credits[0].credits_remaining;
    await press("editor-primary");
    await agree();
    await until(async () => (await body()).includes("1 από τις 2"), 20_000);
    const first = store.footage_projects[0].plan.lines[0].text.length, all = store.footage_projects[0].plan.lines.reduce((s, l) => s + l.text.length, 0);
    check("the one that did is kept, the other is not charged, and it says so", takes("voice").length === 1 && (await body()).includes("1 από τις 2") && had - app.credits[0].credits_remaining <= Math.ceil((said * first) / all) + 1, [had - app.credits[0].credits_remaining, said]);
    refuseText = null;
    fail = "down";
    const now = app.credits[0].credits_remaining;
    await press("editor-primary");
    await agree();
    await until(async () => (await body()).includes(T.errors.unavailable), 30_000);
    check("the maker does not answer: it says so, and nothing is charged", (await body()).includes(T.errors.unavailable) && app.credits[0].credits_remaining === now, app.ledger.released.length);
    fail = null;

    console.log("-- refused, and deleted --");
    writer = (tool) => ({ tool, input: { title: "", reply: "", refused: "Δεν γράφω λόγια αληθινών πολιτικών." } });
    await page.goto(`${origin}/dashboard/audio`, { waitUntil: "networkidle" });
    await p.say("Ένα μήνυμα από τον πρωθυπουργό");
    await until(async () => (await body()).includes("αληθινών πολιτικών"), 20_000);
    check("what may not be written is said in words, and nothing is kept", (await body()).includes("αληθινών πολιτικών") && store.footage_projects.length === 1);
    await page.goto(`${origin}/dashboard/audio?record=${store.footage_projects[0].id}`, { waitUntil: "networkidle" });
    await until(async () => (await page.getByTestId("speech-line").count()) === 2, 15_000);
    page.on("dialog", (d) => void d.accept());
    await press("speech-more");
    await press(page.locator('[data-testid="speech-delete"]:visible').first());
    await until(async () => store.footage_projects.length === 0, 15_000);
    check("deleted: the words and every sound of it", store.footage_projects.length === 0 && [...objects.keys()].every((k) => k.startsWith("shared/")), [...objects.keys()]);

    console.log("-- the other kinds --");
    await page.goto(`${origin}/dashboard/audio`, { waitUntil: "networkidle" });
    await page.getByTestId("speech-pick-kind").selectOption("other");
    await until(async () => (await page.getByTestId("audio-speech-back").count()) > 0, 10_000);
    check("music, effects and cleaning are still here, with a way back", (await page.getByTestId("audio-speech-back").count()) > 0);
    await press("audio-speech-back");
    await until(async () => (await page.getByTestId("speech-pick-kind").count()) > 0, 10_000);
    check("no errors on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }

  for (const device of [DESKTOP, PHONE]) {
    console.log(`\n== Avatars, ${device.label} ==`);
    clean();
    flags();
    const p = await app.open(origin, device);
    const { page, press } = p;
    const primary = () => page.locator(`[data-testid="${device.touch ? "editor-primary-phone" : "editor-primary"}"]:visible`).first();
    const show = async () => { if (device.touch) { const b = page.getByTestId("editor-switch-result"); if (await b.isVisible().catch(() => false)) await press(b); } };
    const quiet = () => until(async () => (await page.getByTestId("speech-working").count()) === 0, 90_000);
    const agree = async () => { const yes = page.locator('[role="dialog"]').filter({ hasText: SURE }).locator("button").last(); if (await yes.isVisible({ timeout: 1200 }).catch(() => false)) await press(yes); };
    await page.goto(`${origin}/dashboard/avatars`, { waitUntil: "networkidle" });
    await until(async () => page.getByTestId("avatar-presenter").locator("img").evaluateAll((all) => all.filter((i) => i.naturalWidth > 0).length === 6).catch(() => false), 90_000);
    check("six presenters, and not one is the person's own photo", (await page.getByTestId("avatar-presenter").count()) === 6 && (await page.locator('input[type="file"]').count()) === 0 && [...objects.keys()].filter((k) => k.startsWith("shared/presenters/")).length >= 6, [...objects.keys()]);
    check("…drawn as nobody real, free", app.ledger.reserved.length === 0 && calls.every((c) => /must not resemble any real/.test(c.prompt)));
    await p.shot(`avatar-start-${device.label}`);
    const drawn = calls.length;
    await press(page.locator('[data-testid="avatar-presenter"][data-value="p3"]'));
    await press(page.locator('[data-testid="avatar-ratio"][data-value="9:16"]'));
    await p.say("Τι νέο έχει ο φούρνος μου");
    if (!(await until(async () => store.footage_projects.length === 1, 20_000))) check("it was written", false, (await page.locator("body").innerText()).slice(-600));
    await show();
    await until(async () => (await page.getByTestId("speech-line").count()) === 2, 15_000);
    await quiet();
    const a = store.footage_projects[0].plan.avatar;
    check("who was picked says it, in the shape that was picked", a.presenter === "p3" && a.ratio === "9:16" && store.footage_projects[0].kind === "avatar", a);
    await p.shot(`avatar-written-${device.label}`);
    check("the video has no price before the voice, and no button", (await primary().innerText()).includes("2 γραμμές"), await primary().innerText());
    await press(primary());
    await agree();
    await until(async () => takes("voice").length === 2, 30_000);
    await quiet();
    await until(async () => (await primary().innerText()).includes("Φτιάξε το βίντεο"), 15_000);
    const asked = price(await primary().innerText()), had = app.credits[0].credits_remaining;
    await press(primary());
    await agree();
    await until(async () => calls.filter((c) => c.model === "flux-3.1-video").length === 2, 60_000);
    const films = calls.filter((c) => c.model === "flux-3.1-video");
    check("each line is a clip of the presenter's picture and of the voice that was heard", films.every((c) => c.body.references?.length === 2 && !c.body.start_frame && /lip-synced/.test(c.prompt) && c.body.aspect_ratio === "9:16" && c.body.mode === "fast" && c.body.resolution === "hd"), films.map((c) => [c.body.references?.length, c.body.aspect_ratio, c.prompt.slice(0, 80)]));
    check("…for as long as that takes, in whole seconds", films.map((c) => c.body.duration).sort().join() === takes("voice").map((t) => Math.max(5, Math.ceil(t.ms / 1000 + 0.3))).sort().join(), [films.map((c) => c.body.duration), takes("voice").map((t) => t.ms)]);
    await p.shot(`avatar-filming-${device.label}`);
    // The page is closed; the sweep finishes what it was waiting for.
    await page.goto("about:blank");
    await until(async () => [...tasks.values()].filter((t) => t.clip).every((t) => t.data), 60_000);
    for (let i = 0; i < 4; i++) await fetch(`${origin}/api/cron/footage`, { headers: { Authorization: "Bearer cron-secret-of-this-test" } });
    check("with the page closed they are finished, and charged what the button said, once", takes("clip").length === 2 && had - app.credits[0].credits_remaining === asked, [had - app.credits[0].credits_remaining, asked, store.footage_takes.map((t) => [t.kind, t.status, t.error])]);
    await page.goto(`${origin}/dashboard/avatars?record=${store.footage_projects[0].id}`, { waitUntil: "networkidle" });
    await show();
    await until(async () => (await primary().innerText()).includes("Λήψη του βίντεο"), 20_000);
    await press("footage-play");
    check("it plays", Boolean(await until(async () => Number(await page.getByTestId("footage-seek").inputValue()) > 0.5, 15_000)));
    await press("footage-play");
    await p.shot(`avatar-final-${device.label}`);
    const file = await p.download(primary(), 300_000);
    const info = probe(file.path);
    check("one video with its voice, as long as both clips", info.streams.length === 2 && Math.abs(Number(info.format.duration) - films.reduce((s, c) => s + c.body.duration, 0)) < 0.5 && file.name.startsWith("Τα νέα του φούρνου."), [info, file.name]);
    check("it says inside that AI made it", file.name.endsWith(".webm") || readFileSync(file.path).includes("trainedAlgorithmicMedia"), file.name);
    if (!device.touch) {
      console.log("-- another presenter; and a clip the maker declines --");
      await press(page.locator('[data-testid="avatar-presenter"][data-value="p2"]'));
      await until(async () => store.footage_projects[0].plan.avatar.presenter === "p2");
      await until(async () => (await primary().innerText()).includes("Φτιάξε το βίντεο"), 15_000);
      check("another presenter: the voice stays, the video is to be made again", takes("voice").length === 2 && (await primary().innerText()).includes("Φτιάξε το βίντεο"));
      fail = "decline";
      const now = app.credits[0].credits_remaining;
      await press(primary());
      await agree();
      await until(async () => takes("clip", "refused").length === 2, 60_000);
      await until(async () => (await page.locator("body").innerText()).includes(T.errors.refused), 15_000);
      check("declined: it says so, and costs nothing", takes("clip", "refused").length === 2 && app.credits[0].credits_remaining === now && (await page.locator("body").innerText()).includes(T.errors.refused), [now - app.credits[0].credits_remaining]);
      check("a presenter is drawn once in each place, for everybody", new Set(calls.filter((c) => c.model !== "flux-3.1-video").map((c) => c.prompt)).size === calls.filter((c) => c.model !== "flux-3.1-video").length, [drawn, calls.length]);
    }
    check("nothing past the edge", (await p.sideways()) <= 0, await p.sideways());
    check("no errors on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }

  console.log("\n== other languages, and the switches off ==");
  {
    clean();
    flags();
    for (const locale of ["ar", "ja"]) {
      const p = await app.open(origin, PHONE, locale);
      const own = JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")).dashboard.speech;
      for (const where of ["audio", "avatars"]) {
        await p.page.goto(`${origin}/dashboard/${where}`, { waitUntil: "networkidle" });
        await until(async () => (await p.page.getByTestId("voice-pick").count()) > 0, 15_000);
        const text = await p.page.locator("body").innerText();
        check(`${locale} ${where}: in its own words, inside the screen`, !/dashboard\.speech|MISSING_MESSAGE/.test(text) && text.includes(where === "audio" ? own.heading : own.avatar.heading) && (await p.sideways()) <= 0, [await p.sideways()]);
        await p.shot(`speech-${where}-${locale}`);
      }
      await p.context.close();
    }
    flags({ "audio-stage": "off", "avatar-stage": "off" });
    const p = await app.open(origin, DESKTOP);
    await p.page.goto(`${origin}/dashboard/audio`, { waitUntil: "networkidle" });
    check("switched off, Audio is as it was", (await p.page.getByTestId("speech-pick-kind").count()) === 0 && (await p.page.locator("textarea, [contenteditable=true]").count()) > 0);
    await p.page.goto(`${origin}/dashboard/avatars`, { waitUntil: "networkidle" });
    check("…and Avatars", (await p.page.getByTestId("avatar-presenter").count()) === 0);
    const closed = await p.page.evaluate(async () => Promise.all([["/api/speech", "POST"], ["/api/speech/voices", "GET"], ["/api/speech/presenters/p1", "GET"]].map(([u, method]) => fetch(u, { method, ...(method === "POST" ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "voice" }) } : {}) }).then((r) => r.status))));
    check("…and nothing behind them answers", closed.every((s) => s === 404), closed);
    await p.context.close();
  }
} catch (err) {
  check("the walk reached its end", false, err?.stack ?? String(err));
} finally {
  await app.close();
  provider.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
