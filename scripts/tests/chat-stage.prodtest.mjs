/*
 * THE CHAT AS IT WAS ASKED FOR, IN THE BUILT APP
 * (docs/QUEUE.md CD1 and CG1; docs/MASTER.md 3.6, 13.1, 13.3; the switch "chat-stage").
 *
 * Run: node scripts/tests/chat-stage.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/chat-stage.prodtest.mjs
 *
 * The microphone hears a real sound file (ffmpeg must be installed): three phrases with a breath
 * between them. OpenAI, ElevenLabs and the model are answered on this machine in their own
 * shapes. The recordings, the picture that leaves, the rows, the credits and the minutes are the
 * real ones.
 */
import { execFileSync } from "node:child_process";
import http from "node:http";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const work = mkdtempSync(join(tmpdir(), "chat-")), el = JSON.parse(readFileSync("messages/el.json", "utf8"));
const T = el.dashboard.chat, V = el.voice;
// Three phrases, 1.6, 1.4 and 1.0 seconds long, after a breath of 1.3; then a quiet room.
const WAV = join(work, "said.wav");
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "aevalsrc='0.35*sin(2*PI*190*t)*(between(t,1,2.6)+between(t,3.9,5.3)+between(t,6.6,7.6))+0.002*random(0)':s=48000:d=60", "-c:a", "pcm_s16le", WAV]);

/* ------------------------------------------------ the two providers of voice */
const PHRASES = ["Θέλω μια προσφορά για τον Νίκο.", "με καφέ και ψωμί.", "Ευχαριστώ."];
const heard = [], spoken = [];
let refuseNew = false;
const wave = execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=300:duration=2.5", "-f", "wav", "-ac", "1", "-ar", "16000", "pipe:1"]);
const provider = http.createServer((req, res) => {
  const parts = [];
  req.on("data", (c) => parts.push(c));
  req.on("end", () => {
    const raw = Buffer.concat(parts);
    if (req.url.includes("/text-to-speech/")) {
      spoken.push({ voice: req.url.split("/").pop(), ...JSON.parse(raw.toString("utf8")) });
      res.writeHead(200, { "Content-Type": "audio/wav" });
      return res.end(wave);
    }
    const field = (name) => new RegExp(`name="${name.replace(/[[\]]/g, "\\$&")}"\\r\\n\\r\\n([^\\r]*)`).exec(raw.toString("utf8"))?.[1] ?? null, model = field("model");
    const from = raw.indexOf("\r\n\r\n", raw.indexOf('name="file"')) + 4, file = join(work, `piece-${heard.length}.webm`);
    writeFileSync(file, raw.subarray(from, raw.indexOf("\r\n--", from)));
    const loud = execFileSync("sh", ["-c", `ffmpeg -i ${file} -af volumedetect -f null - 2>&1 | grep max_volume | sed 's/.*: //;s/ dB//'`]).toString().trim();
    const refused = refuseNew && model === "gpt-transcribe", said = heard.filter((h) => !h.refused).length;
    heard.push({ model, format: field("response_format"), languages: field("languages[]"), language: field("language"), prompt: field("prompt"), loud: Number(loud), refused });
    res.writeHead(refused ? 404 : 200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(refused ? { error: { message: "model not found" } } : { text: PHRASES[said % 3], ...(model === "whisper-1" ? { language: "greek", duration: 2 } : { languages: [{ code: "el" }], usage: { type: "tokens", total_tokens: 30 } }) }));
  });
});
await new Promise((r) => provider.listen(0, "127.0.0.1", r));

