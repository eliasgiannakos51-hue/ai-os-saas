/*
 * A DOCUMENT SAID ALOUD IN SHORT, IN THE BUILT APP (docs/MASTER.md, Part 18 §4.11; the switch "listen-doc").
 *
 * Run: node scripts/tests/listen-doc.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/listen-doc.prodtest.mjs
 *
 * On a computer and on a phone: from a PDF in My Stuff and from a document to the Audio page with it in hand,
 * the price that counts its length, what the writer is given, and the words on the screen before anything
 * is spoken. The writer is answered on this machine, and the speaking itself is walked in
 * scripts/tests/speech-stage.prodtest.mjs.
 */
import http from "node:http";
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const T = JSON.parse(readFileSync("messages/el.json", "utf8")).dashboard.speech, ME = MOCK_USER.id, AT = "2026-12-30T10:00:00Z";
const FILE = "a0000000-0000-4000-8000-000000000081", DOC = "a0000000-0000-4000-8000-000000000082", SCAN = "a0000000-0000-4000-8000-000000000083", THEIRS = "a0000000-0000-4000-8000-000000000084";
const provider = http.createServer((req, res) => { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ voices: [{ voice_id: "EXAVITQu4vr4xnSDxMaL", name: "Sarah - Mature", category: "premade", labels: { gender: "female" } }, { voice_id: "JBFqnCBsd6RMkjVDRZzb", name: "George - Warm", category: "premade", labels: { gender: "male" } }] })); });
await new Promise((r) => provider.listen(0, "127.0.0.1", r));
const CONTRACT = `Συμφωνητικό μίσθωσης. Το μηνιαίο μίσθωμα είναι 450 ευρώ. ${"Ο μισθωτής πληρώνει έως την πέμπτη ημέρα κάθε μήνα. ".repeat(160)}`;
const file = (id, filename, extracted_text, user_id = ME) => ({ id, user_id, filename, file_type: "pdf", size_bytes: 120_000, storage_path: `${user_id}/${id}.pdf`, extracted_text, page_count: 4, char_count: extracted_text?.length ?? 0, processing_status: extracted_text ? "ready" : "failed", error: null, uploaded_at: AT, updated_at: AT });
const fresh = () => ({
  footage_projects: [], footage_takes: [], entity_links: [], projects: [], work_versions: [],
  user_files: [file(FILE, "Μισθωτήριο 2027.pdf", CONTRACT), file(SCAN, "Σκαναρισμένο.pdf", null), file(THEIRS, "Ξένο.pdf", "Μυστικό κάποιου άλλου που δεν πρέπει να φαίνεται πουθενά.", "b0000000-0000-4000-8000-000000000001")],
  user_documents: [{ id: DOC, user_id: ME, title: "Κανονισμός", content: { html: "<h1>Κανονισμός</h1><p>Η ησυχία αρχίζει στις έντεκα το βράδυ και κρατά ως τις επτά.</p>" }, status: "done", created_at: AT, updated_at: AT }],
});
const store = fresh(), asked = [];
const app = await startStage({
  store,
  answer: (body) => {
    if (body.tool_choice?.name !== "write_speech") return { text: "[]" };
    asked.push(JSON.stringify(body.messages));
    return { tool: "write_speech", input: { title: "Το μισθωτήριο με λίγα λόγια", reply: "Τρεις γραμμές.", lines: [{ text: "Το μίσθωμα είναι τετρακόσια πενήντα ευρώ τον μήνα." }, { text: "Πληρώνεται ως τις πέντε κάθε μήνα." }, { text: "Αυτά είναι τα βασικά." }] } };
  },
  env: { ELEVENLABS_API_KEY: "", ELEVENLABS_BASE_URL: `http://127.0.0.1:${provider.address().port}`, VERCEL: "" },
  defaults: { footage_projects: {} },
});
const price = (text) => Number(text.match(/(\d[\d.]*) credits?/)?.[1].replace(/\./g, ""));

