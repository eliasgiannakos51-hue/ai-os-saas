/*
 * THE SLIDES SCREEN THE OWNER APPROVED, IN THE BUILT APP
 * (docs/design/approved/12-Slides.png, the switch "slides-stage").
 *
 * Run: node scripts/tests/slides-stage.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/slides-stage.prodtest.mjs
 *
 * On a computer and on a phone: the slides at the side and one open; moved by
 * dragging and by the buttons, added, copied, taken out, taken back; the title
 * and the points typed over on the slide; every change read back from the
 * stored row; only the open slide changed by words, with what was done by hand
 * already in the account when the model is asked; presented with the arrows and
 * the notes in a second window; no word off the edge of a slide filled to its
 * limits; and the PowerPoint and the PDF carrying the same words and colours.
 */
import sharp from "sharp";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { DESKTOP, PHONE, MOCK_USER, scorer, startStage, until } from "./lib/stage-app.mjs";
import { loadTs } from "./load-ts.mjs";

const JSZip = createRequire(import.meta.url)("jszip");
const { extractPdfText } = await loadTs("src/lib/files/pdf.ts");
const { check, done } = scorer();
const ID = "00000001-0000-4000-8000-0000000000aa";
const PHOTO = `${MOCK_USER.id}/shop.png`;
// A shopfront somebody drew, not one pixel: this walk's photographs are on the
// public front page (scripts/generate-home-shots.mjs).
const PNG = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"><rect width="900" height="900" fill="#e9d9c3"/><rect y="700" width="900" height="200" fill="#c9b79f"/><rect x="110" y="200" width="680" height="520" fill="#f7efe2"/><rect x="110" y="200" width="680" height="110" fill="#b5622b"/><path d="M110 310h680l-20 60H130z" fill="#d98a4e"/><rect x="170" y="420" width="330" height="230" fill="#8a6a4d"/><rect x="190" y="440" width="290" height="190" fill="#f3d9a6"/><rect x="560" y="420" width="160" height="300" fill="#7c4a26"/><rect x="580" y="445" width="120" height="150" fill="#f3d9a6"/></svg>`)).png().toBuffer();
const long = (n, w) => Array.from({ length: Math.ceil(n / (w.length + 1)) }, () => w).join(" ").slice(0, n);
const deck = () => ({
  version: 1, title: "Δεύτερο κατάστημα", locale: "el", imageSource: "own", theme: "warm",
  slides: [
    { layout: "title", title: "Δεύτερο κατάστημα", bullets: ["Το σχέδιο για το 2027"], notes: "Καλωσόρισε.", imageQuery: null, image: null },
    { layout: "section", title: "Γιατί τώρα", bullets: [], notes: "", imageQuery: null, image: null },
    {
      layout: "chart", title: "Το πρώτο κατάστημα δεν χωράει άλλο", bullets: ["Ουρά κάθε πρωί πριν τις 8:00", "Παραγγελίες από τη διπλανή γειτονιά", "Ενοίκιο νέου χώρου: [ποσό]"], notes: "Ξεκίνα με την ουρά του πρωινού.", imageQuery: null, image: null,
      chart: { kind: "bar", title: "Πωλήσεις ανά τρίμηνο, 2026", points: [{ label: "Α΄", value: 4600 }, { label: "Β΄", value: 5800 }, { label: "Γ΄", value: 7100 }, { label: "Δ΄", value: 9400 }], gathered: false, source: { dataId: "d1", file: "πωλήσεις.xlsx", x: "Τρίμηνο", y: "Πωλήσεις", aggregation: "sum", rows: 48 } },
    },
    { layout: "bullets", title: "Ο χώρος", bullets: ["Γωνία", "80 τετραγωνικά"], notes: "", imageQuery: "shop", image: { kind: "own", path: PHOTO } },
    { layout: "bullets", title: long(90, "Επιχειρηματικότητα"), bullets: Array.from({ length: 6 }, () => long(140, "παραγγελίες γειτονιάς")), notes: "", imageQuery: null, image: null },
    { layout: "quote", title: "Μαρία, πελάτισσα", bullets: ["Θα ερχόμουν κάθε μέρα."], notes: "", imageQuery: null, image: null },
  ],
});
const store = { ai_presentations: [] };
const seed = () => {
  store.ai_presentations.splice(0, store.ai_presentations.length, { id: ID, user_id: MOCK_USER.id, title: "Δεύτερο κατάστημα", description: "", slide_count: 6, slides: deck(), image_source: "own", source: "generated", error: null, credits_charged: 4, locale: "el", created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
};
const kept = () => store.ai_presentations[0].slides;

// The person's own photo: signed by the page, fetched by the browser and by the exporters.
function photos({ req, res, url, json }) {
  if (url.pathname.includes("/object/sign/")) return json(200, [{ path: PHOTO, signedURL: `/object/sign/x/${PHOTO}?token=t`, error: null }]), true;
  if (url.pathname.startsWith("/storage/v1/object/") && req.method === "GET") { res.writeHead(200, { "Content-Type": "image/png" }); res.end(PNG); return true; }
  return false;
}

const app = await startStage({
  store,
  handle: (c) => (c.url.pathname.includes("/object/sign/") && c.req.method === "GET" ? (c.res.writeHead(200, { "Content-Type": "image/png" }), c.res.end(PNG), true) : photos(c)),
  answer: () => {
    // The model answers with the whole deck and touches every slide: only the chosen one may change.
    const d = kept();
    return { tool: "write_deck", input: { title: d.title, slides: d.slides.map((s, i) => ({ layout: s.layout, title: `ΑΛΛΑΓΜΕΝΟ ${i + 1}`, bullets: s.bullets, notes: s.notes, imageQuery: null, chart: s.chart ? 1 : null })) } };
  },
});

/** Every box of every slide whose words stand past its edge. */
const spills = (page) => page.evaluate(() => [...document.querySelectorAll('[data-testid="slide-open"] [data-box], [data-testid="present-slide"] [data-box]')].filter((e) => e.scrollHeight > e.clientHeight + 2 || e.scrollWidth > e.clientWidth + 2).map((e) => `${e.dataset.box}: ${e.scrollHeight}>${e.clientHeight}`));

let paid = 0;
try {
  const STAFF = await app.start("staff");
  for (const editor of [true, false]) {
    for (const device of editor ? [DESKTOP, PHONE] : [DESKTOP]) {
      console.log(`\n== ${device.label}, ${editor ? "the editor layout" : "the old layout"} ==`);
      seed();
      app.setFlags({ "editor-shell": editor ? "staff" : "off" });
      const p = await app.open(STAFF, device);
      const { page, press } = p;
      const at = (n) => page.getByTestId("slide-thumb").nth(n - 1);
      await page.goto(`${STAFF}/dashboard/presentations?record=${ID}`, { waitUntil: "networkidle" });
      await page.getByTestId("slides-stage").waitFor();
      check("six small slides and one open", (await page.getByTestId("slide-thumb").count()) === 6 && (await page.getByTestId("slide-open").count()) === 1);
      check("nothing stands past the side of the screen", (await p.sideways()) <= 0);
      if (editor && !device.touch) {
        const side = await page.getByTestId("slide-thumb").first().boundingBox();
        const open = await page.getByTestId("slide-open").boundingBox();
        check("the small ones at the left of the open one, which is large", side.x + side.width < open.x && open.width > 700, { side, open });
        check("the bar has one white button, «Παρουσίαση»", (await page.getByTestId("editor-actions").innerText()).includes("Παρουσίαση"));
        await press(at(3));
        await p.shot("slides-stage-desktop");
      }

      for (let n = 1; n <= 6; n++) {
        await press(at(n));
        const bad = await spills(page);
        check(`slide ${n}: every word inside its box`, bad.length === 0, bad);
      }
      await press(at(4));
      check("a slide with the person's photo shows it", (await page.getByTestId("slide-open").locator("img").count()) === 1);
      await press(at(3));
      check("the missing fact stands out as its own piece, without the brackets", (await page.getByTestId("slide-open").getByTestId("slide-gap").innerText()) === "ποσό");
      check("the chart says its values as Greek writes them", (await page.getByTestId("slide-open").getByTestId("canvas-chart").getAttribute("aria-label")).includes("9.400"));
      check("the section it stands under is said over it", (await page.getByTestId("slide-open").locator('[data-box="kicker"]').innerText()).includes("3 / 6 · ΓΙΑΤΙ ΤΩΡΑ"));

      // ---- by hand
      if (device.touch) {
        await press(page.getByTestId("slide-fields").locator("summary"));
        await page.getByTestId("slide-field-title").fill("Δεν χωράμε άλλο");
        await page.getByTestId("slide-field-title").blur();
      } else {
        await page.getByTestId("slide-open").getByTestId("slide-write-title").click();
        await page.getByTestId("slide-words").fill("Δεν χωράμε άλλο");
        await page.getByTestId("slide-words").press("Enter");
      }
      check("a title typed over is on the slide at once", (await page.getByTestId("slide-open").locator('[data-box="title"]').innerText()) === "Δεν χωράμε άλλο");
      check("...and in the account a moment later, the chart as it was", Boolean(await until(() => kept().slides[2].title === "Δεν χωράμε άλλο" && kept().slides[2].chart?.points[3].value === 9400)));
      check("...and the screen says so", Boolean(await until(async () => (await page.getByTestId("slides-saved").getAttribute("data-state")) === "saved")));
      if (!device.touch) {
        await page.getByTestId("slide-open").getByTestId("slide-write-bullets").click();
        await page.getByTestId("slide-words").fill("Ένα\nΔύο\nΤρία\nΤέσσερα");
        await page.getByTestId("slide-words").press("Control+Enter");
        check("the points are one to a line, three beside a chart", Boolean(await until(() => JSON.stringify(kept().slides[2].bullets) === JSON.stringify(["Ένα", "Δύο", "Τρία"]))), kept().slides[2].bullets);
        await page.getByTestId("slide-open").getByTestId("slide-write-title").click();
        await page.getByTestId("slide-words").fill("Όχι αυτό");
        await page.getByTestId("slide-words").press("Escape");
        check("Escape leaves the words as they were", (await page.getByTestId("slide-open").locator('[data-box="title"]').innerText()) === "Δεν χωράμε άλλο");
      }
      await page.getByTestId("slide-notes").fill("Πες το αργά.");
      await page.getByTestId("slide-notes").blur();
      check("the speaker notes are typed under the slide and kept", Boolean(await until(() => kept().slides[2].notes === "Πες το αργά.")));

      await press("slide-later");
      check("moved one later: the same slide stays open, as the fourth", (await at(4).getAttribute("aria-current")) === "true" && Boolean(await until(() => kept().slides[3].title === "Δεν χωράμε άλλο")));
      if (!device.touch) {
        // The strip of the old layout shows four at a time and would slide along under a longer drag.
        const to = editor ? 1 : 3;
        await at(4).dragTo(at(to));
        check("dragged to where it was dropped", Boolean(await until(() => kept().slides[to - 1].title === "Δεν χωράμε άλλο")), kept().slides.map((s) => s.title.slice(0, 12)));
        await press("slide-undo");
        check("...and taken back", Boolean(await until(() => kept().slides[3].title === "Δεν χωράμε άλλο")));
        await press(at(4));
      }
      await press("slide-add");
      check("a new slide after it, open", Boolean(await until(() => kept().slides.length === 7 && kept().slides[4].title === "Νέα διαφάνεια")) && (await at(5).getAttribute("aria-current")) === "true");
      await press("slide-remove");
      check("...and taken out", Boolean(await until(() => kept().slides.length === 6 && store.ai_presentations[0].slide_count === 6)));
      await press(at(4));
      await press("slide-remove");
      await until(() => kept().slides.length === 5);
      await press("slide-undo");
      check("a chart slide taken out comes back with its numbers", Boolean(await until(() => kept().slides.length === 6 && kept().slides[3].chart?.points[3].value === 9400)));
      await press(page.locator('[data-testid="slides-theme"][data-theme-name="night"]'));
      check("the colours change on the slide and in the account", (await page.getByTestId("slide-open").getByTestId("slide-canvas").getAttribute("data-theme-name")) === "night" && Boolean(await until(() => kept().theme === "night")));
      await p.shot(`slides-stage-night-${device.label}-${editor ? "editor" : "old"}`);

      // ---- by words: only this slide, after what was typed has been saved
      await press(at(1));
      const asked = app.model.length;
      if (!device.touch) {
        await page.getByTestId("slide-open").getByTestId("slide-write-title").click();
        await page.getByTestId("slide-words").fill("Γραμμένο με το χέρι");
        await page.getByTestId("slide-words").press("Enter");
      }
      if (device.touch || editor) check("the field says which slide it changes", (await page.getByTestId("tool-shell").innerText()).toLowerCase().includes("διαφάνεια 1") || (await page.locator('[data-testid="editor-selection"]').count()) === 1);
      await p.say("πιο σύντομα");
      await until(() => kept().slides[0].title === "ΑΛΛΑΓΜΕΝΟ 1", 20_000);
      check("only the open slide changed, whatever the model wrote", kept().slides[0].title === "ΑΛΛΑΓΜΕΝΟ 1" && kept().slides.slice(1).every((s) => !s.title.startsWith("ΑΛΛΑΓΜΕΝΟ")), kept().slides.map((s) => s.title.slice(0, 14)));
      if (!device.touch) check("the model was shown the words typed a moment before", JSON.stringify(app.model[asked]?.messages ?? "").includes("Γραμμένο με το χέρι"));
      check("the colours outlive a change by words", kept().theme === "night");
      check("a change by words is paid for, and nothing done by hand was", app.ledger.settled.length === ++paid && app.ledger.reserved.length === paid);
      await page.getByTestId("slides-stage").waitFor();
      await press("slide-undo");
      check("and a change by words can be taken back", Boolean(await until(() => kept().slides[0].title !== "ΑΛΛΑΓΜΕΝΟ 1")));

      // ---- presenting
      await press(at(4));
      if (editor) await press(page.getByRole("button", { name: "Παρουσίαση" }).last());
      else await press("slides-present");
      const show = page.getByTestId("present");
      await show.waitFor();
      const on = async (n) => Boolean(await until(async () => (await show.getAttribute("data-at")) === String(n - 1), 3_000));
      check("it starts from the open slide", await on(4));
      if (device.touch) {
        await page.touchscreen.tap(350, 300);
        check("a press on the right turns the page", await on(5));
        await page.touchscreen.tap(40, 300);
        check("...on the left turns it back", await on(4));
        await page.getByTestId("present-notes").evaluate((e) => e.click());
        check("on a phone the notes show under the slide", (await page.getByTestId("present-notes-here").innerText()).includes("Πες το αργά."));
      } else {
        await page.keyboard.press("ArrowRight");
        check("the right arrow turns the page", await on(5));
        check("filled to its limits it still fits the wall", (await spills(page)).length === 0, await spills(page));
        await page.keyboard.press("ArrowLeft");
        const [win] = await Promise.all([p.context.waitForEvent("page"), page.getByTestId("present-notes").evaluate((e) => e.click())]);
        await win.getByTestId("notes-window").waitFor();
        check("the notes stand in a second window, with the next slide", (await win.getByTestId("notes-window-text").innerText()) === "Πες το αργά." && (await win.getByTestId("slide-canvas").count()) === 1);
        await win.keyboard.press("ArrowRight");
        check("the arrows work from that window too, and it follows", (await on(5)) && (await win.getByTestId("notes-window-text").innerText()) !== "Πες το αργά.");
        await p.shot(`slides-present-${editor ? "editor" : "old"}`);
        await page.bringToFront();
        await page.keyboard.press("End");
        check("End goes to the last slide", await on(6));
      }
      if (device.touch) await page.getByTestId("present-stop").evaluate((e) => e.click());
      else await page.keyboard.press("Escape");
      check("it ends, and the slide shown last is the open one", (await until(async () => (await show.count()) === 0)) && (await at(device.touch ? 4 : 6).getAttribute("aria-current")) === "true");

      // ---- the files
      const pptx = await JSZip.loadAsync(readFileSync((await p.download("slides-pptx")).path));
      const xml = await pptx.file("ppt/slides/slide4.xml").async("string");
      check("the PowerPoint has the typed words, the night colours and the notes", xml.includes("Δεν χωράμε άλλο") && xml.includes("0B1020") && (await pptx.file("ppt/notesSlides/notesSlide4.xml").async("string")).includes("Πες το αργά."));
      const chart = await pptx.file(Object.keys(pptx.files).find((f) => /charts\/chart\d+\.xml$/.test(f))).async("string");
      check("...and a chart it can edit, the tallest bar in the accent", chart.includes("<c:barChart>") && chart.includes("9400") && chart.includes("EFA057"));
      const pdf = readFileSync((await p.download(page.getByRole("button", { name: /PDF/ }).first())).path);
      const pages = extractPdfText(pdf).pages.map((x) => x.text.replace(/\s+/g, ""));
      check("the PDF has a page for every slide, with the same words", pages.length === 6 && pages[3].includes("Δενχωράμεάλλο") && pages[3].includes("9.400"), pages[3]?.slice(0, 200));
      check("no page threw", p.errors.length === 0, p.errors.slice(0, 3));
      await p.context.close();
    }
  }

  console.log("\n== what the route refuses ==");
  {
    seed();
    const { context, page } = await app.open(STAFF);
    const put = async (data, id = ID) => { const r = await page.request.put(`${STAFF}/api/presentations/${id}`, { data }); return [r.status(), (await r.json()).error ?? null]; };
    check("a deck with a slide it cannot read is refused, not shortened", JSON.stringify(await put({ deck: { ...deck(), slides: [...deck().slides, { title: "", bullets: [] }] } })) === '[400,"lost_slides"]' && kept().slides.length === 6);
    check("twenty-one slides are refused", (await put({ deck: { ...deck(), slides: Array.from({ length: 21 }, () => deck().slides[0]) } }))[0] === 400);
    check("nothing at all is refused", (await put({}))[0] === 400);
    check("somebody else's deck is not there", (await put({ deck: deck() }, "00000009-0000-4000-8000-0000000000aa"))[0] === 404);
    const d = deck();
    d.slides[3].image.path = "00000000-0000-4000-8000-000000000002/theirs.png";
    d.locale = "fr";
    check("another person's photo is left off, and the language stays the deck's", (await put({ deck: d }))[0] === 200 && kept().slides[3].image === null && kept().locale === "el");
    app.setFlags({ "slides-stage": "off", "editor-shell": "off" });
    check("with the switch off the route is not there", (await put({ deck: deck() }))[0] === 404);
    await page.goto(`${STAFF}/dashboard/presentations?record=${ID}`, { waitUntil: "networkidle" });
    check("...and the screen is the one of before", (await page.getByTestId("slides-stage").count()) === 0 && (await page.getByTestId("slide-card").count()) === 6);
    await context.close();
  }
} catch (err) {
  check("the run completed", false, String(err?.stack ?? err));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