/* ------------------------------------------------ what the model writes */
const RECIPE = { kind: "recipe", title: "Τηγανίτες", servings: 4, minutes: 20, ingredients: [{ amount: 200, unit: "γρ.", name: "αλεύρι" }, { amount: 1.5, unit: "φλ.", name: "γάλα" }, { amount: 2, unit: "", name: "αυγά" }, { name: "μια πρέζα αλάτι" }], steps: ["Χτύπησε τα αυγά με το γάλα.", "Ρίξε λίγο λίγο το αλεύρι.", "Ψήσε δύο λεπτά από κάθε πλευρά."] };
const FLOW = { kind: "flow", title: "Από την παραγγελία στην παράδοση", nodes: [{ id: "1", text: "Έρχεται παραγγελία" }, { id: "2", text: "Έχει απόθεμα;" }, { id: "3", text: "Συσκευασία" }, { id: "4", text: "Παραγγελία στον προμηθευτή" }, { id: "5", text: "Παράδοση στον πελάτη" }], edges: [{ from: "1", to: "2" }, { from: "2", to: "3", label: "ναι" }, { from: "2", to: "4", label: "όχι" }, { from: "4", to: "2", label: "ήρθε" }, { from: "3", to: "5" }] };
const TREE = { kind: "tree", title: "Η ομάδα του φούρνου", root: { text: "Μαρία", note: "ιδιοκτήτρια", children: [{ text: "Νίκος", note: "παραγωγή", children: [{ text: "Βοηθός" }, { text: "Βραδινή βάρδια" }] }, { text: "Ελένη", note: "κατάστημα", children: [{ text: "Ταμείο" }, { text: "Διανομή" }] }] } };
const TIME = { kind: "timeline", title: "Το πλάνο της χρονιάς", events: [{ when: "Ιανουάριος", what: "Νέος φούρνος", note: "Παραλαβή στις 15" }, { when: "Μάρτιος", what: "Σαρακοστιανά" }, { when: "Ιούνιος", what: "Κλείνει για ανακαίνιση" }] };
const COMPARE = { kind: "compare", title: "Τρία βαν", columns: ["Ford Transit", "Fiat Ducato", "VW Crafter"], rows: [{ label: "Χώρος", values: ["10 m³", "11,5 m³", "11 m³"] }, { label: "Κατανάλωση", values: ["8,1", "8,4", "8,9"] }, { label: "Καλό για", values: ["Πόλη", "Μεγάλα φορτία", "Ταξίδι"] }] };
const STEPS = { kind: "steps", title: "Πρώτη μέρα στο ταμείο", steps: [{ title: "Άνοιξε το ταμείο", text: "Μέτρα τα ψιλά." }, { title: "Έλεγξε το POS" }, { title: "Γράψε τις παραγγελίες", text: "Όσες ήρθαν το βράδυ." }] };
const QUIZ = { kind: "quiz", title: "Ψωμί", questions: [{ q: "Τι φουσκώνει το ψωμί;", options: ["Το αλάτι", "Η μαγιά", "Το νερό"], answer: 1, why: "Η μαγιά βγάζει διοξείδιο." }, { q: "Σε τι θερμοκρασία ψήνεται το χωριάτικο;", options: ["120", "230"], answer: 1 }] };
const fence = (o) => `\`\`\`ionexa\n${JSON.stringify(o)}\n\`\`\``;
const asked = [];
const answer = (body) => {
  const last = JSON.stringify(body.messages?.at(-1) ?? "");
  if (!body.stream) return { text: "[]" };
  asked.push({ system: JSON.stringify(body.system ?? ""), last, images: (last.match(/"type":"image"/g) ?? []).length });
  if (/τηγανίτες/i.test(last)) { const all = `Ορίστε μια συνταγή για τέσσερις.\n\n${fence(RECIPE)}\n\nΑν έχεις ξινόγαλο, βάλ' το στη θέση του γάλακτος.`; return { text: all.match(/[\s\S]{1,70}/g), pause: 300 }; }
  return { text: "Μια **απλή** απάντηση. Δες και [εδώ](https://example.com/a).\n\n- Ένα\n- Δύο" };
};

