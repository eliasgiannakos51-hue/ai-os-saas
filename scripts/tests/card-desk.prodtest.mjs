/*
 * THE CARD TAKES BOOKINGS AND ANSWERS, IN THE BUILT APP (docs/MASTER.md, Part 18 §5.2 and §4.10; the
 * switch "card-desk").
 *
 * Run: node scripts/tests/card-desk.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/card-desk.prodtest.mjs
 *
 * On a computer and on a phone, with two people in it: an owner who turns both on, and a customer with
 * no account, in another browser. The customer asks (one thing the shop wrote, one it did not) and
 * asks to come; a closed day is refused on the spot; the owner says yes from «Περιμένουν το ναι σου» and
 * the customer's own page says so; the question that was not written becomes one to answer. With no
 * credits the customer is only told to ask the shop. With the switch closed the card is as it was.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const WORDS = JSON.parse(readFileSync("messages/el.json", "utf8")), T = WORDS.cardDesk;
const ME = MOCK_USER.id, day = [{ from: "12:00", to: "23:30" }];
// Open every day but the weekday of the day after tomorrow, so that a closed day is always near.
const at = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10), weekday = (d) => (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
const TOMORROW = at(1), CLOSED = at(2), GONE = at(-100);
const PROFILE = { name: "Ταβέρνα η Γωνιά", kind: "Ταβέρνα", phone: "2310 555 123", email: "taverna@example.com", address: "Κύπρου 12, Θεσσαλονίκη", timezone: "Europe/Athens", currency: "EUR", hours: Array.from({ length: 7 }, (_, i) => (i === weekday(CLOSED) ? [] : day)), products: [{ id: "a", name: "Μουσακάς", price: 9.5, note: "" }], faq: [{ q: "Έχετε πάρκινγκ;", a: "Ναι, πίσω." }], colours: ["#b5622b"], tone: "φιλικά και ΜΥΣΤΙΚΑ" };
const fresh = () => ({
  business_profiles: [{ user_id: ME, profile: PROFILE, card_slug: "taverna-gonia", card_published: true, desk: {} }],
  business_bookings: [{ id: "a0000000-0000-4000-8000-000000000099", user_id: ME, token: "z".repeat(32), name: "Παλιός", contact: "6970000000", day: GONE, hour: "", people: null, note: "", language: "el", status: "yes", reply: "", created_at: `${GONE}T10:00:00Z`, answered_at: null }],
  business_unanswered: [], user_notifications: [], user_websites: [], chat_memory: [], billing_problems: [], automation_runs: [], automation_flows: [], generated_posts: [], client_comments: [], client_links: [], user_documents: [], ai_presentations: [],
});
const store = fresh(), asked = [];
let wall = false;
const answer = (body) => {
  const last = body.messages?.at(-1)?.content, words = typeof last === "string" ? last : (last ?? []).map((b) => b.text ?? "").join(" ");
  asked.push({ system: JSON.stringify(body.system ?? ""), words, turns: body.messages?.length ?? 0, model: body.model });
  return { text: /γλουτένη/.test(words) ? "NOT_WRITTEN" : /Σάββατο/.test(words) ? "Ναι, 12:00 με 23:30." : "Ο **μουσακάς** κάνει 9,50 €. Δες https://evil.example/menu" };
};
const app = await startStage({
  store, answer,
  handle: ({ url, json }) => (url.pathname.startsWith("/auth/v1/admin/users/") ? (json(200, { ...MOCK_USER, user_metadata: { ...MOCK_USER.user_metadata, preferred_locale: "el" } }), true) : false),
  rpc: { reserve_credits: (a) => { if (wall) return [{ reservation_id: null, available: 0 }]; app.ledger.reserved.push(a); return [{ reservation_id: `r${app.ledger.reserved.length}`, available: 3000 }]; } },
  defaults: { business_bookings: { status: "waiting", reply: "", answered_at: null, note: "", hour: "", people: null, language: "" } },
});

try {
  app.setFlags({ "business-profile": "staff", "card-desk": "staff", "waiting-list": "staff", morning: "staff" });
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p, c = await app.open(origin, device), { page: guest } = c;
    Object.assign(store, fresh()); asked.length = 0; wall = false;
    // The customer has no account.
    await c.context.clearCookies();
    await c.context.addCookies([{ name: "NEXT_LOCALE", value: "el", url: origin }]);
    const card = `${origin}/b/taverna-gonia`;

    console.log(`\n== ${tag}: off until its owner turns it on ==`);
    await guest.goto(card, { waitUntil: "networkidle" });
    check("a card with nothing turned on is as it was", (await guest.getByTestId("business-card").count()) === 1 && (await guest.locator("#desk").count()) === 0);
    await page.goto(`${origin}/dashboard/my-business`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    await page.getByTestId("desk-bookings").waitFor({ timeout: 15_000 });
    check("both off on the owner's page too, and a request of a hundred days ago has been taken away", !(await page.getByTestId("desk-bookings").isChecked()) && !(await page.getByTestId("desk-answers").isChecked()) && store.business_bookings.length === 0);
    await p.press("desk-bookings");
    await until(() => store.business_profiles[0].desk.bookings === true, 8_000);
    await p.press("desk-answers");
    check("turned on, and what an answer costs its owner is said", Boolean(await until(() => store.business_profiles[0].desk.answers === true, 8_000)) && /\d+ credits/.test(await page.getByTestId("desk-price").innerText()), store.business_profiles[0].desk);

    console.log(`\n== ${tag}: a customer asks ==`);
    await guest.goto(card, { waitUntil: "networkidle" });
    await c.press(guest.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    check("it says that a machine answers, from what the shop wrote", (await guest.getByTestId("card-ask").innerText()).includes(T.card.askWhy));
    await guest.getByTestId("card-question").fill("Πόσο κάνει ο μουσακάς;");
    await c.press("card-ask-send");
    const said = guest.getByTestId("card-said");
    await said.first().waitFor({ timeout: 20_000 });
    check("the price the shop wrote, in plain words, with no address it did not write", /Ο μουσακάς κάνει 9,50 €/.test(await said.first().innerText()) && !/evil|\*|Δες/.test(await said.first().innerText()), await said.first().innerText());
    const ink = await said.first().locator("p").nth(1).evaluate((e) => { const lum = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number).reduce((n, v, i) => n + [0.2126, 0.7152, 0.0722][i] * v, 0); let b = e; while (b && /rgba\(0, 0, 0, 0\)|transparent/.test(getComputedStyle(b).backgroundColor)) b = b.parentElement; return { text: lum(getComputedStyle(e).color), ground: lum(getComputedStyle(b).backgroundColor) }; });
    check("the answer can be read: dark on light", ink.text < 100 && ink.ground > 200, ink);
    check("the model had the facts and not how the shop speaks to its tools; its owner paid", asked[0].system.includes("Μουσακάς — 9.50 EUR") && !asked[0].system.includes("ΜΥΣΤΙΚΑ") && app.ledger.settled.at(-1)?.p_user_id === ME, asked[0]?.system?.slice(0, 200));
    await guest.getByTestId("card-question").fill("Και το Σάββατο;");
    await c.press("card-ask-send");
    await until(async () => (await said.count()) === 2, 20_000);
    check("the next one is understood by the one before it", asked.at(-1).turns === 3, asked.at(-1));
    await guest.getByTestId("card-question").fill("Έχετε ψωμί χωρίς γλουτένη;");
    await c.press("card-ask-send");
    await until(async () => (await said.count()) === 3, 20_000);
    check("what is not written is said to be so, with the phone, and kept for its owner", (await said.nth(2).innerText()).includes(T.card.unknown) && /2310 555 123/.test(await said.nth(2).innerText()) && store.business_unanswered.length === 1 && store.business_unanswered[0].question === "Έχετε ψωμί χωρίς γλουτένη;", store.business_unanswered);
    await guest.getByTestId("card-ask").evaluate((e) => e.scrollIntoView({ block: "start" }));
    await c.shot(`desk-${tag}-ask`);
    wall = true;
    await guest.getByTestId("card-question").fill("Τι ώρα ανοίγετε;");
    await c.press("card-ask-send");
    const told = guest.getByTestId("card-ask").getByRole("alert");
    await told.waitFor({ timeout: 20_000 });
    check("with no credits left the customer is only told to ask the shop", (await told.innerText()).includes(T.card.askShop) && !/credit/i.test(await told.innerText()), await told.innerText());
    wall = false;

    console.log(`\n== ${tag}: and asks to come ==`);
    await guest.getByTestId("card-day").fill(CLOSED);
    check("on a day it is closed there is nothing to press", (await guest.getByTestId("card-hour").innerText()).includes(T.card.closedDay) && (await guest.getByTestId("card-book-send").isDisabled()));
    await guest.getByTestId("card-day").fill(TOMORROW);
    await guest.getByTestId("card-hour").selectOption("20:30");
    await guest.getByTestId("card-people").fill("4");
    await guest.getByTestId("card-name").fill("Μαρία");
    await guest.getByTestId("card-contact").fill("δεν έχω");
    await guest.getByTestId("card-note").fill("Δίπλα στο παράθυρο");
    await c.press("card-book-send");
    await guest.getByTestId("card-wrong").waitFor({ timeout: 10_000 });
    check("with no way to answer it says so, and what was written is still there", (await guest.getByTestId("card-wrong").innerText()).includes(T.card.wrong.contact) && (await guest.getByTestId("card-name").inputValue()) === "Μαρία" && store.business_bookings.length === 0);
    await guest.getByTestId("card-contact").fill("697 123 4567");
    await guest.getByTestId("card-book").evaluate((e) => e.scrollIntoView({ block: "start" }));
    await c.shot(`desk-${tag}-book`);
    await c.press("card-book-send");
    await guest.waitForURL("**/b/taverna-gonia/r/*", { timeout: 20_000 });
    const state = guest.getByTestId("request-state");
    await state.waitFor({ timeout: 10_000 });
    check("the customer has a page of their own, and nothing is promised", (await state.getAttribute("data-status")) === "waiting" && (await state.innerText()) === T.request.state.waiting && /20:30/.test(await guest.getByTestId("request-when").innerText()));
    await c.shot(`desk-${tag}-waiting`);
    const row = store.business_bookings[0], bell = store.user_notifications[0];
    check("its owner hears of it at once", row?.people === 4 && row.status === "waiting" && bell?.title === T.bell.booking.replace("{who}", "Μαρία") && /20:30 · 4 άτομα · Δίπλα στο παράθυρο/.test(bell.body), bell);

    console.log(`\n== ${tag}: its owner answers ==`);
    await page.goto(`${origin}/dashboard/waiting`, { waitUntil: "networkidle" });
    const item = page.locator('[data-testid="waiting-item"][data-kind="booking"]');
    check("it waits for a yes with the others: who, when, how many, how to reach them", /Μαρία/.test(await item.innerText()) && /20:30/.test(await item.innerText()) && /4 άτομα/.test(await item.innerText()) && /697 123 4567/.test(await item.innerText()), await item.innerText());
    await p.shot(`desk-${tag}-owner-waiting`);
    await p.press(item.getByTestId("waiting-yes"));
    await until(() => store.business_bookings[0].status === "yes", 8_000);
    await guest.reload({ waitUntil: "networkidle" });
    check("the customer's page says so", (await state.getAttribute("data-status")) === "yes" && (await state.innerText()) === T.request.state.yes);
    await page.goto(`${origin}/dashboard/my-business#desk`, { waitUntil: "networkidle" });
    await page.getByTestId("desk-list").waitFor({ timeout: 15_000 });
    check("on the owner's page it is answered, and no mail is said to have gone", (await page.getByTestId("desk-booking").getAttribute("data-status")) === "yes" && /697 123 4567/.test(await page.getByTestId("desk-booking").innerText()));
    await p.press(page.getByTestId("desk-unknown").getByTestId("desk-write"));
    await until(() => store.business_profiles[0].profile.faq?.length === 2 || store.business_unanswered.length === 0, 8_000);
    check("the question nobody had answered is now one to write, and leaves the list", Boolean(await until(() => store.business_unanswered.length === 0, 8_000)) && (await page.getByTestId("business-faq-part").locator("input").last().inputValue()) === "Έχετε ψωμί χωρίς γλουτένη;");
    await page.getByTestId("business-desk-part").evaluate((e) => e.scrollIntoView({ block: "start" }));
    await p.shot(`desk-${tag}-owner`);
    const note = await page.evaluate((zone) => fetch(`/api/morning?show=1&locale=el&timezone=${zone}`).then((r) => r.json()), "Europe/Athens");
    check("nobody comes today, so the morning note has nothing of it", note.ok === true && !note.lines.some((l) => /Μαρία/.test(l.text)), note);
    store.business_bookings[0].day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Athens" }).format(new Date());
    const then = await page.evaluate((zone) => fetch(`/api/morning?show=1&locale=el&timezone=${zone}`).then((r) => r.json()), "Europe/Athens");
    check("on its day the morning note says who comes and when", then.lines.some((l) => l.text === "20:30: Έρχεται: Μαρία (4)"), then);
    check("nothing stands past the edge, and no error, on either side", (await p.sideways()) <= 1 && (await c.sideways()) <= 1 && p.errors.length === 0 && c.errors.length === 0, [p.errors, c.errors]);

    console.log(`\n== ${tag}: and the switch closed ==`);
    app.setFlags({ "business-profile": "staff", "card-desk": "off" });
    const post = (path, body) => guest.evaluate(([u, b]) => fetch(u, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) }).then((r) => r.status), [path, body]);
    const shut = [await post("/api/business/desk/ask", { slug: "taverna-gonia", question: "Τι ώρα;" }), await post("/api/business/desk/book", { slug: "taverna-gonia", name: "α" })];
    await guest.goto(card, { waitUntil: "networkidle" });
    check("the card is as it was, and neither address answers", (await guest.getByTestId("business-card").count()) === 1 && (await guest.locator("#desk").count()) === 0 && shut.every((s) => s === 404), shut);
    app.setFlags({ "business-profile": "staff", "card-desk": "staff", "waiting-list": "staff", morning: "staff" });
    await p.context.close(); await c.context.close();
  }
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
