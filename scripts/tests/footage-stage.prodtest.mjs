/*
 * VIDEO AND FILMS ON THE SCREENS THE OWNER APPROVED, IN THE BUILT APP
 * (docs/design/approved/15-Video.png, 16-Films.png; the switches "video-stage" and "film-stage").
 *
 * Run: node scripts/tests/footage-stage.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/footage-stage.prodtest.mjs
 *
 * Black Forest Labs is answered on this machine in its own shape: a task that is asked
 * for, looked at, and fetched. Its pictures are drawn here and its clips are made from the
 * picture each one was given, with ffmpeg (it must be installed). The routes, the rows, the
 * credits, the player and the file that comes down are the real ones, and the file is read
 * here with ffprobe, not with what wrote it.
 */
import { execFile, execFileSync } from "node:child_process";
import http from "node:http";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import { loadTs } from "./load-ts.mjs";
import { DESKTOP, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const run = promisify(execFile);
const { check, done } = scorer();
const { readProvenance } = await loadTs("src/lib/images/provenance.ts");
const work = mkdtempSync(join(tmpdir(), "footage-"));
const T = JSON.parse(readFileSync("messages/el.json", "utf8")).dashboard.footage;
const SURE = JSON.parse(readFileSync("messages/el.json", "utf8")).credits.estimate.confirmTitle;
const W = { "1:1": [512, 512], "4:5": [460, 576], "3:4": [432, 576], "9:16": [360, 640], "16:9": [640, 360] };
const GROUNDS = ["#2a3b5c", "#3a2a1c", "#4f7a8c", "#1f1c19", "#5c4630", "#33415c"];

const calls = [];
const tasks = new Map();
let n = 0;
let hold = false;
let fail = null;
const provider = http.createServer((req, res) => {
  const parts = [];
  req.on("data", (c) => parts.push(c));
  req.on("end", async () => {
    const json = (code, data) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(data)); };
    const url = new URL(req.url, "http://x");
    const here = `http://127.0.0.1:${provider.address().port}`;
    if (url.pathname === "/v1/get_result") {
      const task = tasks.get(url.searchParams.get("id"));
      if (!task) return json(404, { status: "Task not found" });
      if (task.looks++ < 1 || (task.clip && hold) || !task.data) return json(200, { id: task.id, status: "Generating", result: null });
      return json(200, task.declined ? { id: task.id, status: "Content Moderated", result: null } : { id: task.id, status: "Ready", result: { sample: `${here}/delivery/${task.id}.${task.clip ? "mp4" : "png"}` } });
    }
    const file = url.pathname.match(/^\/delivery\/(.+)\.(mp4|png)$/);
    if (file) { res.writeHead(200, { "Content-Type": file[2] === "mp4" ? "video/mp4" : "image/png" }); return res.end(tasks.get(file[1]).data); }
    const body = JSON.parse(Buffer.concat(parts).toString() || "{}");
    const model = url.pathname.replace("/v1/", "");
    const call = { model, body, prompt: body.prompt };
    calls.push(call);
    const id = `task-${++n}`;
    const task = { id, looks: 0, clip: model === "flux-3.1-video", data: null, declined: fail === "decline" };
    tasks.set(id, task);
    if (fail === "down") return json(503, { detail: "down" });
    json(200, { id, polling_url: `${here}/v1/get_result?id=${id}` });
    const [w, h] = W[body.aspect_ratio] ?? W["16:9"];
    if (!task.clip) {
      task.data = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 100 100" preserveAspectRatio="none"><rect width="100" height="100" fill="${GROUNDS[n % GROUNDS.length]}"/><circle cx="50" cy="46" r="18" fill="#e7c48a"/><rect y="74" width="100" height="26" fill="#00000044"/></svg>`)).png().toBuffer();
      return;
    }
    const from = join(work, `${id}.png`), to = join(work, `${id}.mp4`);
    writeFileSync(from, await sharp(Buffer.from(body.start_frame, "base64")).resize(w, h, { fit: "cover" }).png().toBuffer());
    await run("ffmpeg", ["-y", "-loglevel", "error", "-loop", "1", "-framerate", "24", "-i", from, "-f", "lavfi", "-i", `sine=frequency=${300 + n * 20}:sample_rate=48000`, "-t", String(body.duration), "-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-pix_fmt", "yuv420p", "-c:a", "libopus", "-ac", "2", "-movflags", "+faststart", to]);
    task.data = readFileSync(to);
  });
});
await new Promise((r) => provider.listen(0, "127.0.0.1", r));

