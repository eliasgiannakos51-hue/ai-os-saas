/*
 * EDITING ON THE SCREEN THE OWNER APPROVED, IN THE BUILT APP
 * (docs/design/approved/17-Editing.png; the switch "edit-stage").
 *
 * Run: node scripts/tests/cut-stage.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/cut-stage.prodtest.mjs
 *
 * The person's files are made here with ffmpeg (it must be installed): a red video that
 * speaks, is quiet and speaks again, a green one, a blue photo and a music file. What is on
 * the screen is read off the canvas; the finished file is read with ffprobe and ffmpeg, its
 * colours, its length and how loud it is when. ElevenLabs is answered on this machine in
 * its own shape, and what it is sent is opened too.
 */
import { execFileSync } from "node:child_process";
import http from "node:http";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { DESKTOP, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const work = mkdtempSync(join(tmpdir(), "cut-"));
const EL = JSON.parse(readFileSync("messages/el.json", "utf8"));
const T = EL.dashboard.cut;
const ff = (...args) => execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args]);

// The red one: two seconds of speech, two of quiet, two of speech.
ff("-f", "lavfi", "-i", "color=red:s=640x360:r=24:d=6", "-f", "lavfi", "-i", "aevalsrc=0.4*sin(2*PI*300*t)*(lt(t\\,2)+gte(t\\,4)):s=48000:d=6", "-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-g", "12", "-c:a", "libopus", join(work, "red.webm"));
// The green one, tall: its left half another green, so that what is seen of it shows.
ff("-f", "lavfi", "-i", "color=lime:s=360x640:r=24:d=5", "-f", "lavfi", "-i", "sine=frequency=500:sample_rate=48000:duration=5", "-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-g", "12", "-c:a", "libopus", join(work, "green.webm"));
await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#0000ff" } }).jpeg().toFile(join(work, "blue.jpg"));
ff("-f", "lavfi", "-i", "sine=frequency=100:sample_rate=44100:duration=20", "-af", "volume=6", "-c:a", "libmp3lame", "-b:a", "128k", join(work, "music.mp3"));
const file = (name, as, type) => ({ name: as, mimeType: type, buffer: readFileSync(join(work, name)) });
const RED = file("red.webm", "φούρνος.webm", "video/webm"), GREEN = file("green.webm", "πάγκος.webm", "video/webm"), BLUE = file("blue.jpg", "παραλία.jpg", "image/jpeg"), SONG = file("music.mp3", "Μουσική.mp3", "audio/mpeg");

const heardBy = [];
let sayNothing = false;
const provider = http.createServer((req, res) => {
  const parts = [];
  req.on("data", (c) => parts.push(c));
  req.on("end", () => {
    const json = (code, data) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(data)); };
    if (req.url.includes("/speech-to-text")) {
      const raw = Buffer.concat(parts);
      const from = raw.indexOf("\r\n\r\n", raw.indexOf('name="file"')) + 4;
      const sent = join(work, `sent-${heardBy.length}.ogg`);
      writeFileSync(sent, raw.subarray(from, raw.lastIndexOf("\r\n--")));
      const info = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,channels", "-show_entries", "format=duration", "-of", "json", sent]).toString());
      heardBy.push({ bytes: raw.length, model: /name="model_id"\r\n\r\n(\w+)/.exec(raw.toString("latin1"))?.[1], ...info.streams[0], seconds: Number(info.format.duration) });
      const red = heardBy.at(-1).seconds > 5.5;
      const words = sayNothing ? [] : red
        ? [["Καλημέρα", 0.1, 0.9], ["από", 1, 1.3], ["τον", 1.3, 1.5], ["φούρνο.", 1.5, 1.95], ["Ανοίγουμε", 4.1, 4.7], ["στις", 4.8, 5.1], ["έξι.", 5.1, 5.8]]
        : [["Ελάτε", 0.5, 1], ["νωρίς.", 1, 1.8]];
      return json(200, { language_code: "ell", text: "", words: words.flatMap(([text, start, end], i) => [...(i ? [{ text: " ", start, end: start, type: "spacing" }] : []), { text, start, end, type: "word" }]) });
    }
    json(200, { voices: [] });
  });
});
await new Promise((r) => provider.listen(0, "127.0.0.1", r));

