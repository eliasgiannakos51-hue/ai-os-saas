/*
 * A LINK FOR THE CUSTOMER, IN THE BUILT APP
 * (docs/MASTER.md, Part 18 §5.9, the switch "client-link").
 *
 * Run: node scripts/tests/client-link.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/client-link.prodtest.mjs
 *
 * On a computer and on a phone: an owner makes the link of a document; somebody with no account opens
 * it, finds nothing of the account in it, writes on a part and on the whole, and approves; the bell
 * rings; the comment becomes a change of that part alone with one press, and the approval is asked
 * for again; a presentation, posts and a picture open too; taken back, the address is a 404; and
 * with the switch closed there is neither button nor page.
 */
import { DESKTOP, PHONE, MOCK_USER, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const DOC = "66666666-6666-4666-8666-666666666666", DECK = "77777777-7777-4777-8777-777777777777", POSTS = "88888888-8888-4888-8888-888888888888", IMAGE = "99999999-9999-4999-8999-999999999999";
const at = "2026-12-21T10:00:00Z", FILE = `${MOCK_USER.id}/foto.png`, ART = `${MOCK_USER.id}/${IMAGE}/1.png`;
const HTML = `<p>Προς: κα Ελένη</p><h1>Τιμή</h1><p>Μπουφές 2.400 €</p><img data-file="${FILE}" src="/api/documents/image?path=${encodeURIComponent(FILE)}" alt="Ο μπουφές"><h1>Όροι</h1><p>Προκαταβολή 30%</p>`;
const fresh = () => ({
  client_links: [], client_comments: [], user_notifications: [], work_versions: [],
  business_profiles: [{ user_id: MOCK_USER.id, profile: { name: "Φούρνος της Γειτονιάς", colours: ["#1d4ed8"], tone: "σαν γείτονας" }, card_slug: null, card_published: false }],
  user_documents: [{ id: DOC, user_id: MOCK_USER.id, title: "Προσφορά catering", content: { html: HTML }, created_at: at, updated_at: at }],
  ai_presentations: [{ id: DECK, user_id: MOCK_USER.id, title: "Ανοίγουμε", description: "", slide_count: 2, slides: { version: 1, title: "Ανοίγουμε", locale: "el", imageSource: "own", theme: "plain", slides: [{ layout: "title", title: "Ανοίγουμε", bullets: [], notes: "ΜΥΣΤΙΚΗ ΣΗΜΕΙΩΣΗ", imageQuery: null, image: null }, { layout: "bullets", title: "Τι φέρνουμε", bullets: ["Ψωμί", "Καφές"], notes: "", imageQuery: null, image: null }] }, image_source: "own", source: "generated", error: null, credits_charged: 4, locale: "el", created_at: at, updated_at: at }],
  generated_posts: [{ id: POSTS, user_id: MOCK_USER.id, description: "ΜΥΣΤΙΚΗ ΠΕΡΙΓΡΑΦΗ", platforms: ["instagram", "facebook"], posts: { version: 1, locale: "el", posts: [{ platform: "instagram", text: "Ζεστό ψωμί κάθε πρωί", hashtags: ["#φούρνος"] }, { platform: "facebook", text: "Ελάτε από νωρίς", hashtags: [] }] }, status: "done", error: null, credits_charged: 3, created_at: at }],
  generated_images: [{ id: IMAGE, user_id: MOCK_USER.id, prompt: "ΜΥΣΤΙΚΗ ΠΕΡΙΓΡΑΦΗ εικόνας", aspect: "square", variants: [{ index: 0, path: ART, mime: "image/png", fullPath: null, previous: [] }], credits_charged: 2, status: "done", created_at: at }],
});
const store = fresh();
const app = await startStage({
  store,
  defaults: { client_links: { approved_at: null, approved_by: "", approved_mark: "" }, client_comments: { done_at: null } },
  handle: ({ req, res, url, raw, json }) => {
    if (url.pathname === "/storage/v1/object/sign/ai-images" && req.method === "POST") return json(200, JSON.parse(raw.toString()).paths.map((path) => ({ path, signedURL: `/object/sign/ai-images/${path}?token=t`, error: null }))), true;
    if (!/^\/storage\/v1\/object\//.test(url.pathname) || req.method !== "GET") return false;
    if (!decodeURIComponent(url.pathname).endsWith(FILE) && !decodeURIComponent(url.pathname).endsWith(ART)) return json(404, { message: "not found" }), true;
    res.writeHead(200, { "Content-Type": "image/png" });
    res.end(PNG);
    return true;
  },
  answer: (body) => (JSON.stringify(body.messages).includes("Rewrite ONLY blocks") ? { tool: "write_document", input: { title: "x", blocks: [{ kind: "heading", level: 1, text: "Τιμή" }, { kind: "paragraph", text: "Μπουφές 2.100 €" }] } } : { text: "OK" }),
});
const html = () => String(store.user_documents[0].content.html);

try {
  app.setFlags({ "client-link": "staff", "business-profile": "staff" });
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label;
    console.log(`\n== ${tag}: its owner makes it ==`);
    for (const [k, rows] of Object.entries(fresh())) store[k].splice(0, store[k].length, ...rows);
    app.model.length = 0;
    const p = await app.open(origin, device), { page } = p;
    await page.goto(`${origin}/dashboard/documents?record=${DOC}`, { waitUntil: "networkidle" });
    await p.press("client-link");
    await p.press("client-link-make");
    const address = page.locator('[data-testid="client-link-url"]:visible');
    await address.waitFor({ timeout: 15_000 });
    const url = (await address.innerText()).trim(), token = url.split("/c/")[1];
    check("an address nobody can guess", /^[A-Za-z0-9_-]{32}$/.test(token ?? "") && url.startsWith(`${origin}/c/`) && store.client_links.length === 1, url);
    await p.shot(`client-${tag}-made`);

    console.log(`\n== ${tag}: a customer, with no account ==`);
    const guest = await page.context().browser().newContext({ viewport: device.viewport, hasTouch: device.touch, isMobile: device.touch, locale: "el-GR" });
    await guest.addCookies([{ name: "NEXT_LOCALE", value: "el", url: origin }]);
    const visitor = await guest.newPage(), errors = [];
    visitor.on("pageerror", (e) => errors.push(String(e?.message ?? e)));
    const visit = (to) => visitor.goto(to, { waitUntil: "networkidle" });
    const opened = await visit(url), body = visitor.getByTestId("client-page");
    check("it opens: the business, the title, its parts", opened.status() === 200 && /Φούρνος της Γειτονιάς/.test(await body.innerText()) && (await visitor.locator("h1").first().innerText()) === "Προσφορά catering" && (await visitor.getByTestId("client-part").count()) === 3, await body.innerText());
    check("a picture of the document is seen, by an address that says nothing", (await visitor.locator(".client-words img").evaluate((i) => i.complete && i.naturalWidth > 0)) && (await visitor.locator(".client-words img").getAttribute("src")) === `/c/${token}/picture?part=3`, await visitor.locator(".client-words img").getAttribute("src"));
    const source = await visitor.content(), leaks = [MOCK_USER.id, MOCK_USER.email, "user_id", "σαν γείτονας", "foto.png", DOC].filter((w) => source.includes(w));
    check("nothing of the account is in it", leaks.length === 0, leaks);
    check("no search engine is let in", /noindex/.test(await visitor.locator('meta[name="robots"]').getAttribute("content")));
    check("light, and as wide as the screen", (await body.evaluate((e) => getComputedStyle(e).backgroundColor)) === "rgb(255, 255, 255)" && (await visitor.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);
    const small = await visitor.locator("main button:visible, main a:visible").evaluateAll((all) => all.filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.textContent));
    check("everything that is pressed is large enough for a finger", small.length === 0, small);
    const part = visitor.getByTestId("client-part").nth(1);
    await part.getByTestId("client-write").click();
    await visitor.getByTestId("client-words").fill("Πιο φθηνό γίνεται;");
    await visitor.getByTestId("client-send").click();
    check("with no name it asks for one, and keeps the words", (await visitor.getByTestId("client-wrong").innerText()).includes("όνομ") && (await visitor.getByTestId("client-words").inputValue()) === "Πιο φθηνό γίνεται;" && store.client_comments.length === 0);
    await visitor.getByTestId("client-name").fill("Ελένη");
    if (process.env.SHOT_DIR) await visitor.screenshot({ path: `${process.env.SHOT_DIR}/client-${tag}-writes.png`, fullPage: true });
    await visitor.getByTestId("client-send").click();
    await part.getByTestId("client-comment").waitFor({ timeout: 10_000 });
    check("the comment stands under that part, and is kept with its name", store.client_comments.length === 1 && store.client_comments[0].part === "1" && store.client_comments[0].part_name === "Τιμή" && store.client_comments[0].author === "Ελένη", store.client_comments);
    check("the owner's bell rings, in the owner's language, and leads to the document", store.user_notifications.length === 1 && store.user_notifications[0].title.includes("Ελένη") && store.user_notifications[0].url === `/dashboard/documents?record=${DOC}`, store.user_notifications);
    check("no model was asked and nothing was paid", app.model.length === 0);
    await visitor.getByTestId("client-approve").click();
    check("the name is remembered", (await visitor.getByTestId("client-name").inputValue()) === "Ελένη");
    await visitor.getByTestId("client-send").click();
    await visitor.getByTestId("client-approved").waitFor({ timeout: 10_000 });
    check("approved, with who and when", /Ελένη/.test(await visitor.getByTestId("client-approved").innerText()) && store.client_links[0].approved_by === "Ελένη" && store.user_notifications.length === 2);
    const bad = (o) => fetch(`${origin}/api/client-links/public`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, what: "comment", author: "x", body: "y", part: "", ...o }) }).then(async (r) => `${r.status} ${(await r.json()).code ?? "ok"}`);
    check("what it refuses", (await bad({ part: "99" })) === "400 bad_part" && (await bad({ token: "x".repeat(32) })) === "404 not_found" && (await bad({ what: "approve", mark: "old" })) === "409 changed" && (await bad({ website: "spam" })) === "200 ok" && store.client_comments.length === 1);
    const no = async (to) => (await fetch(to)).status;
    check("only its own pictures, by their place", (await no(`${origin}/c/${token}/picture?part=3`)) === 200 && (await no(`${origin}/c/${token}/picture?part=0`)) === 404 && (await no(`${origin}/c/${token}/picture?part=..%2Fx`)) === 404);

    console.log(`\n== ${tag}: the comment becomes a change ==`);
    await page.goto(`${origin}/dashboard/documents?record=${DOC}`, { waitUntil: "networkidle" });
    const button = page.locator('[data-testid="client-link"]:visible').first();
    check("the bar says that one waits", Boolean(await until(async () => (await button.getAttribute("data-waiting")) === "1")));
    await p.press("client-link");
    const comment = page.locator('[data-testid="client-link-comment"]:visible').first();
    await comment.waitFor({ timeout: 10_000 });
    const words = await comment.innerText();
    check("who, on what, and every word", /Ελένη/.test(words) && /Τιμή/.test(words) && /Πιο φθηνό γίνεται;/.test(words) && (await page.locator('[data-testid="client-link-approved"]:visible').count()) === 1, words);
    check("its price is on the button", /\d/.test(await page.locator('[data-testid="client-link-use"]:visible').innerText()), await page.locator('[data-testid="client-link-use"]:visible').innerText());
    check("the panel is whole on the screen", await page.locator('[data-testid="client-link-panel"]:visible').evaluate((e) => { const b = e.getBoundingClientRect(); return b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight; }));
    await p.shot(`client-${tag}-comment`);
    const paid = app.ledger.settled.length;
    await p.press("client-link-use");
    check("one press changes that part and no other", Boolean(await until(() => /2\.100 €/.test(html()), 20_000)) && /Προς: κα Ελένη/.test(html()) && /Προκαταβολή 30%/.test(html()) && app.ledger.settled.length === paid + 1, html());
    check("the model was given the customer's words", JSON.stringify(app.model.at(-1).messages).includes("Πιο φθηνό γίνεται;"));
    check("and the comment is ticked", Boolean(await until(() => store.client_comments[0].done_at)));
    await visit(url);
    check("the customer sees the change, the comment done, and is asked to approve again", /2\.100 €/.test(await body.innerText()) && /έγινε/.test(await visitor.getByTestId("client-comment").innerText()) && (await visitor.getByTestId("client-approve").count()) === 1, await body.innerText());

    console.log(`\n== ${tag}: a presentation, posts, a picture ==`);
    for (const [kind, id, home, parts] of [["slides", DECK, "presentations", 2], ["posts", POSTS, "posts", 2], ["image", IMAGE, "images", 1]]) {
      await page.goto(`${origin}/dashboard/${home}?record=${id}`, { waitUntil: "networkidle" });
      await p.press("client-link");
      await p.press("client-link-make");
      await address.waitFor({ timeout: 15_000 });
      await visit((await address.innerText()).trim());
      const seen = await visitor.content(), told = ["ΜΥΣΤΙΚΗ", MOCK_USER.id, id].filter((w) => seen.includes(w));
      check(`${kind}: its parts are there, and nothing that was its owner's alone`, (await visitor.getByTestId("client-part").count()) === parts && told.length === 0 && (await visitor.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0, [await visitor.getByTestId("client-part").count(), told]);
      if (kind === "image") check("the picture is seen", await visitor.getByTestId("client-part").locator("img").evaluate((i) => i.complete && i.naturalWidth > 0));
      if (process.env.SHOT_DIR) await visitor.screenshot({ path: `${process.env.SHOT_DIR}/client-${tag}-${kind}.png`, fullPage: true });
    }

    console.log(`\n== ${tag}: taken back ==`);
    await page.goto(`${origin}/dashboard/documents?record=${DOC}`, { waitUntil: "networkidle" });
    await p.press("client-link");
    await p.press("client-link-remove");
    check("one press asks, and nothing is gone", store.client_links.some((l) => l.kind === "document"));
    await p.press("client-link-remove");
    await until(() => !store.client_links.some((l) => l.kind === "document"));
    check("two, and the address is a page that is not there", !store.client_links.some((l) => l.kind === "document") && (await visit(url)).status() === 404 && (await no(`${origin}/c/${token}/picture?part=3`)) === 404 && (await bad({})) === "404 not_found");
    check("no error on any page", p.errors.length === 0 && errors.length === 0, [p.errors, errors]);
    await guest.close();
    await p.context.close();
  }

  console.log("\n== with the switch closed ==");
  app.setFlags({ "client-link": "off" });
  const shut = await app.start("staff"), q = await app.open(shut, DESKTOP), left = store.client_links[0].token;
  await q.page.goto(`${shut}/dashboard/documents?record=${DOC}`, { waitUntil: "networkidle" });
  check("no button, and a link that was made answers 404", (await q.page.getByTestId("client-link").count()) === 0 && (await fetch(`${shut}/c/${left}`)).status === 404 && (await q.page.evaluate((id) => fetch(`/api/client-links?kind=document&id=${id}`).then((r) => r.status), DOC)) === 404);
} catch (err) {
  check("the walk reached its end", false, String(err?.stack ?? err).slice(0, 1500));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
