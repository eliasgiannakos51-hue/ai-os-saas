/*
 * THE DEEP RESEARCH SCREEN THE OWNER APPROVED, IN THE BUILT APP
 * (docs/design/approved/05-DeepResearch.png, the switch "research-stage").
 *
 * Run: node scripts/tests/research-stage.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/research-stage.prodtest.mjs
 *
 * A finished report with four sources, one of them gone and one unused: what
 * each section is called, a number lighting up its source, one section changed
 * with words and only that one stored, a refusal that changes nothing, the
 * earlier version brought back, the report as a document of the person's own.
 * On a computer and on a phone.
 */
import { DESKTOP, PHONE, MOCK_USER, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const ID = "11111111-1111-4111-8111-111111111111";
const LONG = " Οι συμμετέχοντες δούλεψαν εκατό τοις εκατό των ωρών με ογδόντα τοις εκατό του χρόνου, και ο μισθός έμεινε ίδιος.".repeat(6);
const sources = [
  { title: "Πιλοτικό πρόγραμμα τεσσάρων ημερών", url: "https://example.org/pilot" },
  { title: "Έκθεση για την απουσία", url: "https://example.com/absence" },
  { title: "Κόστος στη βιομηχανία", url: "https://example.net/costs" },
  { title: "Μια παλιά σελίδα", url: "https://example.edu/old" },
];
const sections = () => [
  { heading: "", body: "Οι απουσίες [1][2] έπεσαν στα περισσότερα προγράμματα που μελετήθηκαν, και σε κανένα δεν ανέβηκαν.", label: "fact" },
  { heading: "Πώς πήγαν οι απουσίες", body: "Έπεσαν στα δύο τρίτα των προγραμμάτων [1][2].", label: "fact" },
  { heading: "Τι άλλαξε στην απόδοση", body: `Η παραγωγή έμεινε ίδια στις εταιρείες γραφείου [1].${LONG}`, label: "fact" },
  { heading: "Πού διαφωνούν οι πηγές", body: "Για το κόστος στη βιομηχανία η μία πηγή λέει πως ανέβηκε [3] και η άλλη πως έμεινε ίδιο [2].", label: "disagree" },
  { heading: "Τι περιμένουμε", body: "Μια μικρή εταιρεία θα χρειαστεί περίπου τρεις μήνες για να προσαρμοστεί.", label: "estimate" },
];
const report = () => ({ id: ID, user_id: MOCK_USER.id, topic: "Τετραήμερη εργασία: τι δείχνουν τα στοιχεία", language: "el", status: "ready", questions: [{ question: "Τι έδειξαν τα πιλοτικά;", why: "" }], sections: sections(), sources, partial_findings: [{ question: "Τι έδειξαν τα πιλοτικά;", summary: "Οι απουσίες έπεσαν 65 τοις εκατό.", sources }], document_id: null, credits_charged: 40, error: null, created_at: "2026-12-10T09:00:00Z", completed_at: "2026-12-10T09:12:00Z", questions_done: 1, questions_total: 1, usage_entries: [] });

const store = { research_reports: [], user_documents: [], ai_presentations: [], work_versions: [], user_files: [], file_collections: [], jobs: [] };
let fail = null;
const app = await startStage({
  store,
  answer: (b) => {
    if (fail) return fail;
    const q = JSON.stringify(b.messages);
    if (q.includes("πιο σύντομα")) return { text: "## Τι άλλαξε στην απόδοση\n{source}\nΗ παραγωγή έμεινε ίδια [1], και οι ώρες λιγόστεψαν [9]." };
    return { text: "OK" };
  },
});

try {
  const STAFF = await app.start("staff");
  for (const [device, editor] of [[DESKTOP, true], [PHONE, true], [DESKTOP, false]]) {
    const tag = `${device.label}${editor ? "" : "-old"}`;
    console.log(`\n== ${device.label}, ${editor ? "the editor layout" : "the old layout"} ==`);
    for (const t of Object.values(store)) t.length = 0;
    store.research_reports.push(report());
    fail = null;
    app.setFlags({ "editor-shell": editor ? "staff" : "off" });
    const p = await app.open(STAFF, device);
    const { page, press } = p;
    await page.route(`**/api/research/${ID}/links`, (r) => r.fulfill({ json: { ok: true, links: { [sources[0].url]: "opens", [sources[3].url]: "gone" } } }));
    const row = () => store.research_reports[0];
    const talk = async () => { if (device.touch && editor) await press(page.getByTestId("editor-switch-chat")); };
    const show = async () => { if (device.touch && editor) { const b = page.getByTestId("editor-switch-result"); if (await b.isVisible().catch(() => false)) await press(b); } };

    await page.goto(`${STAFF}/dashboard/deep-research?record=${ID}`, { waitUntil: "networkidle" });
    await show();
    const section = (n) => page.getByTestId("research-section").nth(n);
    await section(4).waitFor({ timeout: 20_000 });
    const label = async (n) => ((await section(n).getByTestId("research-label").count()) ? (await section(n).getByTestId("research-label").innerText()).trim() : null);
    check("the report is one article with its opening, its four parts and four sources", (await page.getByTestId("research-section").count()) === 5 && (await page.getByTestId("research-source").count()) === 4);
    check("the opening carries no name and no label", (await label(0)) === null && (await section(0).locator("h3").evaluate((e) => e.getBoundingClientRect().width)) <= 1);
    check("two sites behind it: a fact", (await label(1)) === "Γεγονός", await label(1));
    check("one source behind it is never called a fact, whatever the writer said", (await label(2)) === "Το λέει μια πηγή", await label(2));
    check("a disagreement and an estimate are called so", (await label(3)) === "Οι πηγές διαφωνούν" && (await label(4)) === "Εκτίμηση");
    check("the source that no longer opens is said to be gone, and only that one", (await page.getByTestId("research-source-gone").count()) === 1 && (await page.getByTestId("research-source").nth(3).innerText()).includes("δεν ανοίγει πια"));
    check("a source the text never uses says so", (await page.getByTestId("research-source").nth(3).innerText()).includes("Δεν χρησιμοποιήθηκε") && !(await page.getByTestId("research-source").nth(0).innerText()).includes("Δεν χρησιμοποιήθηκε"));
    if (editor && !device.touch) check("the line above says how many sources and how long to read", (await page.getByTestId("editor-status").filter({ visible: true }).first().innerText()).includes("4 πηγές"), await page.getByTestId("editor-status").allInnerTexts());

    // ---- a number lights up its source, and does not leave the page
    const before = page.url();
    await press(section(3).locator("a", { hasText: /^3$/ }));
    check("a pressed number marks its source in the list", Boolean(await until(async () => (await page.locator('[data-source="3"]').getAttribute("data-lit")) === "true")) && (await page.locator('[data-lit="true"]').count()) === 1);
    check("and the page did not go anywhere", page.url() === before && app && p.context.pages().length === 1);
    check("the source stands in sight", await until(() => page.locator('[data-source="3"]').evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })));
    await p.shot(`research-stage-${tag}`);

    // ---- one section, with words
    await press(section(2).getByTestId("research-pick"));
    check("a pressed section is the one that is picked", (await section(2).getByTestId("research-pick").getAttribute("aria-pressed")) === "true");
    await p.shot(`research-stage-${tag}-picked`);
    await talk();
    check("the field says which one will change", (await page.locator("body").innerText()).includes("Τι άλλαξε στην απόδοση"));
    await p.say("Γράψε το πιο σύντομα");
    check("only that section changed, in the database too", Boolean(await until(() => row().sections[2].body.startsWith("Η παραγωγή έμεινε ίδια [1]"), 20_000)) && JSON.stringify(row().sections.filter((_, i) => i !== 2)) === JSON.stringify(sections().filter((_, i) => i !== 2)), row().sections[2]);
    check("a number that is on no list was taken out of it", !row().sections[2].body.includes("[9]") && row().sections[2].body.includes("οι ώρες λιγόστεψαν"));
    check("it was charged once, and what was there is kept", app.ledger.settled.length > 0 && store.work_versions.length === 1 && store.work_versions[0].tool === "research" && JSON.stringify(store.work_versions[0].content) === JSON.stringify(sections()));
    await show();
    check("and the screen shows it", Boolean(await until(async () => (await section(2).innerText()).includes("οι ώρες λιγόστεψαν"))));

    // ---- refusals change nothing
    const kept = JSON.stringify(row().sections);
    fail = { error: 529 };
    await press(section(0).getByTestId("research-cited-body"));
    check("a press on its words picks the opening", Boolean(await until(async () => (await section(0).getByTestId("research-pick").getAttribute("aria-pressed")) === "true")) && (await page.locator('[data-testid="research-pick"][aria-pressed="true"]').count()) === 1);
    await talk();
    const released = app.ledger.released.length;
    await p.say("Κάνε την περίληψη πιο απλή");
    check("the AI service down: it is said, nothing changed, nothing charged", Boolean(await until(() => app.ledger.released.length > released, 60_000)) && JSON.stringify(row().sections) === kept);
    fail = null;

    // ---- back to the earlier version
    await show();
    await press("versions");
    await press(page.getByTestId("version").first());
    check("the earlier version is back, on the screen and in the database", Boolean(await until(() => row().sections[2].body === sections()[2].body)) && Boolean(await until(async () => (await section(2).innerText()).includes("εταιρείες γραφείου"))));
    await page.keyboard.press("Escape");

    // ---- the report as a document
    await press(!editor ? "research-make-document" : device.touch ? "editor-primary-phone" : "editor-primary");
    await page.waitForURL(/\/dashboard\/documents\?record=/, { waitUntil: "commit", timeout: 20_000 });
    const doc = store.user_documents[0];
    check("it became a document with its headings and its sources", store.user_documents.length === 1 && doc.title === report().topic && doc.content.html.includes("Τι άλλαξε στην απόδοση") && sources.every((s) => doc.content.html.includes(s.url)), doc?.content?.html?.slice(0, 300));
    await page.goto(`${STAFF}/dashboard/deep-research?record=${ID}`, { waitUntil: "networkidle" });
    await show();
    await section(0).waitFor();
    await press(!editor ? "research-make-document" : device.touch ? "editor-primary-phone" : "editor-primary");
    await page.waitForURL(/\/dashboard\/documents\?record=/, { waitUntil: "commit", timeout: 20_000 });
    check("asked for again, the same document opens", store.user_documents.length === 1);
    check("nothing past the edge, nothing broken", (await p.sideways()) <= 0 && p.errors.length === 0, p.errors);
    await p.context.close();
  }

  // ---- whose switch it is
  console.log("\n== with the switch off ==");
  store.research_reports.splice(0, 9, report());
  app.setFlags({});
  const CUSTOMER = await app.start("customer");
  const c = await app.open(CUSTOMER);
  await c.page.goto(`${CUSTOMER}/dashboard/deep-research?record=${ID}`, { waitUntil: "networkidle" });
  await c.page.getByTestId("research-report").waitFor({ timeout: 20_000 });
  check("a customer still sees the report of before", (await c.page.getByTestId("research-stage").count()) === 0);
  const refused = await c.page.evaluate(async (id) => Promise.all([fetch(`/api/research/${id}/edit`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ instruction: "πιο σύντομα", section: 1 }) }), fetch(`/api/research/${id}/document`, { method: "POST" }), fetch(`/api/research/${id}/links`)]).then((all) => all.map((r) => r.status)), ID);
  check("and none of the new addresses answers them", refused.join() === "404,404,404", refused);
} catch (err) {
  check("the run reached its end", false, String(err?.stack ?? err));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
