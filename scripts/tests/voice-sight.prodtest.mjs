/*
 * «SHOW IT» IN A VOICE CONVERSATION, IN THE BUILT APP (docs/QUEUE.md PAR-29; the switch "voice-sight").
 *
 * Run: node scripts/tests/voice-sight.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/voice-sight.prodtest.mjs
 *
 * The camera and the microphone are Chromium's own fake ones: a moving picture, and a tone that stops. On a computer and on a
 * phone: a question with nothing shown; the camera opened, and one picture that reaches the model with the question, and is
 * the one that was in front of it; nothing that leaves between questions; the camera let go when the conversation ends; a
 * picture that cannot go up, and a question that goes without it; a camera that is refused; and the switch closed.
 */
import http from "node:http";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const V = JSON.parse(readFileSync("messages/el.json", "utf8")).voice, T = V.sight;

// A second and a half of tone and then silence: somebody who says something and stops.
const WAV = path.join(mkdtempSync(path.join(tmpdir(), "sight-")), "voice.wav");
{
  const rate = 48000, samples = rate * 5.5, data = Buffer.alloc(samples * 2), head = Buffer.alloc(44);
  for (let i = 0; i < rate * 1.5; i++) data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 220 * i) / rate) * 0.4 * 32767), i * 2);
  head.write("RIFF", 0); head.writeUInt32LE(36 + data.length, 4); head.write("WAVE", 8); head.write("fmt ", 12); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write("data", 36); head.writeUInt32LE(data.length, 40);
  writeFileSync(WAV, Buffer.concat([head, data]));
}
// Forty silent MPEG frames: about a second that the browser really plays.
const MP3 = Buffer.concat(Array.from({ length: 40 }, () => Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0xc0]), Buffer.alloc(413)])));
let heard = 0, silent = false;
const speech = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    if (req.url.startsWith("/openai/audio/transcriptions")) { heard++; res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ text: silent ? "" : "τι είναι αυτό που βλέπεις;", language: "greek", duration: 1.6 })); }
    if (req.url.startsWith("/eleven/text-to-speech/")) { res.writeHead(200, { "Content-Type": "audio/mpeg" }); return res.end(MP3); }
    res.writeHead(404); res.end();
  });
});
await new Promise((r) => speech.listen(0, "127.0.0.1", r));
const S = `http://127.0.0.1:${speech.address().port}`;