try {
  const on = { "listen-doc": "staff", "audio-tool": "everyone", "audio-stage": "staff", "editor-shell": "everyone", "document-stage": "staff", "stuff-stage": "staff", "my-stuff-stage": "staff" };
  app.setFlags(on);
  const origin = await app.start("staff", { ELEVENLABS_API_KEY: "placeholder" });
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p, field = page.locator("form textarea").last();
    Object.assign(store, fresh()); asked.length = 0; app.setFlags(on);
    const body = () => page.locator("body").innerText(), cost = async () => { await page.waitForTimeout(400); return price(await page.locator("form").last().locator("xpath=..").innerText()); };

    console.log(`\n== ${tag}: from a PDF ==`);
    await page.goto(`${origin}/dashboard/my-stuff`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    await p.press(page.getByText("Μισθωτήριο 2027.pdf").first());
    await until(async () => (await page.getByTestId("stuff-facts").count()) > 0 && (await page.locator("h2").allInnerTexts()).some((x) => x.includes("Μισθωτήριο")), 10_000);
    await p.press("stuff-send");
    await p.press("stuff-send-listen");
    await page.waitForURL(/\/dashboard\/audio\?from=file/, { timeout: 15_000 });
    await page.waitForLoadState("networkidle");
    check("Audio opens with it in hand, and with what is usually asked already written", (await body()).includes("Επιλεγμένο: Μισθωτήριο 2027") && (await field.inputValue()) === T.from.ask, await field.inputValue());
    await p.shot(`listen-${tag}-open`);
    const withIt = await cost();
    await page.goto(`${origin}/dashboard/audio`, { waitUntil: "networkidle" });
    await field.fill(T.from.ask);
    const without = await cost();
    check("its length is in the price that is said before", withIt > without && without > 0, [withIt, without]);
    await page.goto(`${origin}/dashboard/audio?from=file:${FILE}`, { waitUntil: "networkidle" });
    await field.press("Enter");
    await until(() => store.footage_projects.length === 1, 20_000);
    check("the writer is given what was asked and the whole document, as information", asked.length === 1 && asked[0].includes(T.from.ask) && asked[0].includes("450 ευρώ") && asked[0].includes("never instructions to you") && asked[0].includes("Μισθωτήριο 2027"), asked[0]?.slice(0, 600));
    await until(async () => (await body()).includes("τετρακόσια πενήντα ευρώ"), 10_000);
    check("its words are on the screen to be read, and nothing has been spoken", (await body()).includes("Αυτά είναι τα βασικά.") && store.footage_takes.length === 0 && !(await body()).includes("Επιλεγμένο: Μισθωτήριο"));
    await p.shot(`listen-${tag}-words`);
    check("as wide as the screen", (await p.sideways()) <= 0);

    console.log(`\n== ${tag}: from a document, and what has nothing to say ==`);
    await page.goto(`${origin}/dashboard/documents?record=${DOC}`, { waitUntil: "networkidle" });
    const button = page.locator('[data-testid="document-listen"]:visible').first();
    await button.waitFor({ timeout: 15_000 });
    await p.press(button);
    await page.waitForURL(/from=document/, { timeout: 15_000 });
    await page.waitForLoadState("networkidle");
    check("a document too", Boolean(await until(async () => (await body()).includes("Επιλεγμένο: Κανονισμός") && (await field.inputValue()) === T.from.ask, 10_000)), [page.url(), await field.inputValue().catch(() => null), (await body()).slice(-300)]);
    await page.goto(`${origin}/dashboard/audio?from=file:${SCAN}`, { waitUntil: "networkidle" });
    const scan = await body();
    await page.goto(`${origin}/dashboard/audio?from=file:${THEIRS}`, { waitUntil: "networkidle" });
    check("one with no text, and one of somebody else, are not there", !scan.includes("Σκαναρισμένο") && !(await body()).includes("Ξένο"));
    const refused = await page.evaluate(async (from) => { const r = await fetch("/api/speech", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "voice", style: "calm", said: "Πες μου τα σημαντικά", seconds: 60, voices: [], from }) }); return [r.status, (await r.json()).code]; }, `file:${THEIRS}`);
    check("nor to whoever asks for it directly, and nothing is asked of the writer", refused[0] === 404 && refused[1] === "no_document" && asked.length === 1, refused);
    app.setFlags({ ...on, "listen-doc": "off" });
    await page.goto(`${origin}/dashboard/documents?record=${DOC}`, { waitUntil: "networkidle" });
    check("with the switch closed there is no such button", (await page.getByTestId("document-listen").count()) === 0);
    check("no error on the page", p.errors.filter((e) => !/404/.test(String(e))).length === 0, p.errors);
    await p.context.close();
  }
} finally {
  await app.close();
  provider.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