let writer = null;
const answer = (body) => (body.tool_choice?.name === "edit_video" ? { tool: "edit_video", input: writer(body) } : body.tool_choice?.name === "write_score" ? { tool: "write_score", input: { kind: "music", title: "Ήρεμο", bpm: 90, tracks: [{ instrument: "piano", volume: 0.8, notes: [{ at: 0, len: 4, midi: 60, vel: 0.7 }, { at: 4, len: 4, midi: 64, vel: 0.7 }] }] } } : null);
const store = { footage_projects: [], footage_takes: [] };
const base = `http://127.0.0.1:${provider.address().port}`;
const app = await startStage({ store, answer, env: { GEMINI_API_KEY: "", GOOGLE_API_KEY: "", BFL_API_KEY: "", ELEVENLABS_API_KEY: "", ELEVENLABS_BASE_URL: base, VERCEL: "" } });

const probe = (path) => JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height", "-show_entries", "format=duration,format_name", "-of", "json", path]).toString());
/** The middle of the finished video at a second, as a colour's name. */
const colour = ([r, g, b]) => (r > 150 && g < 110 && b < 110 ? "red" : g > 150 && r < 110 && b < 110 ? "green" : b > 150 && r < 110 && g < 110 ? "blue" : r < 40 && g < 40 && b < 40 ? "black" : `${r},${g},${b}`);
const frameAt = (path, t, where = "iw/2-4:ih*0.4") => { const px = execFileSync("ffmpeg", ["-v", "error", "-ss", String(t), "-i", path, "-frames:v", "1", "-vf", `crop=8:8:${where},scale=1:1`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]); return colour([...px]); };
const loudness = (path, from, to, hz) => Number(/mean_volume: (-?[\d.]+)/.exec(execFileSync("sh", ["-c", `ffmpeg -hide_banner -ss ${from} -t ${to - from} -i "${path}" -af "${hz ? `bandpass=f=${hz}:width_type=h:w=40,` : ""}volumedetect" -f null - 2>&1`]).toString())?.[1]);