const SCENES = [["Ο φούρνος ανοίγει", 7], ["Κουλούρια βγαίνουν ζεστά", 8], ["Κουλούρι στην παραλία", 8], ["Λογότυπο και ώρες", 7]];
const scene = ([title, seconds], i, more = {}) => ({ title, seconds, picture: `A small bakery, view ${i + 1}`, motion: `The camera moves closer, ${i + 1}`, says: "", words: i === 3 ? "Ανοιχτά από τις 6" : "", who: i < 2 ? ["p1"] : [], ...more });
const ANNA = { id: "p1", name: "Άννα", role: "Φουρνάρισσα, 60", look: "a woman of sixty, grey hair in a bun, white apron", voice: "low and warm" };
const FILM = {
  title: "Το τελευταίο ταψί", reply: "Έγραψα μια ταινία πέντε πλάνων.", style: "warm tungsten night, cool dawn",
  script: [{ kind: "scene", text: "ΝΥΧΤΑ. Ο ΦΟΥΡΝΟΣ", own: false }, { kind: "action", text: "Μια γιαγιά κρατά ανοιχτό τον φούρνο της μία τελευταία νύχτα.", own: true }, { kind: "line", who: "Άννα", text: "Ένα ταψί ακόμα.", own: false }],
  people: [ANNA, { id: "p2", name: "Νίκος", role: "Ο εγγονός της, 17", look: "a boy of seventeen, dark curls, red jumper" }],
  places: [{ id: "l1", name: "Φούρνος", when: "Νύχτα", look: "a small stone bakery with a wood oven" }, { id: "l2", name: "Γειτονιά", when: "Αυγή", look: "a narrow street at dawn" }],
};
let writer = null;
const answer = (body) => {
  const tool = body.tool_choice?.name;
  if (writer) return writer(tool, body);
  if (tool === "write_video") return { tool, input: { title: "Καλοκαίρι", reply: "Τέσσερις σκηνές για τον φούρνο σου.", style: "warm morning light", people: [ANNA], photos: [], scenes: SCENES.map((s, i) => scene(s, i)) } };
  if (tool === "write_film") return { tool, input: { ...FILM, scenes: Array.from({ length: 5 }, (_, i) => ({ title: `Πλάνο ${i + 1}`, seconds: 12, picture: `Shot ${i + 1} of the bakery`, motion: "slow push", says: i === 2 ? "Ένα ταψί ακόμα." : "", who: [i % 2 ? "p2" : "p1"], place: i < 3 ? "l1" : "l2" })) } };
  if (tool === "change_scenes") return { tool, input: { reply: "Άλλαξε η παραλία.", scenes: [{ id: "s3", title: "Κουλούρι στο κύμα", picture: "A sesame ring on wet sand", motion: "a wave comes in" }] } };
  if (tool === "write_score") return { tool, input: { kind: "music", title: "Ήρεμο", bpm: 90, tracks: [{ instrument: "piano", volume: 0.8, notes: [{ at: 0, len: 2, midi: 60, vel: 0.7 }, { at: 2, len: 2, midi: 64, vel: 0.7 }, { at: 4, len: 4, midi: 67, vel: 0.7 }] }] } };
  return null;
};

const store = { footage_projects: [], footage_takes: [] };
const objects = new Map();
const base = `http://127.0.0.1:${provider.address().port}`;
const app = await startStage({
  store, answer,
  env: { GEMINI_API_KEY: "", GOOGLE_API_KEY: "", BFL_API_KEY: "", BFL_TEST_BASE: base, VERCEL: "", CRON_SECRET: "cron-secret-of-this-test" },
  defaults: { footage_takes: { provider_url: null, reservation_id: null, path: null, error: null, started_at: null, finished_at: null }, footage_projects: {} },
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
    const type = key.endsWith(".mp4") ? "video/mp4" : data[0] === 0xff ? "image/jpeg" : "image/png";
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "");
    const a = range ? Number(range[1]) : 0, b = range && range[2] ? Number(range[2]) : data.length - 1;
    res.writeHead(range ? 206 : 200, { "Content-Type": type, "Accept-Ranges": "bytes", "Content-Length": b - a + 1, "Access-Control-Allow-Origin": "*", ...(range ? { "Content-Range": `bytes ${a}-${b}/${data.length}` } : {}) });
    res.end(data.subarray(a, b + 1));
    return true;
  },
});
const probe = (path) => JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,width,height,nb_read_packets", "-count_packets", "-show_entries", "format=duration,format_name", "-of", "json", path]).toString());
const takes = (kind, status = "ready") => store.footage_takes.filter((t) => t.kind === kind && t.status === status);
const clean = () => { for (const k of Object.keys(store)) store[k].length = 0; objects.clear(); calls.length = 0; app.ledger.reserved.length = app.ledger.settled.length = app.ledger.released.length = 0; app.credits[0].credits_remaining = 3000; hold = false; fail = null; writer = null; };

