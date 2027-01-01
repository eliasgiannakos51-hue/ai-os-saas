/*
 * A FIGURE WITH NO SOURCE IS SAID TO HAVE NONE, IN THE BUILT APP (docs/MASTER.md, Part 18 §4.12; the switch
 * "research-sources").
 *
 * Run: node scripts/tests/research-sources.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/research-sources.prodtest.mjs
 *
 * On a computer and on a phone, a report that is already written: the sentences with a figure and no source are
 * marked and counted, the cited ones and the estimate are not, and what is stored has not changed.
 */
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const ID = "11111111-1111-4111-8111-111111111112", AT = "2026-12-30T10:00:00Z";
const sources = [{ title: "ΕΛΣΤΑΤ", url: "https://www.statistics.gr/a" }, { title: "Τράπεζα της Ελλάδος", url: "https://www.bankofgreece.gr/b" }];
const sections = [
  { heading: "", body: "Ο τουρισμός ανέβηκε [1][2].", label: "fact" },
  { heading: "Έσοδα", body: "Έφερε 20,6 δισ. ευρώ το 2025 [1]. Το μέσο έξοδο έφτασε τα 590 ευρώ. Οι περισσότεροι ήρθαν καλοκαίρι.", label: "fact" },
  { heading: "Τι περιμένουμε", body: "Του χρόνου ίσως φτάσει τα 22 δισ. ευρώ.", label: "estimate" },
];
const report = () => ({ id: ID, user_id: MOCK_USER.id, topic: "Τουρισμός στην Ελλάδα", language: "el", status: "ready", questions: [{ question: "Πόσα έφερε;" }], sections: structuredClone(sections), sources, document_id: null, credits_charged: 10, error: null, created_at: AT, completed_at: AT });
const store = { research_reports: [], user_documents: [], ai_presentations: [], work_versions: [], user_files: [], file_collections: [], jobs: [] };
const app = await startStage({ store, answer: () => ({ text: "OK" }) });

try {
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    console.log(`\n== ${device.label} ==`);
    store.research_reports.length = 0; store.research_reports.push(report());
    app.setFlags({ "editor-shell": "staff", "research-stage": "staff", "research-sources": "staff" });
    const p = await app.open(origin, device), { page } = p;
    await page.route(`**/api/research/${ID}/links`, (r) => r.fulfill({ json: { ok: true, links: {} } }));
    const open = async () => {
      await page.goto(`${origin}/dashboard/deep-research?record=${ID}`, { waitUntil: "networkidle" });
      const b = page.getByTestId("editor-switch-result");
      if (device.touch && (await b.isVisible().catch(() => false))) await p.press(b);
      await page.getByTestId("research-section").nth(2).waitFor({ timeout: 20_000 });
    };
    await open();
    const text = (n) => page.getByTestId("research-section").nth(n).innerText();
    check("the sentence with a figure and no source is marked where it stands", /590 ευρώ\. \(χωρίς πηγή\)/.test(await text(1)), await text(1));
    check("and it is the only one: the cited, the one with no figure and the estimate are not", ((await page.getByTestId("research-stage").innerText()).match(/χωρίς πηγή\)/g) ?? []).length === 1);
    check("how many there are is said on top", (await page.getByTestId("research-unsourced").innerText()).startsWith("1 πρόταση με αριθμό δεν έχει πηγή"));
    await p.shot(`research-sources-${device.label}`);
    check("what is stored has not changed, and the page is as wide as the screen", JSON.stringify(store.research_reports[0].sections) === JSON.stringify(sections) && (await p.sideways()) <= 0);
    app.setFlags({ "editor-shell": "staff", "research-stage": "staff", "research-sources": "off" });
    await open();
    check("with the switch closed the report is as it was", (await page.getByTestId("research-unsourced").count()) === 0 && !(await text(1)).includes("χωρίς πηγή"));
    check("no error on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