const fresh = () => ({ chat_conversations: [], chat_messages: [], chat_memory: [] }), store = fresh(), pictures = new Map(), asked = [];
let full = false;
const app = await startStage({
  store, metadata: { subscription_tier: "ultimate" },
  rpc: { voice_usage_this_month: () => [{ transcribe_seconds: 0, speak_seconds: 0 }], consume_voice_seconds: () => [{ allowed: true, used_seconds: 2, remaining_seconds: 9_000 }] },
  defaults: { chat_conversations: { title: null, pinned_at: null, project_id: null }, chat_messages: { attachments: null, provenance: null, rating: null } },
  env: { OPENAI_API_KEY: "placeholder-answered-locally", OPENAI_BASE_URL: `${S}/openai`, ELEVENLABS_API_KEY: "placeholder-answered-locally", ELEVENLABS_BASE_URL: `${S}/eleven` },
  browserArgs: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${WAV}%noloop`, "--autoplay-policy=no-user-gesture-required"],
  answer: (b) => { if (b.stream) asked.push(b); return b.stream ? { text: "Βλέπω μια πράσινη οθόνη." } : { text: "NONE" }; },
  handle: ({ req, res, url, raw, json }) => {
    const at = url.pathname.match(/^\/storage\/v1\/object\/(?:authenticated\/|sign\/)?create-attachments\/(.+)$/);
    if (!at) return false;
    const key = decodeURIComponent(at[1]);
    if (req.method === "POST" && !url.pathname.includes("/sign/")) {
      if (full) return json(500, { message: "the bucket is down" }), true;
      const mark = raw.subarray(0, raw.indexOf("\r\n")), form = mark.toString().startsWith("--"), from = form ? raw.indexOf("\r\n\r\n", raw.lastIndexOf("Content-Type:")) + 4 : 0;
      pictures.set(key, Buffer.from(form ? raw.subarray(from, raw.indexOf(Buffer.concat([Buffer.from("\r\n"), mark]), from)) : raw));
      return json(200, { Key: key, Id: key }), true;
    }
    if (url.pathname.includes("/sign/") && req.method === "POST") return json(200, { signedURL: `/object/sign/create-attachments/${key}?token=t` }), true;
    if (!pictures.has(key)) return json(404, { message: "not found" }), true;
    res.writeHead(200, { "Content-Type": "image/jpeg" }); res.end(pictures.get(key)); return true;
  },
});
const imagesIn = (b) => (Array.isArray(b?.messages?.at(-1)?.content) ? b.messages.at(-1).content.filter((c) => c.type === "image") : []);

try {
  const on = { "voice-sight": "staff", "chat-stage": "staff", "chat-attachments": "staff" };
  app.setFlags({ ...on, "voice-live": "off" });
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p, talk = page.getByTestId("voice-conversation"), state = () => talk.getAttribute("data-state");
    Object.assign(store, fresh()); pictures.clear(); asked.length = 0; heard = 0; full = false; app.setFlags({ ...on, "voice-live": "off" });
    // Every camera that was opened, so that it can be asked afterwards whether it was let go.
    await page.addInitScript(() => { const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); window.__cameras = []; navigator.mediaDevices.getUserMedia = async (c) => { if (c.video && window.__refuse) throw new DOMException("no", "NotAllowedError"); const s = await real(c); if (c.video) window.__cameras.push(...s.getVideoTracks()); return s; }; });
    const start = async () => { await page.goto(`${origin}/dashboard/chat`, { waitUntil: "networkidle" }); await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined); await p.press(page.getByTestId("voice-conversation-start").first()); await talk.waitFor({ timeout: 20_000 }); };
    const turn = async (n) => { await until(() => asked.length >= n, 60_000); await until(async () => ["speaking", "listening"].includes(await state()), 30_000); };

    console.log(`\n== ${tag}: nothing shown ==`);
    await start();
    await turn(1);
    check("a question with nothing shown goes as it always did", imagesIn(asked[0]).length === 0 && pictures.size === 0 && (await page.getByTestId("voice-sight-what").count()) === 0);
    await p.shot(`voice-sight-closed-${tag}`);

    console.log(`\n== ${tag}: the camera ==`);
    await p.press("voice-sight-camera");
    await until(async () => page.getByTestId("voice-sight-video").evaluate((v) => v.videoWidth > 0 && !v.paused).catch(() => false), 20_000);
    check("it is drawn on the page, and it says what goes and when", (await page.getByTestId("voice-sight-what").innerText()) === T.what);
    await p.shot(`voice-sight-${tag}`);
    check("as wide as the screen, and as big as a finger", (await p.sideways()) <= 0 && (await page.getByTestId("voice-sight-close").boundingBox()).height >= 44);
    const before = asked.length, sent = pictures.size;
    await turn(before + 1);
    const [image] = imagesIn(asked.at(-1)), seen = image ? await sharp(Buffer.from(image.source.data, "base64")).stats() : null;
    check("one picture reaches the model with the question, and it is what the camera had", imagesIn(asked.at(-1)).length === 1 && JSON.stringify(asked.at(-1).messages.at(-1)).includes("τι είναι αυτό που βλέπεις;") && seen.channels[1].mean > seen.channels[0].mean + 20, seen?.channels.map((c) => Math.round(c.mean)));
    check("one for each question and nothing between them", pictures.size - sent === asked.length - before, [pictures.size - sent, asked.length - before]);
    const row = store.chat_messages.filter((m) => m.role === "user").at(-1);
    check("it is kept with its question, in the person's own folder", row?.attachments?.[0]?.kind === "image" && row.attachments[0].path.startsWith(`${MOCK_USER.id}/`), row?.attachments);
    await until(async () => (await page.getByTestId("voice-sight-seen").count()) > 0, 20_000);
    const last = await page.getByTestId("voice-sight-seen").last().boundingBox(), bar = device.touch ? await page.getByRole("navigation").last().boundingBox() : null;
    check("the page shows which one went with which question, and nothing stands over what was said", last !== null && (await page.locator('[data-testid="voice-conversation"] ul').boundingBox()) !== null && (!bar || (await talk.evaluate((e) => parseFloat(getComputedStyle(e).paddingBottom))) >= 56), [last, bar]);
    await p.shot(`voice-sight-said-${tag}`);

    console.log(`\n== ${tag}: what goes wrong ==`);
    full = true;
    const was = asked.length, [alone, said] = await Promise.all([until(() => asked.slice(was).some((b) => imagesIn(b).length === 0), 60_000), until(async () => (await page.locator("body").innerText()).includes(T.notSent), 60_000)]);
    check("a picture that cannot go up: the question goes without it, and it is said", Boolean(alone) && Boolean(said), [asked.slice(was).map((b) => imagesIn(b).length), said]);
    full = false;
    await p.press(page.getByRole("button", { name: V.conversation.close }));
    await until(async () => (await talk.count()) === 0);
    check("the camera is let go when the conversation ends", await page.evaluate(() => window.__cameras.length > 0 && window.__cameras.every((c) => c.readyState === "ended")));
    await start();
    await page.evaluate(() => { window.__refuse = true; });
    await p.press("voice-sight-camera");
    await page.getByTestId("voice-sight-refused").waitFor({ timeout: 10_000 });
    check("refused: it says what can be done, and the conversation goes on", (await page.getByTestId("voice-sight-refused").innerText()) === T.denied && (await state()) !== "idle", await state());
    await p.press(page.getByRole("button", { name: V.conversation.close }));
    app.setFlags({ ...on, "voice-live": "off", "voice-sight": "off" });
    await until(async () => { await start(); const none = (await page.getByTestId("voice-sight").count()) === 0; if (!none) await p.press(page.getByRole("button", { name: V.conversation.close })); return none; }, 90_000);
    check("with the switch closed there is nothing to show with", (await page.getByTestId("voice-sight").count()) === 0);
    check("no error on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }
} catch (err) {
  check("the walk reached its end", false, String(err?.stack ?? err).slice(0, 1200));
} finally {
  await app.close();
  speech.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
