/*
 * MEETINGS ON THE SCREEN THE OWNER APPROVED, IN THE BUILT APP
 * (docs/design/approved/03-Meetings.png; the switch "meeting-stage").
 *
 * Run: node scripts/tests/meeting-stage.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/meeting-stage.prodtest.mjs
 *
 * The recording is made here with ffmpeg (it must be installed): half an hour of it, far
 * over what a request can carry. ElevenLabs is answered on this machine in its own shape,
 * and what it is sent is opened with ffprobe. The rows, the credits, the minutes and the
 * Word file are the real ones.
 */
import { execFileSync } from "node:child_process";
import http from "node:http";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DESKTOP, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const work = mkdtempSync(join(tmpdir(), "meeting-"));
const T = JSON.parse(readFileSync("messages/el.json", "utf8")).dashboard.meeting;
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "aevalsrc=0.3*sin(2*PI*220*t)*(0.4+0.6*lt(mod(t\\,7)\\,4)):s=16000:d=1934", "-c:a", "pcm_s16le", join(work, "Σύσκεψη με Παπαδόπουλο.wav")]);
const LONG = join(work, "Σύσκεψη με Παπαδόπουλο.wav");

const SAID = [["speaker_1", 12, "Καλημέρα Γιώργο. Ήθελα να δούμε τις τιμές για τον χειμώνα."], ["speaker_0", 19, "Από τον Νοέμβριο αλλάζει ο τιμοκατάλογος. Θα σου τον στείλω μέσα στην εβδομάδα."], ["speaker_1", 31, "Εντάξει. Θέλω να δοκιμάσω και το ολικής, ας πούμε δέκα σάκους."], ["speaker_0", 1900, "Γίνεται, τους φέρνω με την επόμενη παράδοση."]];
const sent = [];
const provider = http.createServer((req, res) => {
  const parts = [];
  req.on("data", (c) => parts.push(c));
  req.on("end", () => {
    const raw = Buffer.concat(parts), text = raw.toString("latin1");
    const from = raw.indexOf("\r\n\r\n", raw.indexOf('name="file"')) + 4, file = join(work, `sent-${sent.length}.webm`);
    writeFileSync(file, raw.subarray(from, raw.lastIndexOf("\r\n--")));
    const info = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,channels", "-show_entries", "format=duration", "-of", "json", file]).toString());
    sent.push({ path: req.url, bytes: raw.length, diarize: /name="diarize"\r\n\r\ntrue/.test(text), ...info.streams[0], seconds: Number(info.format.duration) });
    const words = SAID.flatMap(([speaker_id, at, line]) => line.split(" ").map((w, i) => ({ text: w, start: at + i * 0.4, end: at + i * 0.4 + 0.35, type: "word", speaker_id })));
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ language_code: "ell", language_probability: 0.99, text: "", words }));
  });
});
await new Promise((r) => provider.listen(0, "127.0.0.1", r));

const answer = (body) => {
  const system = JSON.stringify(body.system ?? "");
  if (/transcript of a meeting held in/.test(system)) return { text: JSON.stringify({ summary: "Από 1 Νοεμβρίου αλλάζει ο τιμοκατάλογος των αλεύρων. Συμφωνήθηκε δοκιμαστική παραγγελία 10 σάκων ολικής.", actions: [{ who: "Γιώργος", what: "στέλνει τον νέο τιμοκατάλογο", when: "μέσα στην εβδομάδα" }, { what: "Δοκιμαστική παραγγελία 10 σάκων ολικής" }] }) };
  return { text: "Δέκα σάκους ολικής." };
};
const store = { meetings: [], meeting_actions: [], meeting_questions: [], user_documents: [], projects: [{ id: "77777777-7777-4777-8777-777777777777", user_id: null, name: "Χειμώνας", status: "active", created_at: "2026-12-01T00:00:00Z" }], ai_missions: [], entity_links: [] };
const app = await startStage({
  store, answer,
  env: { OPENAI_API_KEY: "", ELEVENLABS_API_KEY: "", ELEVENLABS_BASE_URL: `http://127.0.0.1:${provider.address().port}`, VERCEL: "" },
  defaults: { meetings: { summary: null, proposed_actions: [], analysis_error: null, analysed_at: null, lines: [], speakers: [], told: false }, meeting_actions: { done: false, remind_at: null, reminded_at: null, due_date: null }, meeting_questions: {}, user_documents: {}, ai_missions: {}, entity_links: {} },
  rpc: { consume_voice_seconds: (a) => [{ ok: true, allowed: true, used_seconds: a.p_seconds ?? 0, remaining_seconds: 99999 }] },
});

