/*
 * «ΠΡΟΒΛΗΜΑ;», AN ANSWER THAT WAS NO GOOD, A REPORT OF A PAGE, AND THE OWNER'S LIST, IN THE BUILT APP
 * (docs/QUEUE.md H41.3, H41.4, CM43.4, AD42.8, the switch "help-desk").
 *
 * Run: node scripts/tests/reports.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/reports.prodtest.mjs
 *
 * On a computer and on a phone: a problem with a screenshot from the account menu; a thumb down that
 * asks why, with and without leave to read the answer; a visitor with no account who reports a card;
 * the owner who reads them in order, answers one and closes it; a picture of a known character, refused
 * with its reason and no charge, three times, and then on the owner's list; and with the switch closed, nothing.
 */
import sharp from "sharp";
import { DESKTOP, PHONE, MOCK_USER, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const SHOT = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: "#336699" } }).withMetadata({ exif: { IFD0: { Copyright: "SECRET-PLACE" } } }).jpeg().toBuffer();
const CHAT = "55555555-5555-4555-8555-555555555555", ANSWER = "66666666-6666-4666-8666-666666666667", at = "2027-01-01T08:00:00Z";
const files = new Map();
const store = { reports: [], user_notifications: [], admin_audit_log: [], content_refusals: [], generated_images: [], business_profiles: [], chat_conversations: [], chat_messages: [] };
const judged = (body) => body.tools?.some((t) => t.name === "judge");
const app = await startStage({
  store,
  env: { GEMINI_API_KEY: "", GOOGLE_API_KEY: "", BFL_API_KEY: "" },
  answer: (body) => (judged(body) ? { tool: "judge", input: /Μίκυ/.test(JSON.stringify(body.messages)) ? { allowed: false, reason: "copied" } : { allowed: true } } : { text: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><rect width="1024" height="1024" fill="#1d4ed8"/></svg>' }),
  defaults: { reports: { email: "", reason: "", body: "", page: "", quoted: "", picture: "", device: "", reply: "", replied_at: null, closed_at: null }, chat_conversations: { title: null, pinned_at: null, project_id: null }, chat_messages: { attachments: null, provenance: null, rating: null } },
  handle: ({ req, res, url, raw, json }) => {
    const m = url.pathname.match(/^\/storage\/v1\/object\/(sign\/)?create-attachments\/(.+)$/);
    if (!m || req.method === "OPTIONS") return false;
    const path = decodeURIComponent(m[2]);
    if (m[1] && req.method === "POST") return json(200, { signedURL: `/object/sign/create-attachments/${path}?token=t` }), true;
    if (req.method === "POST") { files.set(path, raw); return json(200, { Key: path }), true; }
    res.writeHead(200, { "Content-Type": "image/jpeg" });
    res.end(files.get(path));
    return true;
  },
});

try {
  app.setFlags({ "help-desk": "everyone", "business-profile": "everyone", "admin-dashboard": "staff", "content-check": "everyone" });
  const origin = await app.start("staff"), owned = await app.start("owner");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label;
    console.log(`\n== ${tag}: «Πρόβλημα;» ==`);
    for (const k of Object.keys(store)) store[k].length = 0;
    for (const l of [app.model, app.ledger.reserved, app.ledger.settled]) l.length = 0;
    store.business_profiles.push({ user_id: MOCK_USER.id, profile: { name: "Φούρνος" }, card_slug: "fournos", card_published: true });
    store.chat_conversations.push({ id: CHAT, user_id: MOCK_USER.id, title: "Ωράριο", created_at: at, updated_at: at });
    store.chat_messages.push({ id: "66666666-6666-4666-8666-666666666666", conversation_id: CHAT, user_id: MOCK_USER.id, role: "user", content: "Τι ώρα ανοίγω;", created_at: at }, { id: ANSWER, conversation_id: CHAT, user_id: MOCK_USER.id, role: "assistant", content: "Ανοίγεις στις έξι.", rating: null, created_at: "2027-01-01T08:00:05Z" });
    const p = await app.open(origin, device), { page } = p;
    await page.goto(`${origin}/dashboard/settings?x=secret`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Μενού λογαριασμού" }));
    await p.press("problem");
    await p.press("report-send");
    check("too few words: it asks for more and sends nothing", (await page.getByTestId("report-wrong").count()) === 1 && store.reports.length === 0);
    await page.getByTestId("report-words").fill("Πάτησα Λήψη PDF και δεν έγινε τίποτα.");
    await page.getByTestId("report-file").setInputFiles({ name: "shot.jpg", mimeType: "image/jpeg", buffer: SHOT });
    await page.getByTestId("report-picture").waitFor({ timeout: 10_000 });
    check("the whole dialog is on the screen", await page.getByTestId("report-problem").evaluate((e) => { const b = e.getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight; }));
    await p.shot(`reports-${tag}-problem`);
    await p.press("report-send");
    await until(() => store.reports.length === 1);
    const kept = store.reports[0];
    check("kept with the page and not with what stood after it", kept?.kind === "problem" && kept.page === "/dashboard/settings" && kept.user_id === MOCK_USER.id && /Λήψη PDF/.test(kept.body), kept);
    const file = files.get(kept.picture), from = file ? file.indexOf(Buffer.from([0xff, 0xd8, 0xff])) : -1, size = from >= 0 ? await sharp(file.subarray(from)).metadata() : null;
    check("the screenshot is smaller and drawn again: nothing that was hidden in it came along", size?.width === 1600 && !file.includes("SECRET-PLACE"), size);

    console.log(`\n== ${tag}: an answer that was no good ==`);
    await page.goto(`${origin}/dashboard/chat?c=${CHAT}`, { waitUntil: "networkidle" });
    await p.press("answer-bad");
    await page.getByTestId("report-answer").waitFor({ timeout: 10_000 });
    check("the thumb is kept before anything is asked", Boolean(await until(() => store.chat_messages[1].rating === -1)));
    check("leave to read it starts empty", !(await page.getByTestId("report-answer-read").isChecked()));
    await page.getByTestId("report-answer-words").fill("Ανοίγω στις επτά");
    await p.shot(`reports-${tag}-answer`);
    await p.press("report-answer-send");
    await until(() => store.reports.length === 2);
    check("without leave, only the words: not the answer", store.reports[1]?.kind === "answer" && store.reports[1].quoted === "" && store.reports[1].body === "Ανοίγω στις επτά", store.reports[1]);
    await p.press("answer-bad");
    await p.press("answer-bad");
    await page.getByTestId("report-answer-words").fill("Λάθος ώρα");
    await p.press("report-answer-read");
    await p.press("report-answer-send");
    await until(() => store.reports.length === 3);
    check("with leave, this one answer", store.reports[2]?.quoted === "Ανοίγεις στις έξι.", store.reports[2]);
    check("no model was asked and nothing was paid", app.model.length === 0 && app.ledger.settled.length === 0);

    console.log(`\n== ${tag}: a visitor reports a card ==`);
    const guest = await page.context().browser().newContext({ viewport: device.viewport, hasTouch: device.touch, isMobile: device.touch, locale: "el-GR" });
    await guest.addCookies([{ name: "NEXT_LOCALE", value: "el", url: origin }]);
    const visitor = await guest.newPage();
    await visitor.goto(`${origin}/b/fournos`, { waitUntil: "networkidle" });
    await visitor.getByTestId("report-link").click();
    await visitor.waitForURL(/\/report\?about=/, { timeout: 15_000 });
    check("the card says where, and its address is already there", (await visitor.getByTestId("report-address").inputValue()) === `${origin}/b/fournos`);
    const say = async (code) => { await visitor.getByTestId("report-send").click(); return (await until(async () => (await visitor.getByTestId("report-wrong").count()) === 1 && visitor.getByTestId("report-wrong").innerText())) ?? code; };
    const first = await say();
    await visitor.getByTestId("report-reason-copied").click();
    const second = await say();
    await visitor.getByTestId("report-words").fill("Το λογότυπο είναι δικό μου και δεν έδωσα άδεια.");
    const third = await say();
    await visitor.getByTestId("report-email").fill("maria@example.com");
    const fourth = await say();
    check("what is missing is asked for one at a time, and what was written stays", new Set([first, second, third, fourth]).size === 4 && (await visitor.getByTestId("report-words").inputValue()).startsWith("Το λογότυπο") && store.reports.length === 3, [first, second, third, fourth]);
    if (process.env.SHOT_DIR) await visitor.screenshot({ path: `${process.env.SHOT_DIR}/reports-${tag}-form.png`, fullPage: true });
    await visitor.getByTestId("report-good-faith").check();
    await visitor.getByTestId("report-send").click();
    await visitor.getByTestId("report-sent").waitFor({ timeout: 10_000 });
    const about = store.reports[3];
    check("kept: which page, why, and an address for the answer, with no account", about?.kind === "content" && about.page === `${origin}/b/fournos` && about.reason === "copied" && about.email === "maria@example.com" && about.user_id === null, about);
    const post = (o) => fetch(`${origin}/api/reports/content`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ address: `${origin}/b/fournos`, reason: "child", body: "Κάτι πολύ σοβαρό εδώ.", goodFaith: true, ...o }) }).then(async (r) => `${r.status} ${(await r.json()).code ?? "ok"}`);
    check("harm to a child needs no name; somebody else's site is not ours; another site's form is refused", (await post({})) === "200 ok" && (await post({ address: "https://example.com/x" })) === "400 not_ours" && (await fetch(`${origin}/api/reports/content`, { method: "POST", headers: { "Content-Type": "text/plain" }, body: "{}" })).status === 415);
    check("as wide as the screen", (await visitor.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);
    await guest.close();

    console.log(`\n== ${tag}: what is not made ==`);
    await page.goto(`${origin}/dashboard/images`, { waitUntil: "networkidle" });
    for (let i = 1; i <= 3; i++) {
      await p.say("Ο Μίκυ Μάους με ποδιά φούρναρη");
      await until(() => store.content_refusals.length === i, 20_000);
    }
    await until(async () => (await page.getByText("Δεν χρεώθηκες τίποτα.").count()) >= 3);
    check("refused with its reason, and that it cost nothing", (await page.getByText("ανήκει σε άλλον").count()) >= 3);
    check("nothing was held, nothing was drawn, and the check itself was not charged", app.ledger.reserved.length === 0 && app.model.length === 3 && app.model.every(judged) && app.ledger.settled.every((s) => Number(s.p_credits_to_charge) === 0) && store.generated_images.length === 0, [app.ledger.reserved.length, app.model.length, app.ledger.settled.map((s) => s.p_credits_to_charge)]);
    check("who, where and for what is kept, and not the words", store.content_refusals.every((r) => r.tool === "image" && r.reason === "copied") && !JSON.stringify(store.content_refusals).includes("Μίκυ"), store.content_refusals);
    await p.shot(`reports-${tag}-refused`);
    await p.say("Λογότυπο για φούρνο, ένα στάχυ");
    check("an ordinary one goes on", Boolean(await until(() => app.ledger.reserved.length > 0, 20_000)) && app.model.filter(judged).length === 4);

    console.log(`\n== ${tag}: the owner reads and answers ==`);
    const o = await app.open(owned, device);
    await o.page.goto(`${owned}/dashboard/admin`, { waitUntil: "networkidle" });
    await o.press(o.page.getByRole("button", { name: "Αναφορές" }));
    await o.page.getByTestId("admin-report").first().waitFor({ timeout: 15_000 });
    const rows = await o.page.getByTestId("admin-report").allInnerTexts();
    check("all five, what cannot wait first", rows.length === 5 && /Κάτι πολύ σοβαρό/.test(rows[0]) && /Λήψη PDF/.test(rows[1]), rows.map((r) => r.slice(0, 60)));
    check("the list is as wide as the screen", (await o.sideways()) <= 0);
    check("who asked again and again is there, with for what", /άλλου 3/.test(await o.page.getByTestId("admin-often").innerText()), await o.page.getByTestId("admin-often").innerText());
    check("whose each is, and the one answer that may be read", rows[1].includes(MOCK_USER.email) && rows.some((r) => r.includes("maria@example.com")) && (await o.page.getByTestId("admin-report").locator("details").count()) === 1);
    await o.press(o.page.getByTestId("admin-report").nth(1).getByTestId("admin-report-open"));
    await o.page.getByTestId("admin-report-reply").fill("Το διορθώσαμε. Δοκίμασε ξανά.");
    await o.shot(`reports-${tag}-owner`);
    await o.press("admin-report-close");
    await until(() => store.reports[0].closed_at);
    check("the answer is kept, it is closed, and it is in the person's bell", store.reports[0].reply === "Το διορθώσαμε. Δοκίμασε ξανά." && Boolean(store.reports[0].closed_at) && store.user_notifications.at(-1)?.body === "Το διορθώσαμε. Δοκίμασε ξανά.", store.user_notifications);
    check("it says that no mail went out, because here none can", /Email δεν έφυγε/.test(await o.page.getByTestId("admin-report-went").innerText()), await o.page.getByTestId("admin-report-went").innerText());
    check("looked at and answered, both written down", ["view_reported_content", "answer_report"].every((a) => store.admin_audit_log.some((r) => r.action === a)));
    const stranger = await page.evaluate(() => Promise.all([fetch("/api/admin/reports").then((r) => r.status), fetch("/api/admin/reports", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: "{}" }).then((r) => r.status)]));
    check("nobody but the owner reads or answers", stranger.join() === "404,404", stranger);
    check("no error on any page", p.errors.length === 0 && o.errors.length === 0, [p.errors, o.errors]);
    await p.context.close();
    await o.context.close();
  }

  console.log("\n== with the switch closed ==");
  app.setFlags({ "help-desk": "off", "business-profile": "everyone" });
  const shut = await app.start("staff"), q = await app.open(shut, DESKTOP);
  await q.page.goto(`${shut}/dashboard/settings`, { waitUntil: "networkidle" });
  await q.press(q.page.getByRole("button", { name: "Μενού λογαριασμού" }));
  const none = await q.page.getByTestId("problem").count();
  await q.page.goto(`${shut}/b/fournos`, { waitUntil: "networkidle" });
  check("no button, no link, no form", none === 0 && (await q.page.getByTestId("report-link").count()) === 0 && (await q.page.goto(`${shut}/report`)).status() === 404 && (await q.page.evaluate(() => fetch("/api/reports", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "problem", body: "x".repeat(20) }) }).then((r) => r.status))) === 404);
} catch (err) {
  check("the walk reached its end", false, String(err?.stack ?? err).slice(0, 1500));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