try {
  const origin = await app.start("customer", { ELEVENLABS_API_KEY: "placeholder" });
  const flags = (more = {}) => app.setFlags({ "editing-tool": "everyone", "edit-stage": "everyone", "audio-tool": "everyone", "editor-shell": "everyone", ...more });

  for (const device of [DESKTOP, PHONE]) {
    console.log(`\n== ${device.label} ==`);
    flags();
    heardBy.length = 0;
    app.credits[0].credits_remaining = 3000;
    app.ledger.reserved.length = app.ledger.settled.length = app.ledger.released.length = 0;
    const p = await app.open(origin, device);
    const { page, press } = p;
    const sent = [];
    page.on("request", (r) => { if (r.method() === "POST" && r.url().startsWith(origin)) sent.push({ path: new URL(r.url()).pathname, bytes: r.postDataBuffer()?.length ?? 0 }); });
    const primary = () => page.locator(`[data-testid="${device.touch ? "editor-primary-phone" : "editor-primary"}"]:visible`).first();
    const quiet = (ms = 60_000) => until(async () => (await page.getByTestId("cut-working").count()) === 0, ms);
    const show = async () => { if (device.touch) { const b = page.getByTestId("editor-switch-result"); if (await b.isVisible().catch(() => false)) await press(b); } };
    const boxes = (kind) => page.locator(`[data-testid="cut-box"][data-kind="${kind}"]`);
    const seek = (t) => page.getByTestId("cut-seek").evaluate((e, v) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(e, String(v)); e.dispatchEvent(new Event("input", { bubbles: true })); }, t);
    const seen = async () => colour(await page.getByTestId("cut-canvas").evaluate((c) => [...c.getContext("2d").getImageData(c.width / 2, c.height * 0.4, 1, 1).data].slice(0, 3)));
    const shows = (want, t) => until(async () => { if (t !== undefined && Math.abs(Number(await page.getByTestId("cut-seek").inputValue()) - t) > 0.1) await seek(t); return (await seen()) === want; }, 15_000);
    const total = async () => (await page.getByTestId("cut-play").innerText()).split("/")[1].trim();
    const tool = async (name) => { await show(); await press(page.locator(`[data-testid="cut-tool"][data-value="${name}"]`)); };
    const say = async (text) => { await p.say(text); };

    await page.goto(`${origin}/dashboard/editing`, { waitUntil: "networkidle" });
    check("the start: what it is for, and the way to begin", (await page.locator("body").innerText()).includes(T.heading) && (await page.getByTestId("cut-add").count()) === 1);
    await p.shot(`cut-start-${device.label}`);
    await page.getByTestId("cut-files").setInputFiles([RED, GREEN, BLUE, SONG]);
    await until(async () => (await boxes("video").count()) === 2 && (await boxes("photo").count()) === 1 && (await boxes("music").count()) === 1, 40_000);
    await quiet();
    check("the files are on the timeline, a row for each kind, and nothing was uploaded", (await boxes("video").count()) === 2 && (await boxes("photo").count()) === 1 && (await boxes("music").innerText()).includes("Μουσική") && sent.every((s) => s.bytes < 20_000), sent);
    check("as long as all of them", (await total()) === "0:15", await total());
    await show();
    check("what is seen is what is there: red, green, then the blue photo", Boolean(await shows("red", 1)) && Boolean(await shows("green", 8)) && Boolean(await shows("blue", 13)), await seen());
    await p.shot(`cut-added-${device.label}`);
    await seek(5.5);
    await shows("red");
    await press("cut-play");
    check("it plays, and goes from one file into the next", Boolean(await until(async () => Number(await page.getByTestId("cut-seek").inputValue()) > 6.3 && (await seen()) === "green", 15_000)), [await page.getByTestId("cut-seek").inputValue(), await seen()]);
    if (await page.getByTestId("cut-play").getAttribute("data-playing") === "true") await press("cut-play");

    console.log("-- by hand --");
    await seek(2);
    await tool("cut");
    await press("cut-split");
    await until(async () => (await boxes("video").count()) === 3);
    check("cut where the line is", (await boxes("video").count()) === 3 && (await total()) === "0:15");
    await press(boxes("video").nth(1));
    await until(async () => (await page.getByTestId("cut-grip-to").count()) === 1);
    if (!device.touch) {
      const grip = await page.getByTestId("cut-grip-from").boundingBox(), row = await page.locator('[data-testid="cut-row"][data-value="video"] .cut-track').boundingBox();
      const second = row.width / 15;
      await page.mouse.move(grip.x + 4, grip.y + 10);
      await page.mouse.down();
      await page.mouse.move(grip.x + 4 + second, grip.y + 10, { steps: 6 });
      await page.mouse.move(grip.x + 4 + second * 2, grip.y + 10, { steps: 6 });
      await page.mouse.up();
      await until(async () => (await total()) === "0:13");
      check("an end is drawn in by two seconds, and what follows comes nearer", (await total()) === "0:13", await total());
      await press("cut-undo");
      await until(async () => (await total()) === "0:15");
      check("undone", (await total()) === "0:15");
      const blue = await boxes("photo").first().boundingBox();
      await press(boxes("photo").first());
      await page.mouse.move(blue.x + blue.width / 2, blue.y + 10);
      await page.mouse.down();
      await page.mouse.move(row.x + 30, blue.y + 10, { steps: 12 });
      await page.mouse.up();
      check("dragged to the beginning", Boolean(await shows("blue", 1)), await seen());
      await press("cut-undo");
      await page.waitForTimeout(300);
    }
    await press(page.locator('[data-testid="cut-box"][data-kind="video"]').nth(1));
    if ((await page.getByTestId("cut-grip-to").count()) === 0) await press(page.locator('[data-testid="cut-box"][data-kind="video"]').nth(1));
    await press("cut-remove");
    await until(async () => (await boxes("video").count()) === 2);
    check("taken out", (await total()) === "0:11", await total());
    await press("cut-undo");
    await until(async () => (await boxes("video").count()) === 3);
    await tool("cut");
    await press("cut-tighten");
    await quiet();
    await until(async () => (await total()) === "0:13", 20_000);
    check("the quiet two seconds are out, and the breath at each side stays", (await total()) === "0:13" && (await page.locator("body").innerText()).includes("δευτερόλεπτα σιωπής"), await total());
    await seek(0.5);
    await tool("text");
    await press("cut-add-title");
    await say("ΑΝΟΙΞΑΜΕ");
    await until(async () => (await boxes("title").count()) === 1);
    check("words on the picture, free", (await boxes("title").innerText()) === "ΑΝΟΙΞΑΜΕ" && app.ledger.settled.length === 0);
    await p.shot(`cut-title-${device.label}`);

    console.log("-- subtitles --");
    await tool("subtitles");
    const label = await page.getByTestId("cut-listen").innerText(), asked = Number(label.match(/(\d+) credits?/)?.[1]);
    const had = app.credits[0].credits_remaining;
    await press("cut-listen");
    await quiet();
    await until(async () => (await boxes("sub").count()) >= 3, 20_000);
    check("only the sound was sent: one channel of Opus, as long as the file", heardBy.length === 2 && heardBy.every((h) => h.codec_name === "opus" && h.channels === 1 && h.model === "scribe_v2") && Math.abs(heardBy[0].seconds - 6) < 0.3 && heardBy[0].bytes < 60_000, heardBy);
    check("what was charged is what the button said", had - app.credits[0].credits_remaining === asked && asked > 0, [had - app.credits[0].credits_remaining, asked]);
    const texts = await boxes("sub").allInnerTexts();
    check("the words are where they are said, the quiet part gone", texts.join("|").includes("Καλημέρα από τον") && texts.join("|").includes("Ανοίγουμε στις έξι.") && texts.join("|").includes("Ελάτε νωρίς."), texts);
    await seek(0.6);
    await page.waitForTimeout(400);
    await p.shot(`cut-subtitles-${device.label}`);
    await press(boxes("sub").first());
    await press("cut-retype");
    await say("Καλημέρα σας!");
    await until(async () => (await boxes("sub").first().innerText()).includes("Καλημέρα σας"));
    check("one is typed over, free", (await boxes("sub").first().innerText()) === "Καλημέρα σας!" && app.ledger.settled.length === 2, app.ledger.settled.length);

    console.log("-- in words --");
    let told = null;
    writer = (body) => { told = body; const text = JSON.stringify(body.messages); const shots = [...text.matchAll(/\{\\\\?"id\\\\?":\\\\?"(s\d+)\\\\?",\\\\?"media\\\\?":\\\\?"(f\d)\\\\?"/g)].map((m) => [m[1], m[2]]); return { reply: "Πρώτα η παραλία, μετά ο φούρνος.", title: "Καλοκαίρι", shots: [{ id: shots.find((s) => s[1] === "f3")[0], media: "f3", from: 0, to: 3, zoom: "in" }, { id: shots.find((s) => s[1] === "f1")[0], media: "f1", from: 0, to: 2 }, { media: "f2", from: 0, to: 3, speed: 1.5 }, { media: "f99", from: 0, to: 3 }] }; };
    const before = app.credits[0].credits_remaining;
    await press(page.locator('[data-testid="cut-box"][data-kind="sub"][aria-pressed="true"]').first());
    await say("Βάλε πρώτα την παραλία, 7 δευτερόλεπτα όλο");
    await until(async () => (await total()) === "0:07", 30_000);
    await quiet();
    check("said, and done: the order that was asked, and no file that is not there", (await total()) === "0:07" && (await boxes("video").count()) === 2, await total());
    const pictures = told.messages[0].content.filter((c) => c.type === "image").length;
    check("it saw small pictures of every file, and read what is said in them", pictures >= 3 && pictures <= 12 && JSON.stringify(told.messages).includes("Ανοίγουμε στις έξι") && /take a watermark out/.test(JSON.stringify(told.system)), pictures);
    check("it was paid", before - app.credits[0].credits_remaining > 0);
    await show();
    check("…and is seen: blue, red, green", Boolean(await shows("blue", 1)) && Boolean(await shows("red", 4)) && Boolean(await shows("green", 6)), await seen());
    await press(boxes("photo").first());
    writer = () => ({ reply: "Πιο σύντομη.", shots: [{ id: "s1", media: "f1", from: 0, to: 1 }, ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => ({ id: `s${i}`, media: "f3", from: 0, to: 2 }))] });
    await say("Πιο σύντομη");
    await until(async () => (await total()) === "0:06", 20_000);
    await quiet();
    check("one thing chosen: only it changed", (await total()) === "0:06" && (await boxes("video").count()) === 2, await total());

    console.log("-- the file --");
    await show();
    await tool("color");
    await p.shot(`cut-words-${device.label}`);
    const out = await p.download(primary(), 300_000);
    const info = probe(out.path), v = info.streams.find((s) => s.codec_type === "video");
    check("one video, its size, with sound, as long as the timeline", v.width === 1080 && v.height === 1920 && info.streams.length === 2 && Math.abs(Number(info.format.duration) - 6) < 0.15 && out.name.startsWith("φούρνος.") || out.name.startsWith("Καλοκαίρι."), [info, out.name]);
    check("its pictures are the ones of the preview", frameAt(out.path, 1) === "blue" && frameAt(out.path, 3) === "red" && frameAt(out.path, 5) === "green", [1, 3, 5].map((t) => frameAt(out.path, t)));
    const alone = loudness(out.path, 0.6, 1.8, 100), under = loudness(out.path, 2.4, 3.6, 100);
    check("the music is lower where somebody speaks", alone - under > 6, [alone, under]);
    check("and who speaks is heard", loudness(out.path, 2.4, 3.6, 300) > -25, loudness(out.path, 2.4, 3.6, 300));
    ff("-ss", "0.6", "-i", out.path, "-frames:v", "1", join(process.env.SHOT_DIR ?? work, `cut-file-title-${device.label}.png`));
    ff("-ss", "2.6", "-i", out.path, "-frames:v", "1", join(process.env.SHOT_DIR ?? work, `cut-file-sub-${device.label}.png`));
    check("the person's videos never left the device", sent.filter((s) => s.path === "/api/editing/subtitles").every((s) => s.bytes < 60_000) && sent.reduce((n, s) => n + s.bytes, 0) < 900_000, sent);

    console.log("-- kept, and as it was --");
    await page.reload({ waitUntil: "networkidle" });
    await press(page.getByTestId("tool-shell-history-toggle").first());
    await until(async () => (await page.getByText("φούρνος").or(page.getByText("Καλοκαίρι")).count()) > 0, 10_000);
    await press(page.locator('[data-testid="tool-shell-history"] button').filter({ hasText: /φούρνος|Καλοκαίρι/ }).first());
    await until(async () => (await page.getByTestId("cut-stage").count()) === 1, 15_000);
    check("after a reload it is there, with its files", (await total()) === "0:06" && Boolean(await shows("red", 3)), await seen());
    if (!device.touch) {
      await press("cut-versions");
      check("the versions before each thing that was said", (await page.getByTestId("cut-version").count()) >= 2, await page.getByTestId("cut-version").count());
      await press(page.getByTestId("cut-version").first());
      await until(async () => (await total()) !== "0:06");
      check("gone back to one", (await total()) !== "0:06", await total());
      await p.shot("cut-restored");
      await press("cut-more");
      const srt = await p.download("cut-srt", 20_000);
      check("the subtitles as a file", /00:00:0\d,\d{3} --> /.test(readFileSync(srt.path, "utf8")) && srt.name.endsWith(".srt"), srt.name);
      console.log("-- several out of one --");
      writer = () => ({ reply: "Δύο σύντομα.", shorts: [{ title: "Το ψωμί", shots: [{ media: "f1", from: 0, to: 2 }] }, { title: "Η ώρα", shots: [{ media: "f1", from: 4, to: 6 }] }] });
      await say("Βγάλε δύο σύντομα");
      await until(async () => (await page.locator("body").innerText()).includes("και τα 2 στη λίστα"), 20_000);
      await quiet();
      if ((await page.getByTestId("tool-shell-history").getAttribute("data-open")) !== "true") await press(page.getByTestId("tool-shell-history-toggle").first());
      const rows = await page.getByTestId("tool-shell-history").innerText();
      check("each is a montage of its own, in the list", rows.includes("Το ψωμί") && rows.includes("Η ώρα"), rows);
      await press(page.locator('[data-testid="tool-shell-history"] button').filter({ hasText: "Η ώρα" }).first());
      await until(async () => (await total()) === "0:02");
      check("…that opens with its files and its words", Boolean(await shows("red", 1)) && (await boxes("sub").allInnerTexts()).join().includes("Ανοίγουμε"), await boxes("sub").allInnerTexts());
      console.log("-- what goes wrong --");
      writer = () => ({ reply: "", refused: "Δεν αφαιρώ υδατογραφήματα." });
      await say("Βγάλε το υδατογράφημα");
      await until(async () => (await page.locator("body").innerText()).includes("υδατογραφήματα"), 15_000);
      check("what may not be done is said, and nothing changes", (await total()) === "0:02");
      await page.getByTestId("cut-files").setInputFiles([{ name: "κάτι.mkv", mimeType: "video/x-matroska", buffer: Buffer.from("this is no video at all") }]);
      await until(async () => (await page.locator("body").innerText()).includes("δεν μπορεί να ανοίξει"), 15_000);
      check("a file that cannot be opened is named", (await page.locator("body").innerText()).includes("κάτι.mkv"));
      await tool("music");
      await press("cut-music-make");
      await say("ήρεμο πιάνο");
      await until(async () => (await boxes("music").count()) === 1, 30_000);
      check("music made for it goes under it", (await boxes("music").innerText()).includes("Ήρεμο"), await boxes("music").innerText());
      page.on("dialog", (d) => void d.accept());
      await press("cut-more");
      await press(page.locator('[data-testid="cut-delete"]:visible').first());
      await until(async () => (await page.getByTestId("cut-stage").count()) === 0, 10_000);
      const left = await page.evaluate(() => new Promise((resolve) => { const ask = indexedDB.open("ionexa-editing", 1); ask.onsuccess = () => { const tx = ask.result.transaction(["projects", "files"]); const a = tx.objectStore("projects").getAllKeys(), b = tx.objectStore("files").getAllKeys(); tx.oncomplete = () => resolve([a.result, b.result]); }; }));
      check("deleted with its files, and no other's", left[0].length === 2 && left[1].every((k) => left[0].some((id) => k.startsWith(`${id}/`))), left);
    }
    check("nothing past the edge", (await p.sideways()) <= 0, await p.sideways());
    check("no errors on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }

  console.log("\n== other languages, and the switch off ==");
  for (const locale of ["ar", "ja"]) {
    flags();
    const p = await app.open(origin, PHONE, locale);
    await p.page.goto(`${origin}/dashboard/editing`, { waitUntil: "networkidle" });
    await p.page.getByTestId("cut-files").setInputFiles([RED, BLUE]);
    await until(async () => (await p.page.getByTestId("cut-box").count()) === 2, 40_000);
    await p.page.waitForTimeout(800);
    const text = await p.page.locator("body").innerText();
    check(`${locale}: in its own words, inside the screen`, !/dashboard\.cut|MISSING_MESSAGE/.test(text) && (await p.sideways()) <= 0, await p.sideways());
    await p.shot(`cut-${locale}`);
    await p.context.close();
  }
  {
    flags();
    const p = await app.open(origin, DESKTOP);
    await p.page.goto(`${origin}/dashboard/editing`, { waitUntil: "networkidle" });
    await p.page.getByTestId("cut-pick-kind").selectOption("clips");
    check("the cutting of before is the other kind, with the way back", (await p.page.getByTestId("editing-tools-rail").count()) === 1 && (await p.page.getByTestId("editing-montage").count()) > 0);
    await p.press(p.page.getByTestId("editing-montage").first());
    check("…and back", (await p.page.getByTestId("cut-pick-kind").count()) === 1);
    flags({ "edit-stage": "off" });
    await p.page.goto(`${origin}/dashboard/editing`, { waitUntil: "networkidle" });
    check("off: Editing as it was", (await p.page.getByTestId("cut-pick-kind").count()) === 0 && (await p.page.getByTestId("editing-tools-rail").count()) === 1);
    const closed = await p.page.evaluate(async () => Promise.all(["/api/editing/cut", "/api/editing/subtitles"].map((u) => fetch(u, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).then((r) => r.status))));
    check("…and nothing behind it answers", closed.every((s) => s === 404), closed);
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