try {
  const origin = await app.start("customer", { BFL_API_KEY: "placeholder" });
  app.setFlags({ "video-stage": "everyone", "film-stage": "everyone", "films-tool": "everyone" });
  const flags = (more = {}) => app.setFlags({ "video-stage": "everyone", "film-stage": "everyone", "films-tool": "everyone", "editor-shell": "everyone", ...more });

  for (const device of [DESKTOP, PHONE]) {
    console.log(`\n== Video, ${device.label} ==`);
    clean();
    flags();
    const p = await app.open(origin, device);
    const { page, press } = p;
    const primary = device.touch ? "editor-primary-phone" : "editor-primary";
    const show = async () => { if (device.touch) { const b = page.getByTestId("editor-switch-result"); if (await b.isVisible().catch(() => false)) await press(b); } };
    const quiet = () => until(async () => (await page.getByTestId("video-working").count()) === 0, 90_000);
    const label = () => page.locator(`[data-testid="${primary}"]:visible`).first().innerText();
    const agree = async () => { const yes = page.locator('[role="dialog"]').filter({ hasText: SURE }).locator("button").last(); if (await yes.isVisible({ timeout: 1500 }).catch(() => false)) await press(yes); };
    await page.goto(`${origin}/dashboard/video-studio`, { waitUntil: "networkidle" });
    check("the start: what it is for, its kind, length and shape in the field", (await page.getByTestId("video-pick-length").inputValue()) === "30" && (await page.getByTestId("video-pick-ratio").count()) === 1 && (await page.locator("body").innerText()).includes(T.video.heading));
    await page.getByTestId("video-pick-ratio").selectOption("9:16");
    await p.shot(`video-stage-start-${device.label}`);
    await p.say("Ένα reel 30 δευτερολέπτων για τον φούρνο μου");
    await until(async () => store.footage_takes.length > 0, 20_000);
    await show();
    await until(async () => takes("picture").length === 4, 60_000);
    await quiet();
    check("four scenes, each drawn at once as a picture", takes("picture").length === 4 && calls.filter((c) => c.model === "flux-3-image-klein").length === 4 && (await page.getByTestId("footage-scene").count()) === 4, [store.footage_takes.map((t) => [t.kind, t.status, t.error]), calls.map((c) => c.model)]);
    check("the others were drawn after the first, and look at it", calls.filter((c) => c.model === "flux-3-image-klein").map((c) => (c.body.images ?? []).length).join() === "0,1,1,1", calls.map((c) => [(c.body.images ?? []).length, c.prompt.slice(0, 60)]));
    check("the writer was told the length, the shape and what may not be made", /30 seconds in all/.test(JSON.stringify(app.model[0].system)) && /politicians/.test(JSON.stringify(app.model[0].system)));
    check("each scene says when it is", (await page.getByTestId("footage-strip").innerText()).includes("0:07–0:15"), await page.getByTestId("footage-strip").innerText());
    check("the writing and the pictures were paid, and nothing is held still", app.ledger.settled.length === 5 && app.ledger.reserved.length === 5 && app.ledger.released.length === 0, [app.ledger.settled.length, app.ledger.reserved.length]);
    await p.shot(`video-stage-drafts-${device.label}`);

    // A draft plays as a video already.
    await press(page.getByTestId("footage-play"));
    await page.waitForTimeout(1200);
    check("the drafts play as one video", Number(await page.getByTestId("footage-seek").inputValue()) > 0.6, await page.getByTestId("footage-seek").inputValue());
    await press(page.getByTestId("footage-play"));
    await page.getByTestId("footage-seek").evaluate((e) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(e, "25"); e.dispatchEvent(new Event("input", { bubbles: true })); });
    check("…and its words are on the scene they belong to", Boolean(await until(async () => (await page.getByTestId("footage-words").innerText().catch(() => "")) === "Ανοιχτά από τις 6")));

    console.log("-- one scene, changed --");
    await press(page.locator('[data-testid="footage-scene"][data-value="s3"]'));
    await p.say("Βάλ’ το στην παραλία, δίπλα στο κύμα");
    await until(async () => store.footage_projects[0].plan.scenes[2].rev === 2, 20_000);
    await until(async () => takes("picture").length === 5, 40_000);
    await show();
    await quiet();
    const rows = store.footage_projects[0].plan.scenes;
    check("only the chosen one changed, and only it was drawn again", rows.map((s) => s.rev).join() === "1,1,2,1" && calls.filter((c) => c.model === "flux-3-image-klein").length === 5 && /wet sand/.test(calls.at(-1).prompt), rows.map((s) => s.rev));
    await press(page.locator('[data-testid="footage-scene"][data-value="s3"][aria-pressed="true"]'));

    if (!device.touch) {
      console.log("-- by hand --");
      await press(page.locator('[data-testid="footage-scene"][data-value="s2"]'));
      await press("video-words");
      const before = app.ledger.settled.length;
      await p.say("Ζεστά κάθε πρωί");
      await until(async () => store.footage_projects[0].plan.scenes[1].words === "Ζεστά κάθε πρωί");
      check("words on a scene are free, and it is not drawn again", app.ledger.settled.length === before && store.footage_projects[0].plan.scenes[1].rev === 1);
      await press("video-longer");
      await until(async () => store.footage_projects[0].plan.scenes[1].seconds === 9);
      check("a second longer, and the ones after it move", (await page.getByTestId("footage-strip").innerText()).includes("0:07–0:16"));
      await press("video-shorter");
      await until(async () => store.footage_projects[0].plan.scenes[1].seconds === 8);
      await press(page.locator('[data-testid="footage-scene"][data-value="s2"][aria-pressed="true"]'));
      console.log("-- credits that do not reach --");
      app.credits[0].credits_remaining = 400;
      await page.reload({ waitUntil: "networkidle" });
      const id = store.footage_projects[0].id;
      await page.goto(`${origin}/dashboard/video-studio?record=${id}`, { waitUntil: "networkidle" });
      await until(async () => (await page.getByTestId("video-short").count()) > 0, 15_000);
      const said = (await page.getByTestId("video-short").innerText().catch(() => ""));
      check("it says how many credits there are, what all of them need, and for how many they do", said.includes("400") && /Φτάνουν για \d/.test(said), said);
      check("…and the button is for as many as they reach", /· 1 σκηνή|· 2 σκηνές/.test(await label()), await label());
      await p.shot("video-stage-short");
      app.credits[0].credits_remaining = 3000;
      await page.goto(`${origin}/dashboard/video-studio?record=${id}`, { waitUntil: "networkidle" });
      await until(async () => (await page.getByTestId("footage-scene").count()) === 4, 15_000);
    }

    console.log("-- the final --");
    const price = Number((await label()).match(/(\d[\d.]*) credits/)?.[1].replace(/\./g, ""));
    const had = app.ledger.settled.length, left = app.credits[0].credits_remaining;
    hold = true;
    await press(page.locator(`[data-testid="${primary}"]:visible`).first());
    await agree();
    await until(async () => takes("clip", "working").length === 4 && calls.filter((c) => c.model === "flux-3.1-video").length === 4, 30_000);
    const films = calls.filter((c) => c.model === "flux-3.1-video");
    check("four clips asked for, each beginning as its own picture, for its seconds", films.length === 4 && films.every((c) => c.body.start_frame?.length > 500 && c.body.mode === "fast" && c.body.resolution === "hd" && c.body.aspect_ratio === "9:16" && c.body.safety_tolerance === 2) && films.map((c) => c.body.duration).sort().join() === "7,7,8,8", films.map((c) => [c.body.duration, c.body.mode, c.body.aspect_ratio]));
    await p.shot(`video-stage-filming-${device.label}`);
    check("nothing is charged while it is being made", app.ledger.settled.length === had && app.ledger.reserved.length >= had + 4);
    // The page is closed; the sweep finishes what it was waiting for.
    await page.goto("about:blank");
    hold = false;
    await until(async () => [...tasks.values()].filter((t) => t.clip).every((t) => t.data), 60_000);
    const denied = await fetch(`${origin}/api/cron/footage`).then((r) => r.status);
    for (let i = 0; i < 3; i++) await fetch(`${origin}/api/cron/footage`, { headers: { Authorization: "Bearer cron-secret-of-this-test" } });
    check("with the page closed, the sweep keeps and charges them; a stranger cannot run it", takes("clip").length === 4 && denied === 401, [store.footage_takes.filter((t) => t.kind === "clip").map((t) => [t.status, t.error]), denied]);
    check("what was charged is what the button said", left - app.credits[0].credits_remaining === price, [left - app.credits[0].credits_remaining, price]);
    for (let i = 0; i < 2; i++) await fetch(`${origin}/api/cron/footage`, { headers: { Authorization: "Bearer cron-secret-of-this-test" } });
    check("once", left - app.credits[0].credits_remaining === price);
    await page.goto(`${origin}/dashboard/video-studio?record=${store.footage_projects[0].id}`, { waitUntil: "networkidle" });
    await until(async () => (await page.locator('[data-testid="footage-scene"][data-clip="true"]').count()) === 4, 20_000);
    check("opened again, every scene is final", (await page.locator('[data-testid="footage-scene"][data-clip="true"]').count()) === 4);
    await press(page.getByTestId("footage-play"));
    const moved = await until(async () => Number(await page.getByTestId("footage-seek").inputValue()) > 0.5, 10_000);
    check("the clips play", Boolean(moved), await page.locator("video").evaluate((v) => [v.readyState, v.error?.message, v.src.slice(-60)]).catch((e) => String(e)));
    await press(page.getByTestId("footage-play"));
    await p.shot(`video-stage-final-${device.label}`);
    const file = await p.download(page.locator(`[data-testid="${primary}"]:visible`).first(), 300_000);
    const info = probe(file.path);
    const video = info.streams.find((s) => s.codec_type === "video"), audio = info.streams.find((s) => s.codec_type === "audio");
    check("one file, as long as all of them, with sound", Math.abs(Number(info.format.duration) - 30) < 0.5 && Boolean(audio) && file.name.startsWith("Καλοκαίρι."), [info, file.name]);
    check("its words are in it, so it was drawn at the full size of the frame", video.width === 720 && video.height === 1280, video);
    check("it says inside that AI made it", file.name.endsWith(".webm") || readProvenance(new Uint8Array(readFileSync(file.path))).verdict === "ai", file.name);
    check("nothing past the edge", (await p.sideways()) <= 0, await p.sideways());
    check("no errors on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }

  console.log("\n== the clips as they are, and what goes wrong ==");
  {
    clean();
    flags();
    writer = (tool) => (tool === "write_video" ? { tool, input: { title: "Δύο", reply: "Δύο.", style: "x", people: [], photos: [], scenes: [scene(["Α", 5], 0, { who: [] }), scene(["Β", 5], 1, { who: [] })] } } : null);
    const p = await app.open(origin, DESKTOP);
    const { page, press } = p;
    await page.goto(`${origin}/dashboard/video-studio`, { waitUntil: "networkidle" });
    await page.getByTestId("video-pick-length").selectOption("10");
    await p.say("Κάτι μικρό");
    await until(async () => takes("picture").length === 2, 60_000);
    await until(async () => (await page.getByTestId("video-working").count()) === 0, 30_000);
    fail = "decline";
    const go = async () => { await press("editor-primary"); const yes = page.locator('[role="dialog"]').filter({ hasText: SURE }).locator("button").last(); if (await yes.isVisible({ timeout: 1500 }).catch(() => false)) await press(yes); };
    const before = app.credits[0].credits_remaining;
    await go();
    await until(async () => takes("clip", "refused").length === 2, 60_000);
    check("what the provider declines is said, and costs nothing", takes("clip", "refused").length === 2 && app.credits[0].credits_remaining === before && app.ledger.released.length >= 2, store.footage_takes.map((t) => [t.kind, t.status]));
    await until(async () => (await page.getByTestId("footage-strip").innerText()).includes(T.state.refused), 15_000);
    check("…on the scene itself", (await page.getByTestId("footage-strip").innerText()).includes(T.state.refused));
    fail = null;
    await until(async () => (await page.getByTestId("video-working").count()) === 0, 30_000);
    await go();
    await until(async () => takes("clip").length === 2, 90_000);
    await until(async () => (await page.locator('[data-testid="footage-scene"][data-clip="true"]').count()) === 2, 30_000);
    await until(async () => (await page.getByTestId("video-working").count()) === 0, 30_000);
    const file = await p.download("editor-primary");
    const info = probe(file.path);
    const given = [...tasks.values()].filter((t) => t.clip && t.data && !t.declined).slice(-2).map((t, i) => { const f = join(work, `given-${i}.mp4`); writeFileSync(f, t.data); return probe(f); });
    const packets = (x) => Number(x.streams.find((s) => s.codec_type === "video").nb_read_packets);
    check("with nothing to add, the clips' own frames are in the file, none made again", file.name.endsWith(".mp4") && packets(info) === packets(given[0]) + packets(given[1]) && Math.abs(Number(info.format.duration) - 10) < 0.3, [info, given.map(packets), file.name]);
    check("…and the label with them", readProvenance(new Uint8Array(readFileSync(file.path))).verdict === "ai");

    console.log("-- a photo of somebody --");
    clean();
    writer = (tool) => (tool === "write_video" ? { tool, input: { title: "Φωτογραφία", reply: "Έτοιμο.", style: "x", people: [], photos: [{ person: true }, { person: false }], scenes: [scene(["Α", 5], 0, { who: [], photo: 0 }), scene(["Β", 5], 1, { who: [], photo: 1 })] } } : null);
    await page.goto(`${origin}/dashboard/video-studio`, { waitUntil: "networkidle" });
    await page.getByTestId("video-pick-length").selectOption("10");
    const photo = (c) => sharp({ create: { width: 300, height: 200, channels: 3, background: c } }).jpeg().toBuffer();
    await page.locator('input[type="file"]').first().setInputFiles([{ name: "a.jpg", mimeType: "image/jpeg", buffer: await photo("#aa3311") }, { name: "b.jpg", mimeType: "image/jpeg", buffer: await photo("#1133aa") }]);
    await until(async () => (await page.getByTestId("video-photos").locator("img").count()) === 2, 10_000);
    await p.say("Κάνε τις φωτογραφίες μου βίντεο");
    await until(async () => takes("picture").length === 2, 60_000);
    const plan = store.footage_projects[0].plan;
    check("the photo with a person in it is not used; the other is the scene's picture, free", plan.scenes[0].photo === null && plan.scenes[1].photo === 1 && calls.length === 1 && takes("picture").some((t) => t.path === plan.photos[1] && t.credits === 0), [plan.scenes.map((s) => s.photo), calls.length]);
    await until(async () => (await page.locator("body").innerText()).includes("αληθινό άνθρωπο"), 10_000);
    check("…and it says so", (await page.locator("body").innerText()).includes("αληθινό άνθρωπο"));

    console.log("-- refused by the writer, and a file deleted --");
    writer = (tool) => ({ tool, input: { title: "", reply: "", refused: "Δεν φτιάχνω βίντεο με αληθινούς πολιτικούς." } });
    await page.goto(`${origin}/dashboard/video-studio`, { waitUntil: "networkidle" });
    await p.say("Ένα βίντεο με τον πρωθυπουργό");
    await until(async () => (await page.locator("body").innerText()).includes("αληθινούς πολιτικούς"), 20_000);
    check("what may not be made is said in words, and nothing is kept", (await page.locator("body").innerText()).includes("αληθινούς πολιτικούς") && store.footage_projects.length === 1);
    await page.goto(`${origin}/dashboard/video-studio?record=${store.footage_projects[0].id}`, { waitUntil: "networkidle" });
    page.on("dialog", (d) => void d.accept());
    await press("video-more");
    await press(page.locator('[data-testid="video-delete"]:visible').first());
    await until(async () => store.footage_projects.length === 0 && objects.size === 0, 15_000);
    check("deleted: the video and every file of it", store.footage_projects.length === 0 && objects.size === 0, [store.footage_projects.length, [...objects.keys()]]);
    await p.context.close();
  }

  for (const device of [DESKTOP, PHONE]) {
    console.log(`\n== Films, ${device.label} ==`);
    clean();
    app.credits[0].credits_remaining = 9000;
    flags();
    const p = await app.open(origin, device);
    const { page, press } = p;
    const primary = device.touch ? "editor-primary-phone" : "editor-primary";
    const button = () => page.locator(`[data-testid="${primary}"]:visible`).first();
    const show = async () => { if (device.touch) { const b = page.getByTestId("editor-switch-result"); if (await b.isVisible().catch(() => false)) await press(b); } };
    const ready = (word) => until(async () => (await button().innerText().catch(() => "")).includes(word) && (await button().isEnabled()), 60_000);
    const agree = async () => { const yes = page.locator('[role="dialog"]').filter({ hasText: SURE }).locator("button").last(); if (await yes.isVisible({ timeout: 1500 }).catch(() => false)) await press(yes); };
    await page.goto(`${origin}/dashboard/films`, { waitUntil: "networkidle" });
    await press("film-costs-open");
    const costs = await page.getByTestId("film-costs").innerText();
    check("what one minute, ten, an hour and three come to, before anything is written", /1 λεπτό/.test(costs) && /3 ώρες/.test(costs) && costs.includes(T.film.tooLong), costs);
    await p.shot(`film-stage-start-${device.label}`);
    await p.say("Μια γιαγιά κρατά ανοιχτό τον φούρνο της μία τελευταία νύχτα.");
    await until(async () => store.footage_projects.length === 1, 20_000);
    await show();
    await until(async () => (await page.getByTestId("film-script").count()) > 0, 15_000);
    check("the script to read, with what the person wrote told apart", (await page.locator('[data-testid="film-script"] [data-own="true"]').innerText()).includes("γιαγιά") && (await page.locator('[data-testid="film-script"] [data-own="false"]').count()) === 1 + 0, await page.locator('[data-testid="film-script"]').innerHTML().then((h) => h.slice(0, 500)));
    check("nothing is drawn before it is approved", calls.length === 0);
    await p.shot(`film-stage-script-${device.label}`);
    await press("film-more");
    const [paper] = await Promise.all([page.waitForEvent("download", { timeout: 30_000 }), press("film-script-pdf")]);
    const bytes = readFileSync(await paper.path());
    check("the script on paper: a real PDF, with its own name", bytes.subarray(0, 5).toString() === "%PDF-" && bytes.length > 3000 && /\.pdf$/.test(paper.suggestedFilename()), `${paper.suggestedFilename()} ${bytes.length}`);
    await press(button());
    await ready("Σχεδίασέ τους");
    await press(button());
    await agree();
    await until(async () => takes("picture").length === 4, 60_000);
    check("two people and two places, drawn from what is written of them", calls.length === 4 && calls.some((c) => /grey hair in a bun/.test(c.prompt)) && calls.some((c) => /wood oven/.test(c.prompt)));
    await ready("Εγκρίνω");
    await p.shot(`film-stage-cast-${device.label}`);
    await press(button());
    await ready("Σχεδίασε 5");
    await press(button());
    await agree();
    await until(async () => takes("picture").length === 9, 90_000);
    const shots = calls.slice(4);
    check("every shot is drawn with the pictures of who is in it and where", shots.length === 5 && shots.every((c) => (c.body.images ?? []).length >= 2), shots.map((c) => (c.body.images ?? []).length));
    await ready("Εγκρίνω");
    // One shot, by hand: another angle is another picture of it, and of it alone.
    await press(page.locator('[data-testid="film-shot"][data-value="s2"]'));
    const tools = await page.getByTestId("film-toolbox").innerText();
    check("a shot chosen: its angle, its light and its camera, in words", /Γωνία κάμερας/.test(tools) && /Φωτισμός/.test(tools) && /Κίνηση κάμερας/.test(tools) && !/dashboard\./.test(tools), tools);
    await page.getByTestId("film-pick-angle").selectOption("low");
    await until(async () => store.footage_projects[0].plan.scenes[1].rev === 2);
    await ready("Σχεδίασε 1");
    await p.shot(`film-stage-shot-${device.label}`);
    await press(button());
    await until(async () => takes("picture").length === 10, 30_000);
    check("another angle is drawn again, and no other shot is", /looking up/.test(calls.at(-1).prompt) && calls.length === 10);
    await ready("Εγκρίνω");
    await page.getByTestId("film-pick-move").selectOption("pan");
    await until(async () => store.footage_projects[0].plan.scenes[1].rev === 3);
    await page.waitForTimeout(1500);
    check("another movement of the camera keeps the picture", calls.length === 10 && (await button().innerText()).includes("Εγκρίνω"), await button().innerText());
    await press(page.locator('[data-testid="film-shot"][data-value="s2"][aria-pressed="true"]'));
    await press(button());
    await ready("Ξεκίνα το γύρισμα");
    const price = Number((await button().innerText()).match(/(\d[\d.]*) credits/)?.[1].replace(/\./g, ""));
    await p.shot(`film-stage-board-${device.label}`);
    hold = true;
    await press(button());
    await agree();
    await until(async () => takes("clip", "working").length === 4, 30_000);
    check("the most it may cost is what was approved", store.footage_projects[0].plan.budget === price, [store.footage_projects[0].plan.budget, price]);
    check("four at a time in the order of the film, and the rest wait", takes("clip", "waiting").map((t) => t.scene).join() === "s5", store.footage_takes.filter((t) => t.kind === "clip").map((t) => t.status));
    await until(async () => (await page.getByTestId("film-pause").count()) > 0, 15_000);
    await p.shot(`film-stage-shooting-${device.label}`);
    await press("film-pause");
    await until(async () => store.footage_projects[0].plan.paused === true);
    hold = false;
    await until(async () => takes("clip").length === 4, 90_000);
    await page.waitForTimeout(5000);
    check("paused: what was begun is finished, and nothing new begins", takes("clip").length === 4 && takes("clip", "waiting").length === 1, store.footage_takes.filter((t) => t.kind === "clip").map((t) => t.status));
    const meter = await page.getByTestId("film-credits").innerText();
    check("the bar says what was spent of what was approved", meter.includes(String(price)) || meter.replace(/\./g, "").includes(String(price)), [meter, price]);
    await press("film-pause");
    await until(async () => store.footage_projects[0].plan.paused === false);
    await until(async () => takes("clip").length === 5, 90_000);
    await ready("Εγκρίνω");
    check("gone on, and finished", takes("clip").length === 5 && store.footage_takes.filter((t) => t.kind === "clip").length === 5, store.footage_takes.filter((t) => t.kind === "clip").map((t) => t.status));
    await press(button());
    await until(async () => (await page.getByTestId("film-sound").count()) > 0);
    await press(page.locator('[data-testid="film-music"]'));
    await until(async () => store.footage_projects[0].plan.music !== null, 30_000);
    await press(page.locator('[data-testid="film-subtitles"]'));
    await until(async () => store.footage_projects[0].plan.subtitles === true);
    check("music under it, and what is said written out", store.footage_projects[0].plan.music?.kind === "music");
    await p.shot(`film-stage-sound-${device.label}`);
    await ready("Εγκρίνω");
    await press(button());
    await ready("Λήψη");
    await p.shot(`film-stage-edit-${device.label}`);
    if (!device.touch) {
      const file = await p.download(button(), 600_000);
      const info = probe(file.path);
      check("the film: every shot, and three seconds of titles that say AI made it", Math.abs(Number(info.format.duration) - 63) < 0.5 && info.streams.length === 2, info);
      writeFileSync(join(work, "film.bin"), readFileSync(file.path));
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", "61.5", "-i", file.path, "-frames:v", "1", join(process.env.SHOT_DIR ?? work, "film-titles.png")]);
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", "30", "-i", file.path, "-frames:v", "1", join(process.env.SHOT_DIR ?? work, "film-subtitle.png")]);
    }
    check("nothing past the edge", (await p.sideways()) <= 0, await p.sideways());
    check("no errors on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }

  console.log("\n== other languages, and the switches off ==");
  {
    clean();
    flags();
    for (const [locale, said] of [["ar", "مخبز صغير عند الفجر"], ["ja", "夜明けの小さなパン屋さんが窓を開けて朝の光が入ってくる動画"], ["zh", "黎明时分一家小面包店打开窗户清晨的阳光照进来的短视频"]]) {
      const q = await app.open(origin, PHONE, locale);
      await q.page.goto(`${origin}/dashboard/video-studio`, { waitUntil: "networkidle" });
      await q.say(said);
      await until(async () => (await q.page.getByTestId("footage-scene").count()) === 4, 60_000);
      await q.shot(`video-stage-${locale}`);
      check(`${locale}: made on a phone, nothing past the edge`, (await q.page.getByTestId("footage-scene").count()) === 4 && (await q.sideways()) <= 0, await q.sideways());
      await q.context.close();
    }
    app.setFlags({ "video-stage": "off", "film-stage": "off", "films-tool": "everyone", "editor-shell": "everyone" });
    const off = await app.open(origin, DESKTOP);
    await off.page.goto(`${origin}/dashboard/video-studio`, { waitUntil: "networkidle" });
    check("off: Video as before", (await off.page.getByTestId("video-pick-length").count()) === 0 && (await off.page.getByTestId("video-aspect").count()) === 3);
    await off.page.goto(`${origin}/dashboard/films`, { waitUntil: "networkidle" });
    check("off: Films as before", (await off.page.getByTestId("film-costs-open").count()) === 0);
    const status = await off.page.evaluate(async () => (await fetch("/api/footage", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).status);
    check("…and the routes answer that they are not there", status === 404, status);
    flags();
    await off.page.goto(`${origin}/dashboard/video-studio`, { waitUntil: "networkidle" });
    await off.page.getByTestId("video-pick-kind").selectOption("graphics");
    check("moving graphics, the Video of before, is the other kind", (await off.page.getByTestId("video-aspect").count()) === 3);
    await off.press("video-filmed");
    check("…and back", (await off.page.getByTestId("video-pick-length").count()) === 1);
    await off.context.close();
  }
} catch (err) {
  check("the walk reached its end", false, err?.stack ?? String(err));
} finally {
  await app.close();
  provider.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