try {
  const origin = await app.start("customer", { ELEVENLABS_API_KEY: "placeholder" });
  const flags = (more = {}) => app.setFlags({ "meeting-stage": "everyone", "meeting-goal": "everyone", "editor-shell": "everyone", ...more });
  for (const device of [DESKTOP, PHONE]) {
    console.log(`\n== ${device.label} ==`);
    flags();
    for (const k of ["meetings", "meeting_actions", "meeting_questions", "user_documents", "ai_missions", "entity_links"]) store[k].length = 0;
    sent.length = 0;
    app.credits[0].credits_remaining = 3000;
    const p = await app.open(origin, device);
    const { page, press } = p;
    const refused = [];
    page.on("response", async (r) => { if (!r.ok() && r.url().includes("/api/meetings")) refused.push([r.status(), (await r.text().catch(() => "")).slice(0, 300)]); });
    const primary = () => page.locator(`[data-testid="${device.touch ? "editor-primary-phone" : "editor-primary"}"]:visible`).first();
    const quiet = () => until(async () => (await page.getByTestId("meeting-working").count()) === 0, 90_000);
    await page.goto(`${origin}/dashboard/meetings`, { waitUntil: "networkidle" });
    check("nothing can be recorded or added before everybody knows", (await page.getByTestId("meeting-record").isDisabled()) && (await page.getByTestId("meeting-file").isDisabled()) && (await page.locator("body").innerText()).includes(T.heading));
    await p.shot(`meeting-start-${device.label}`);
    await press("meeting-tell");
    check("once it is said, both can", (await page.getByTestId("meeting-record").isEnabled()) && (await page.getByTestId("meeting-file").isEnabled()));
    await page.getByTestId("meeting-files").setInputFiles(LONG);
    await until(async () => (await page.getByTestId("meeting-waiting").count()) === 1, 15_000);
    const waiting = await page.getByTestId("meeting-waiting").innerText();
    check("how long it is and about what it costs, before it begins", waiting.includes("32:14") && /περίπου \d+ credits?/.test(waiting), waiting);
    await press("meeting-begin");
    await until(async () => refused.length > 0 || (await page.getByTestId("meeting-summary").count()) === 1, 150_000);
    await quiet();
    check("sixty megabytes went as four: one channel of speech, all of its half an hour", sent.length === 1 && sent[0].bytes < 4_000_000 && sent[0].codec_name === "opus" && sent[0].channels === 1 && Math.abs(sent[0].seconds - 1934) < 2 && sent[0].diarize, sent.length ? sent : [refused, (await page.locator("body").innerText()).slice(-200)]);
    if (!sent.length) { await p.shot(`meeting-stuck-${device.label}`); break; }
    const rows = await page.getByTestId("meeting-lines").locator("li").allInnerTexts();
    check("who said what and when", rows.length === 4 && rows[0].replace(/\s+/g, " ").startsWith("00:12 Ομιλητής A Καλημέρα Γιώργο.") && rows[1].includes("Ομιλητής B") && rows[3].startsWith("31:40"), rows);
    check("a summary and what is to be done", (await page.getByTestId("meeting-summary").innerText()).includes("τιμοκατάλογος") && (await page.getByTestId("meeting-action").count()) === 2);
    check("kept with its seconds, and that everybody knew", store.meetings[0].lines.length === 4 && store.meetings[0].told === true && (await page.getByTestId("meeting-told").count()) === 1 && !store.meetings[0].title.includes("Παπαδόπουλο"), store.meetings[0]);
    check("no action is anybody's before something is done with it", store.meeting_actions.length === 0);
    check("it was paid", app.credits[0].credits_remaining < 3000);
    await p.shot(`meeting-open-${device.label}`);

    console.log("-- the sound --");
    await press(page.getByTestId("meeting-line").nth(1));
    await until(async () => Math.abs(Number(await page.getByTestId("speech-seek").inputValue()) - 19) < 0.6, 10_000);
    check("a line that is pressed is where the sound goes", Math.abs(Number(await page.getByTestId("speech-seek").inputValue()) - 19) < 0.6, await page.getByTestId("speech-seek").inputValue());
    await press("speech-play");
    check("and it plays from there", Boolean(await until(async () => Number(await page.getByTestId("speech-seek").inputValue()) > 19.7, 10_000)), await page.getByTestId("speech-seek").inputValue());
    await press("speech-play");
    await press(page.locator('[data-testid="meeting-line"][aria-pressed="true"]'));

    console.log("-- names --");
    await press(page.getByTestId("meeting-speaker").first());
    await p.say("Μαρία");
    await until(async () => (await page.getByTestId("meeting-speaker").first().innerText()) === "Μαρία", 10_000);
    const names = await page.getByTestId("meeting-speaker").allInnerTexts();
    check("one name given, and it is everywhere that voice is", names.join() === "Μαρία,Ομιλητής B,Μαρία,Ομιλητής B" && store.meetings[0].transcript.startsWith("Μαρία: Καλημέρα"), [names, store.meetings[0].transcript.slice(0, 60)]);
    await press(page.getByTestId("meeting-line").nth(3));
    await p.say("Γίνεται, τους φέρνω την Τρίτη.");
    await until(async () => store.meetings[0].lines[3].text.includes("Τρίτη"), 10_000);
    check("what was heard wrong is put right", store.meetings[0].transcript.includes("την Τρίτη") && Boolean(await until(async () => (await page.getByTestId("meeting-line").nth(3).innerText()).includes("Τρίτη"), 10_000)));

    console.log("-- what is to be done --");
    await press(page.getByTestId("meeting-tick").first());
    await until(async () => store.meeting_actions[0]?.done === true, 10_000);
    check("ticked: it is kept, and done", store.meeting_actions.length === 1 && store.meeting_actions[0].done === true && store.meeting_actions[0].source_index === 0 && (await page.getByTestId("meeting-action").first().getAttribute("data-done")) === "true");
    await press(page.getByTestId("meeting-remind").nth(1));
    await press(page.locator('[data-testid="meeting-remind-day"][data-value="3"]'));
    await until(async () => Boolean(store.meeting_actions.find((a) => a.source_index === 1)?.remind_at), 10_000);
    const rings = new Date(store.meeting_actions.find((a) => a.source_index === 1).remind_at);
    check("rings in three days, in the morning", rings.getTime() > Date.now() + 2 * 86_400_000 && rings.getTime() < Date.now() + 4 * 86_400_000 && (await page.getByTestId("meeting-action").nth(1).innerText()).includes("χτυπάει"), rings);
    store.projects[0].user_id = store.meetings[0].user_id;
    await page.reload({ waitUntil: "networkidle" });
    if ((await page.getByTestId("tool-shell-history").getAttribute("data-open")) !== "true") await press(page.getByTestId("tool-shell-history-toggle").first());
    await press(page.locator('[data-testid="tool-shell-history"] button').filter({ hasText: store.meetings[0].title.slice(0, 12) }).first());
    await until(async () => (await page.getByTestId("meeting-stage").count()) === 1, 15_000);
    check("after a reload it is as it was, its sound too, on this device", (await page.getByTestId("meeting-speaker").first().innerText()) === "Μαρία" && Boolean(await until(async () => (await page.getByTestId("speech-player").count()) === 1, 10_000)));
    await press(page.getByTestId("meeting-goal").first());
    await p.shot(`meeting-goal-${device.label}`);
    await press(page.getByTestId("meeting-project").first());
    await until(async () => store.ai_missions.length === 1, 10_000);
    check("a goal in the project that was chosen", store.ai_missions.length === 1 && store.entity_links.length === 1 && /τιμοκατάλογο/.test(JSON.stringify(store.ai_missions[0])), store.ai_missions);

    console.log("-- asked, and sent on --");
    await p.say("Πόσους σάκους είπαμε;");
    await until(async () => store.meeting_questions.length === 1, 20_000);
    await until(async () => (await page.locator("body").innerText()).includes("Δέκα σάκους ολικής."), 10_000);
    check("answered from the meeting, where it is seen", (await page.locator("body").innerText()).includes("Δέκα σάκους ολικής.") && JSON.stringify(app.model.at(-1).messages).includes("Μαρία: Καλημέρα"));
    const file = await p.download(primary(), 30_000);
    const xml = execFileSync("unzip", ["-p", file.path, "word/document.xml"], { maxBuffer: 1 << 26 }).toString();
    check("the minutes as a Word file, with the names", file.name.endsWith(".docx") && xml.includes("Μαρία: ") && xml.includes("Δοκιμαστική παραγγελία") && xml.includes("00:12"), file.name);
    await press("meeting-send");
    await press(page.locator('[data-testid="meeting-to-document"]:visible').first());
    await until(async () => store.user_documents.length === 1, 15_000);
    check("and as a document of the person's own", /Απομαγνητοφώνηση/.test(JSON.stringify(store.user_documents[0].content)) && store.user_documents[0].content.source === "meeting");
    await page.waitForURL(/documents/, { timeout: 20_000 });
    await page.goto(`${origin}/dashboard/meetings`, { waitUntil: "networkidle" });
    if ((await page.getByTestId("tool-shell-history").getAttribute("data-open")) !== "true") await press(page.getByTestId("tool-shell-history-toggle").first());
    await press(page.locator('[data-testid="tool-shell-history"] button').filter({ hasText: store.meetings[0].title.slice(0, 12) }).first());
    await until(async () => (await page.getByTestId("speech-player").count()) === 1, 15_000);
    page.on("dialog", (d) => void d.accept());
    await press("meeting-more");
    await press(page.locator('[data-testid="meeting-delete"]:visible').first());
    await until(async () => store.meetings.length === 0, 10_000);
    await page.waitForTimeout(400);
    const left = await page.evaluate(() => new Promise((resolve) => { const ask = indexedDB.open("ionexa-meetings", 1); ask.onsuccess = () => { const g = ask.result.transaction("audio").objectStore("audio").getAllKeys(); g.onsuccess = () => resolve(g.result.length); }; }));
    check("deleted: the words and the sound", store.meetings.length === 0 && left === 0, left);
    check("nothing past the edge", (await p.sideways()) <= 0, await p.sideways());
    check("no errors on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }

  console.log("\n== other languages, and the switch off ==");
  for (const locale of ["ar", "zh"]) {
    flags();
    const p = await app.open(origin, PHONE, locale);
    await p.page.goto(`${origin}/dashboard/meetings`, { waitUntil: "networkidle" });
    const text = await p.page.locator("body").innerText();
    check(`${locale}: in its own words, inside the screen`, !/dashboard\.meeting|MISSING_MESSAGE/.test(text) && (await p.page.getByTestId("meeting-start").count()) === 1 && (await p.sideways()) <= 0, await p.sideways());
    await p.shot(`meeting-${locale}`);
    await p.context.close();
  }
  {
    flags({ "meeting-stage": "off" });
    const p = await app.open(origin, DESKTOP);
    await p.page.goto(`${origin}/dashboard/meetings`, { waitUntil: "networkidle" });
    check("off: Meetings as it was", (await p.page.getByTestId("meeting-start").count()) === 0 && (await p.page.locator('input[type="file"]').count()) > 0);
    const closed = await p.page.evaluate(async () => fetch("/api/meetings/11111111-1111-4111-8111-111111111111", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: "{}" }).then((r) => r.status));
    check("…and what is new behind it does not answer", closed === 404, closed);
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