/* ------------------------------------------------ what was said before */
const C = "88888888-8888-4888-8888-888888888888", at = (m) => `2026-12-31T10:${String(m).padStart(2, "0")}:00Z`;
const message = (n, role, content) => ({ id: `99999999-9999-4999-8999-9999999999${String(n).padStart(2, "0")}`, conversation_id: C, user_id: MOCK_USER.id, role, content, created_at: at(n), attachments: null, provenance: null, rating: null });
const CHART = { kind: "bar", title: "Πωλήσεις ανά πόλη", points: [{ label: "Αθήνα", value: 16 }, { label: "Πάτρα", value: 4 }], gathered: false, source: { dataId: "66666666-6666-4666-8666-666666666666", file: "πωλήσεις.csv", x: "Πόλη", y: "Ποσό", aggregation: "sum", rows: 20 } };
const store = {
  chat_conversations: [{ id: C, user_id: MOCK_USER.id, title: "Ο φούρνος", created_at: at(0), updated_at: at(20), pinned_at: null, project_id: null }],
  chat_messages: [[FLOW, "Πώς πάει μια παραγγελία;"], [TREE, "Ποιος κάνει τι;"], [TIME, "Το πλάνο;"], [COMPARE, "Ποιο βαν;"], [STEPS, "Τι κάνει στο ταμείο;"], [QUIZ, "Κάνε μου ένα κουίζ"]].flatMap(([o, q], i) => [message(i * 2, "user", q), message(i * 2 + 1, "assistant", `Έτσι:\n\n${fence(o)}`)]).concat([message(13, "assistant", `Από το αρχείο σου.\n\n[ionexa-chart]: <> "${Buffer.from(JSON.stringify(CHART)).toString("base64")}"\n`), message(15, "assistant", "Χάλασε:\n\n```ionexa\n{\"kind\":\"flow\"\n```\n\nκαι συνεχίζει.")]),
  user_documents: [], user_sheets: [], ai_presentations: [], user_files: [],
};
const pictures = new Map();
let used = 0;
const app = await startStage({
  store, answer,
  handle: ({ req, res, url }) => {
    const path = decodeURIComponent(url.pathname.split("/create-attachments/")[1] ?? "");
    if (!path || !pictures.has(path)) return false;
    res.writeHead(200, { "Content-Type": "image/jpeg" }); res.end(req.method === "HEAD" ? "" : pictures.get(path));
    return true;
  },
  env: { OPENAI_API_KEY: "", ELEVENLABS_API_KEY: "", OPENAI_BASE_URL: `http://127.0.0.1:${provider.address().port}`, ELEVENLABS_BASE_URL: `http://127.0.0.1:${provider.address().port}` },
  defaults: { chat_conversations: { title: null, pinned_at: null, project_id: null }, chat_messages: { attachments: null, provenance: null, rating: null }, user_documents: {}, user_sheets: {}, ai_presentations: {}, user_files: {} },
  rpc: {
    consume_voice_seconds: (a) => { used += a.p_seconds ?? 0; return [{ allowed: true, used_seconds: used, remaining_seconds: 7200 - used }]; },
    voice_usage_this_month: () => [{ transcribe_seconds: used, speak_seconds: 0 }],
  },
  browserArgs: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${WAV}%noloop`],
});

// A photo as a phone takes it: larger than a message carries, on its side, with the place and the hour inside.
const PHOTO = join(work, "IMG_0042.jpg"), HEIC = join(work, "IMG_0043.HEIC"), NOTE = join(work, "σημείωμα.exe");
{
  const grain = Buffer.alloc(4032 * 3024 * 3);
  for (let i = 0; i < grain.length; i++) grain[i] = (i * 7919 + ((i * i) >> 7)) & 255;
  await sharp(grain, { raw: { width: 4032, height: 3024, channels: 3 } }).withExif({ IFD0: { Make: "Apple", Model: "iPhone" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "37/1 58/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "23/1 43/1 0/1" } }).withMetadata({ orientation: 6 }).jpeg({ quality: 92 }).toFile(PHOTO);
  writeFileSync(HEIC, Buffer.from("00000018667479706865696300000000", "hex")); writeFileSync(NOTE, "MZ");
}

try {
  const keys = { OPENAI_API_KEY: "placeholder", ELEVENLABS_API_KEY: "placeholder" };
  const origin = await app.start("staff", keys);
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p, field = page.locator("form textarea").last(), state = async () => page.getByTestId("dictation").getAttribute("data-state");
    await page.route("**/storage/v1/object/create-attachments/**", async (route) => {
      const r = route.request();
      if (r.method() !== "POST" && r.method() !== "PUT") return route.continue();
      const raw = r.postDataBuffer() ?? Buffer.alloc(0), path = decodeURIComponent(r.url().split("/create-attachments/")[1]);
      const jpeg = raw.indexOf(Buffer.from([0xff, 0xd8, 0xff])), end = raw.lastIndexOf(Buffer.from([0xff, 0xd9]));
      pictures.set(path, raw.subarray(Math.max(0, jpeg), end + 2));
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ Key: path, path, Id: "1" }) });
    });
    const sends = [];
    page.on("request", (r) => { if (r.method() === "POST" && new URL(r.url()).pathname === "/api/chat") sends.push(r.url()); });

    console.log(`\n== ${tag}: it is written while it is said ==`);
    heard.length = 0; used = 0; refuseNew = device === PHONE;
    const before = app.ledger.settled.length;
    await page.goto(`${origin}/dashboard/chat`, { waitUntil: "networkidle" });
    await p.press("dictation");
    check("before the browser's own question, one sentence about what happens to the sound", (await page.getByRole("dialog").innerText()).includes(V.dictate.writes) && heard.length === 0);
    await p.press("dictation-allow");
    check("the button says that it listens", (await until(async () => (await state()) === "listening", 5_000)) && (await page.getByTestId("dictation-status").innerText()).includes(device === PHONE ? V.dictate.short : V.dictate.listening));
    check("the first sentence is in the field while the microphone is still open", Boolean(await until(async () => (await field.inputValue()).startsWith(PHRASES[0].slice(0, -1)) && (await state()) === "listening", 9_000)), await field.inputValue());
    await p.shot(`chat-${tag}-listening`);
    const whole = "Θέλω μια προσφορά για τον Νίκο με καφέ και ψωμί. Ευχαριστώ.";
    check("the next ones go on from it: no full stop was left at a breath", Boolean(await until(async () => (await field.inputValue()) === whole, 12_000)), await field.inputValue());
    await page.waitForTimeout(1500);
    const pieces = heard.filter((h) => !h.refused);
    check("three pieces, each with somebody in it: silence was never sent", pieces.length === 3 && pieces.every((h) => h.loud > -20), heard);
    check(device === PHONE ? "a model that is not there yet is not the end: the old one writes it" : "by the model that outlives February, in its own way", pieces.every((h) => (device === PHONE ? h.model === "whisper-1" && h.format === "verbose_json" && h.language === "el" && h.languages === null : h.model === "gpt-transcribe" && h.format === "json" && h.languages === "el" && h.language === null)), heard);
    check("each is told what was said just before it", !pieces[0].prompt && pieces[1].prompt === PHRASES[0] && pieces[2].prompt.endsWith("ψωμί."), pieces.map((h) => h.prompt));
    await p.press("dictation");
    check("pressed again it stops, and the words stay to be corrected", (await until(async () => (await state()) === "off", 5_000)) && (await field.inputValue()) === whole);
    check("nothing was sent by it", sends.length === 0);
    const cost = app.ledger.settled.slice(before).reduce((n, s) => n + Number(s.p_credits_to_charge ?? 0), 0);
    check("three sentences cost a credit at most, not one each", cost <= 1, app.ledger.settled.slice(before));
    check("the page is as wide as the screen", (await p.sideways()) <= 0);

    console.log(`\n== ${tag}: a card in the answer ==`);
    await field.fill("Πώς φτιάχνω τηγανίτες;");
    await p.press(page.locator('button[type="submit"]').last());
    const drawing = await page.getByTestId("answer-block-drawing").waitFor({ timeout: 15_000 }).then(() => true, () => false);
    const halfway = await page.getByTestId("chat-thread").innerText();
    check("while it is being written there is a line that says so, and no code", drawing && !/"kind"|servings|\{/.test(halfway), halfway.slice(-300));
    const card = page.locator('[data-testid="answer-block"][data-kind="recipe"]').last();
    await card.waitFor({ timeout: 20_000 });
    await page.getByTestId("answer-copy").last().waitFor({ timeout: 20_000 });
    check("the card is there, with the words around it", (await card.innerText()).includes("Τηγανίτες") && /ξινόγαλο/.test(await page.getByTestId("chat-thread").innerText()));
    const amounts = async () => (await card.getByTestId("recipe-amount").allInnerTexts()).map((x) => x.trim());
    check("for four", (await amounts())[0] === "200 γρ." && (await amounts())[1] === "1,5 φλ.", await amounts());
    await p.press(card.getByTestId("recipe-more")); await p.press(card.getByTestId("recipe-more"));
    check("for six: every amount is worked out again", (await amounts())[0] === "300 γρ." && (await amounts())[1] === "2,25 φλ." && (await amounts())[2] === "3", await amounts());
    await p.shot(`chat-${tag}-recipe`);
    await p.press(page.getByTestId("answer-copy").last());
    const copied = await page.evaluate(() => navigator.clipboard.readText()).catch((e) => String(e));
    check("what is copied is words", /200 γρ\. αλεύρι/.test(copied) && !/[{}]|ionexa/.test(copied), copied);
    check("the model was told how", /\\"kind\\":\\"recipe\\"/.test(asked.at(-1).system) || /"kind\\*":\\*"recipe/.test(asked.at(-1).system), asked.at(-1).system.slice(-200));

    console.log(`\n== ${tag}: read aloud, in the voice that was chosen ==`);
    spoken.length = 0;
    const row = page.getByTestId("answer-read").last();
    check("its price is on it", /^\d+ credits?$/.test((await row.innerText()).trim()), await row.innerText());
    await p.press(row);
    check("it reads", Boolean(await until(async () => (await row.getAttribute("data-state")) === "reading", 10_000)));
    check("words, not stars or code", spoken.length >= 1 && /Τηγανίτες/.test(spoken.map((s) => s.text).join(" ")) && !/[{}*|#]/.test(spoken.map((s) => s.text).join(" ")), spoken);
    await p.press(row);
    check("and stops when it is pressed again", (await row.getAttribute("data-state")) === "off");

    console.log(`\n== ${tag}: «Κράτα το» ==`);
    await p.press(card.getByTestId("keep-sheet"));
    const sheet = card.getByTestId("kept-sheet");
    await sheet.waitFor({ timeout: 15_000 });
    await p.press(card.getByTestId("keep-document")); await card.getByTestId("kept-document").waitFor({ timeout: 15_000 });
    await p.press(card.getByTestId("keep-slides")); await card.getByTestId("kept-slides").waitFor({ timeout: 15_000 });
    const s = store.user_sheets.at(-1), d = store.user_documents.at(-1), k = store.ai_presentations.at(-1);
    check("a sheet, a document and slides of their own, at no charge", s.title === "Τηγανίτες" && s.books[1].B4 === "=ROUND(200*$B$2/4,2)" && /<table>.*αλεύρι/.test(d.content.html) && k.slides.slides.length >= 3 && k.credits_charged === 0, [s.books, d.content, k.slide_count]);
    if (device === DESKTOP) {
      const other = await p.context.newPage();
      for (const [name, href, words] of [["sheet", await sheet.getAttribute("href"), /αλεύρι[\s\S]*200/], ["document", await card.getByTestId("kept-document").getAttribute("href"), /Χτύπησε τα αυγά/], ["slides", await card.getByTestId("kept-slides").getAttribute("href"), /Τηγανίτες/]]) {
        await other.goto(`${origin}${href}`, { waitUntil: "networkidle" });
        const seen = await until(async () => { const t = await other.evaluate(() => document.body.innerText + [...document.querySelectorAll("input,textarea")].map((e) => e.value).join(" ")); return words.test(t) ? t : null; }, 15_000);
        check(`its ${name} opens with what was on the card`, Boolean(seen), (await other.evaluate(() => document.body.innerText)).slice(0, 400));
        if (process.env.SHOT_DIR) await other.screenshot({ path: join(process.env.SHOT_DIR, `chat-kept-${name}.png`) });
      }
      await other.close();
    }

    console.log(`\n== ${tag}: the other drawings, after a reload ==`);
    await page.goto(`${origin}/dashboard/chat?c=${C}`, { waitUntil: "networkidle" });
    await page.locator('[data-testid="answer-block"][data-kind="quiz"]').waitFor({ timeout: 20_000 });
    check("all six, and the chart", (await page.getByTestId("answer-block").evaluateAll((l) => l.map((e) => e.dataset.kind))).join() === "flow,tree,timeline,compare,steps,quiz" && (await page.getByTestId("answer-chart").count()) === 1, await page.getByTestId("answer-block").evaluateAll((l) => l.map((e) => e.dataset.kind)));
    check("one that could not be read says so, and the answer goes on", (await page.getByTestId("answer-block-broken").innerText()) === el.answerBlocks.broken && /και συνεχίζει/.test(await page.getByTestId("chat-thread").innerText()));
    const flow = page.locator('[data-kind="flow"]');
    const lines = await flow.evaluate((f) => {
      const box = f.querySelector('[data-testid="answer-flow"] > div').getBoundingClientRect(), cells = [...f.querySelectorAll('[data-testid="answer-flow-box"]')].map((e) => { const r = e.getBoundingClientRect(); return { l: r.left - box.left, t: r.top - box.top, r: r.right - box.left, b: r.bottom - box.top }; });
      const on = (x, y) => cells.findIndex((c) => x >= c.l - 4 && x <= c.r + 4 && y >= c.t - 4 && y <= c.b + 4);
      return { boxes: cells.length, apart: cells.every((a, i) => cells.every((b, j) => i === j || a.r <= b.l + 1 || b.r <= a.l + 1 || a.b <= b.t + 1 || b.b <= a.t + 1)), ends: [...f.querySelectorAll("svg path[marker-end]")].map((e) => { const n = e.getAttribute("d").match(/-?[\d.]+/g).map(Number); return [on(n[0], n[1]), on(n.at(-2), n.at(-1))]; }) };
    });
    check("five boxes, none on another, and each line from the right one to the right one", lines.boxes === 5 && lines.apart && JSON.stringify(lines.ends) === JSON.stringify([[0, 1], [1, 2], [1, 3], [3, 1], [2, 4]]), lines);
    for (const kind of ["flow", "tree", "timeline", "compare", "steps"]) { await page.locator(`[data-kind="${kind}"]`).evaluate((e) => e.scrollIntoView({ block: "center" })); await page.waitForTimeout(150); await p.shot(`chat-${tag}-${kind}`); }
    check("on this screen nothing stands past its edge", (await p.sideways()) <= 0 && (await page.getByTestId("answer-block").evaluateAll((l) => l.every((e) => e.getBoundingClientRect().right <= innerWidth && e.scrollWidth <= e.clientWidth + 1))));
    check(device === PHONE ? "three choices one under the other on a phone" : "three choices in a table", device === PHONE ? await page.locator('[data-kind="compare"] dl').first().isVisible() : await page.locator('[data-kind="compare"] table').isVisible());
    const steps = page.locator('[data-kind="steps"]');
    await p.press(steps.getByRole("checkbox").first());
    check("a step is ticked, and it counts", /1 από 3/.test(await steps.innerText()), await steps.innerText());
    const quiz = page.locator('[data-kind="quiz"]');
    await p.press(quiz.getByTestId("quiz-option").nth(0));
    check("a wrong answer is said, with the reason and the right one", (await quiz.innerText()).includes(el.answerBlocks.wrong) && /διοξείδιο/.test(await quiz.innerText()) && (await quiz.getByTestId("quiz-option").nth(1).getAttribute("class")).includes("border-success"));
    await p.shot(`chat-${tag}-quiz`);
    await p.press(quiz.getByTestId("quiz-next")); await p.press(quiz.getByTestId("quiz-option").nth(1)); await p.press(quiz.getByTestId("quiz-next"));
    check("and the score at the end", (await quiz.getByTestId("quiz-score").innerText()) === "Βρήκες 1 από 2.", await quiz.innerText());
    const chart = page.getByTestId("answer-chart");
    await p.press(chart.getByTestId("keep-slides")); await chart.getByTestId("kept-slides").waitFor({ timeout: 15_000 });
    check("a chart is kept as a chart", store.ai_presentations.at(-1).slides.slides[1].layout === "chart" && store.ai_presentations.at(-1).slides.slides[1].chart.points[0].value === 16);

    console.log(`\n== ${tag}: a photo, without its place ==`);
    await page.goto(`${origin}/dashboard/chat`, { waitUntil: "networkidle" });
    pictures.clear();
    await page.getByTestId("composer-attach-input").setInputFiles([PHOTO, HEIC, NOTE]);
    const chips = page.getByTestId("chat-attach-chip");
    await until(async () => (await chips.evaluateAll((l) => l.map((e) => e.dataset.state))).join() === "ready,failed", 20_000);
    check("ready, and it says what was taken out", (await chips.nth(0).innerText()).includes(T.attach.readyClean), await chips.allInnerTexts());
    check("a HEIC this browser cannot open says what to do", (await chips.nth(1).innerText()).includes("JPG"), await chips.nth(1).innerText());
    check("a program is not taken", (await chips.count()) === 2);
    await p.shot(`chat-${tag}-photo`);
    await p.press(chips.nth(1).getByTestId("chat-attach-remove"));
    await field.fill("Τι βλέπεις;");
    await p.press(page.locator('button[type="submit"]').last());
    const [name, bytes] = (await until(() => [...pictures.entries()][0], 20_000)) ?? [];
    const info = bytes ? await sharp(bytes).metadata() : {};
    check("what left is small, the right way up, and has nothing in it but the picture", readFileSync(PHOTO).length > 5 * 1024 * 1024 && bytes.length < 5 * 1024 * 1024 && info.width === 1536 && info.height === 2048 && !info.exif && !info.orientation && /\.jpg$/.test(name), [name, bytes?.length, info.width, info.height, Boolean(info.exif), info.orientation]);
    check("and the model saw it", Boolean(await until(() => asked.at(-1)?.images === 1, 15_000)), asked.at(-1)?.last.slice(0, 200));
    await page.getByTestId("answer-copy").last().waitFor({ timeout: 20_000 });

    if (device === DESKTOP) {
      console.log("\n== dropped on the conversation, not on the field ==");
      const drag = (type) => page.evaluate(([t, b64]) => { const d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], "πινακίδα.jpg", { type: "image/jpeg" })); document.querySelector('[data-testid="chat-thread"]').dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: d })); }, [type, readFileSync(small).toString("base64")]);
      const small = join(work, "small.jpg");
      await sharp({ create: { width: 300, height: 200, channels: 3, background: "teal" } }).jpeg().toFile(small);
      await drag("dragover");
      check("the page says where it can be left", (await page.getByTestId("chat-drop").innerText()) === T.attach.drop);
      await drag("drop");
      check("and takes it", Boolean(await until(async () => (await chips.count()) === 1 && (await chips.first().getAttribute("data-state")) === "ready", 8_000)) && (await page.getByTestId("chat-drop").count()) === 0);
    }
    check("no error on any of these pages", p.errors.length === 0, p.errors);

    console.log(`\n== ${tag}: the voice is chosen in Settings ==`);
    await page.goto(`${origin}/dashboard/settings#voice`, { waitUntil: "networkidle" });
    await page.getByTestId("reading-voice").waitFor({ timeout: 20_000 });
    await p.press("reading-voice-deep");
    spoken.length = 0;
    await p.press("reading-hear-deep");
    check("its sample is said by itself", Boolean(await until(() => spoken.length === 1 && spoken[0].voice.startsWith("onwK4e9ZLuTAKqWW03F9"), 8_000)) && spoken[0].text === V.reading.sample, spoken);
    await p.shot(`chat-${tag}-voice`);
    await page.goto(`${origin}/dashboard/chat?c=${C}`, { waitUntil: "networkidle" });
    spoken.length = 0;
    await p.press(page.getByTestId("answer-read").first());
    check("and it is the one that reads from now on", Boolean(await until(() => spoken[0]?.voice.startsWith("onwK4e9ZLuTAKqWW03F9"), 8_000)), spoken);
    check("no error there either", p.errors.length === 0, p.errors);

    console.log(`\n== ${tag}: a note that is said (docs/QUEUE.md GO45.6) ==`);
    heard.length = 0; used = 0;
    const SHOPPING = { id: "f3000000-0000-4000-8000-000000000001", user_id: MOCK_USER.id, title: "Ψώνια", body: "Γάλα", source: "user", source_url: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
    store.user_notes = [SHOPPING];
    await page.goto(`${origin}/dashboard/notes`, { waitUntil: "networkidle" });
    const paper = page.locator("textarea").first();
    await page.getByTestId("note-voice").waitFor({ timeout: 15_000 });
    await p.press("dictation");
    await p.press("dictation-allow");
    check("what is said goes on after what is written there", Boolean(await until(async () => { const v = await paper.inputValue(); return v.startsWith("Γάλα") && v.includes("για τον Νίκο"); }, 15_000)), await paper.inputValue());
    await p.shot(`chat-${tag}-note`);
    await p.press("dictation");
    await until(async () => (await state()) === "off", 6_000);
    check("and is kept with the note", Boolean(await until(() => store.user_notes[0].body.includes("για τον Νίκο"), 8_000)), store.user_notes[0].body);
    await p.context.close();
  }

  console.log("\n== without the switch, the Chat of before ==");
  const plain = await app.start("customer", keys);
  const p = await app.open(plain), { page } = p;
  await page.goto(`${plain}/dashboard/chat?c=${C}`, { waitUntil: "networkidle" });
  await page.locator('[data-kind="quiz"]').waitFor({ timeout: 20_000 });
  check("a conversation that has drawings still draws them, with nothing to keep", (await page.getByTestId("answer-block").count()) === 6 && (await page.getByTestId("keep-it").count()) === 0);
  check("the microphone and the reading are the ones of before", (await page.getByTestId("dictation").count()) === 0 && (await page.getByTestId("answer-read").count()) === 0 && (await page.getByRole("button", { name: V.startListening }).count()) > 0);
  await p.say("Πες μου κάτι");
  await until(() => /Πες μου κάτι/.test(asked.at(-1)?.last ?? ""), 15_000);
  check("and the model is not told of drawings", !/ΣΧΕΔΙΑ ΚΑΙ ΚΑΡΤΕΣ/.test(asked.at(-1).system));
  const refused = await page.evaluate(async () => (await fetch("/api/chat/keep", { method: "POST", body: "{}" })).status);
  check("nor is there a door to keep one", refused === 404, refused);
  check("no error", p.errors.length === 0, p.errors);
  await p.context.close();

  console.log("\n== Arabic, right to left ==");
  const ar = await app.open(origin, PHONE, "ar");
  await ar.page.goto(`${origin}/dashboard/chat?c=${C}`, { waitUntil: "networkidle" });
  await ar.page.locator('[data-kind="flow"]').waitFor({ timeout: 20_000 });
  check("the drawings stand, and nothing goes past the edge", (await ar.sideways()) <= 0 && ar.errors.length === 0, ar.errors);
  const round = await ar.page.locator('[data-kind="flow"]').evaluate((f) => { const field = f.querySelector('[data-testid="answer-flow"] > div').getBoundingClientRect(), boxes = [...f.querySelectorAll('[data-testid="answer-flow-box"]')].map((e) => e.getBoundingClientRect()), line = [...f.querySelectorAll("svg path[marker-end]")][3], all = line.getTotalLength(); return Array.from({ length: 19 }, (_, i) => line.getPointAtLength((all * (i + 1)) / 20)).filter((q) => boxes.some((b) => q.x + field.left > b.left + 3 && q.x + field.left < b.right - 3 && q.y + field.top > b.top + 3 && q.y + field.top < b.bottom - 3)).length; });
  check("the way back goes round on its own side, behind nobody", round === 0, round);
  await ar.page.locator('[data-kind="flow"]').evaluate((e) => e.scrollIntoView({ block: "center" }));
  await ar.shot("chat-ar-flow");
  await ar.context.close();
} catch (err) {
  check("the walk reached its end", false, err?.stack ?? String(err));
} finally {
  await app.close();
  provider.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
