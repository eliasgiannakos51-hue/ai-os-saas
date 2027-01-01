/*
 * THREE QUESTIONS OF A RESEARCH AT THE SAME MOMENT, IN THE BUILT APP (docs/QUEUE.md 3.4; the switch "research-parallel").
 *
 * Run: node scripts/tests/research-together.prodtest.mjs
 *      SKIP_BUILD=1 node scripts/tests/research-together.prodtest.mjs
 *
 * The same five questions, run whole by the worker twice: with the switch open and with it closed. The model is answered here, as
 * the provider writes an answer that searched, each after the same wait; how many were out at once is counted here, and the
 * time of each run is measured. Then the one that is read: the order of the plan, the sources, the charge, and the
 * timeline on the screen.
 */
import { DESKTOP, MOCK_USER, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const ID = "22222222-2222-4222-8222-222222222222", WAIT = 1_500;
const QUESTIONS = ["Πόσα ακίνητα πουλήθηκαν;", "Πόσο κόστισαν;", "Ποιοι τα αγόρασαν;", "Τι άλλαξε στον νόμο;", "Τι περιμένουν οι μεσίτες;"].map((question) => ({ question, why: "γιατί ρωτήθηκε" }));
const row = () => ({ id: ID, user_id: MOCK_USER.id, topic: "Η αγορά ακινήτων στη Θεσσαλονίκη", language: "el", status: "pending", questions: QUESTIONS, partial_findings: null, usage_entries: null, questions_done: 0, questions_total: 5, current_question: null, chunk_running: false, chunk_count: 0, sections: null, sources: null, reservation_id: null, credits_charged: null, created_at: new Date().toISOString(), processing_started_at: null, completed_at: null, error: null, document_id: null });
const store = { research_reports: [], user_documents: [], ai_presentations: [], work_versions: [], user_files: [], file_collections: [], jobs: [], stop_requests: [], user_notifications: [] };
let out = 0, most = 0, asked = [], written = "";
const app = await startStage({
  store,
  answer: async (b) => {
    const words = JSON.stringify(b.messages), n = QUESTIONS.findIndex((q) => words.includes(q.question));
    if (!(b.tools ?? []).some((t) => t.name === "web_search")) { written = words; return { text: "## Σύνοψη\n{fact}\nΜέσα στον χρόνο πουλήθηκαν περισσότερα ακίνητα από τον προηγούμενο, και τα περισσότερα ήταν μικρά διαμερίσματα [1][2].\n\n## Τι δείχνουν\n{fact}\nΟι τιμές ανέβηκαν στις περισσότερες περιοχές της πόλης, και πιο πολύ κοντά στο μετρό [2][3]." }; }
    asked.push(n); most = Math.max(most, ++out);
    // The first takes the longest, so that the third is there before it.
    await new Promise((r) => setTimeout(r, WAIT + (n === 0 ? 600 : 0)));
    out--;
    return { content: [{ type: "text", text: `Απάντηση ${n + 1} με στοιχεία.`, citations: [{ type: "web_search_result_location", url: `https://example.org/${n + 1}`, title: `Πηγή ${n + 1}`, cited_text: "x", encrypted_index: "e" }] }] };
  },
});

try {
  const origin = await app.start("staff"), times = {};
  for (const [name, flags] of [["together", { "research-parallel": "staff" }], ["one by one", { "research-parallel": "off" }]]) {
    console.log(`\n== ${name} ==`);
    app.setFlags({ "research-stage": "staff", ...flags });
    store.research_reports.splice(0, 9, row()); out = 0; most = 0; asked = []; written = "";
    const p = await app.open(origin, DESKTOP), { page } = p, settled = app.ledger.settled.length, report = () => store.research_reports[0];
    await page.goto(`${origin}/offline`, { waitUntil: "domcontentloaded" });
    // A switch is remembered for a while by the server: the second run waits until it is read again.
    if (name !== "together") await page.waitForTimeout(65_000);
    const began = performance.now();
    void page.evaluate(async (id) => { await fetch(`/api/research/${id}/run`, { method: "POST" }).then((r) => r.text()).catch(() => null); }, ID).catch(() => null);
    await until(() => report().status === "ready" || report().status === "failed", 90_000);
    times[name] = performance.now() - began;
    check("five questions, each once, and a report", report().status === "ready" && asked.slice().sort().join("") === "01234" && report().partial_findings.length === 5, [report().status, report().error, asked]);
    check(name === "together" ? "three were out at the same moment" : "never two at the same moment, and in the order of the plan", name === "together" ? most === 3 : most === 1 && asked.join("") === "01234", [most, asked]);
    const places = QUESTIONS.map((q) => written.indexOf(q.question));
    check("the one who writes reads them in the order of the plan", places.every((at, i) => at >= 0 && (i === 0 || at > places[i - 1])), places);
    check("one charge for the whole, and every question's cost is in it", app.ledger.settled.length === settled + 1 && report().usage_entries.length === 5, [app.ledger.settled.length - settled, report().usage_entries.length]);
    await page.goto(`${origin}/dashboard/deep-research?record=${ID}`, { waitUntil: "networkidle" });
    await page.getByTestId("research-section").first().waitFor({ timeout: 20_000 });
    check("and it is read on its page, with its five sources", (await page.getByTestId("research-source").count()) === 5 && p.errors.length === 0, p.errors);
    await p.context.close();
  }
  check(`together it took less time (${(times.together / 1000).toFixed(1)} s and ${(times["one by one"] / 1000).toFixed(1)} s)`, times.together < times["one by one"] * 0.75, times);
} catch (err) {
  check("the walk reached its end", false, String(err?.stack ?? err).slice(0, 1200));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
