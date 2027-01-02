/*
 * A BIG JOB IN CODING WITH HELPERS, IN THE BUILT APP (docs/QUEUE.md CD52; the switch "coding-helpers").
 *
 * Run: node scripts/tests/coding-helpers.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/coding-helpers.prodtest.mjs
 *
 * On a computer and on a phone, with a real small project: a plan with the price of each piece, and nothing started; one piece
 * taken out; helpers that work at the same moment and one that waits; one that writes in another's file; the limit; Stop for
 * all of them; the page closed in the middle; a second look at the changes, and a repair; and the switch closed. The
 * model is answered here, and how many were asked at the same moment is counted here.
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadTs } from "./load-ts.mjs";
import { DESKTOP, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const T = JSON.parse(readFileSync("messages/el.json", "utf8")).coding.helpers;
const TOTAL = "export function cartTotal(items) {\n  return items.reduce((sum, i) => sum + i.price * i.qty, 0);\n}\n";
const PROJECT = { "package.json": '{ "name": "fournos", "scripts": { "test": "vitest" } }\n', "shop/total.js": TOTAL, "shop/text.js": 'export const HELLO = "Καλημέρα";\n', "shop/total.test.js": 'import { it, expect } from "vitest";\nimport { cartTotal } from "./total.js";\n\nit("one cake", () => {\n  expect(cartTotal([{ price: 12, qty: 1 }])).toBe(12);\n});\n' };
const folder = path.join(mkdtempSync(path.join(tmpdir(), "helpers-")), "fournos");
for (const [file, text] of Object.entries(PROJECT)) { mkdirSync(path.dirname(path.join(folder, file)), { recursive: true }); writeFileSync(path.join(folder, file), text); }
const { writeZip } = await loadTs("src/lib/zip/web-zip.ts"), zipped = path.join(path.dirname(folder), "fournos.zip");
writeFileSync(zipped, await writeZip(Object.entries(PROJECT).map(([name, text]) => ({ name: `fournos/${name}`, bytes: new TextEncoder().encode(text) }))));

const PLAN = { say: "Σε τέσσερα: τα μεταφορικά, το κείμενο, τα tests μετά τα μεταφορικά, και ένα αρχείο οδηγιών.", pieces: [
  { title: "Μεταφορικά στο σύνολο", what: "PIECE-SHIP: πρόσθεσε 4 ευρώ μεταφορικά κάτω από 30 ευρώ.", files: ["shop/total.js"], after: [] },
  { title: "Καλησπέρα το απόγευμα", what: "PIECE-TEXT: πρόσθεσε το EVENING.", files: ["shop/text.js"], after: [] },
  { title: "Tests για τα μεταφορικά", what: "PIECE-TEST: γράψε test για 4 ευρώ.", files: ["shop/total.test.js"], after: [1] },
  { title: "Οδηγίες", what: "PIECE-READ: γράψε README.", files: ["README.md"], after: [] },
] };
const change = (path, find, replace, more = {}) => ({ path, note: "", edits: [{ find, replace }], create: "", ...more });
const PIECES = {
  "PIECE-SHIP": { say: "Κάτω από 30 ευρώ μπαίνουν 4 ευρώ μεταφορικά.", changes: [change("shop/total.js", "return items.reduce((sum, i) => sum + i.price * i.qty, 0);", "const sum = items.reduce((s, i) => s + i.price * i.qty, 0);\n  return sum < 30 ? sum + 4 : sum;"), change("shop/text.js", "Καλημέρα", "ΟΧΙ ΔΙΚΟ ΜΟΥ")] },
  "PIECE-TEXT": { say: "Μπήκε το EVENING.", changes: [change("shop/text.js", 'export const HELLO = "Καλημέρα";', 'export const HELLO = "Καλημέρα";\nexport const EVENING = "Καλησπέρα";')] },
  "PIECE-TEST": { say: "Το test περιμένει 16 για ένα γλυκό των 12.", changes: [change("shop/total.test.js", "toBe(12)", "toBe(16)")] },
  "PIECE-READ": { say: "Έγραψα τις οδηγίες.", changes: [{ path: "README.md", note: "", edits: [], create: "# Φούρνος\n" }] },
};
const FOUND = { findings: [{ path: "shop/total.js", line: 3, severity: "high", what: "Με άδειο καλάθι το σύνολο βγαίνει 4 ευρώ.", fix: "Με άδειο καλάθι να επιστρέφει 0." }, { path: "shop/text.js", line: 2, severity: "low", what: "Το EVENING δεν το διαβάζει κανείς ακόμα.", fix: "" }] };

const store = { code_sessions: [], work_versions: [], jobs: [] }, asked = [];
let pause = 700, atWork = 0, most = 0, failing = null;
const app = await startStage({
  store,
  defaults: { code_sessions: { status: "done", source: "run", language: null, target_language: null, output: null, files: null, talk: null, updated_at: "2027-01-02T09:00:00.000Z" }, work_versions: { note: "" } },
  answer: async (b) => {
    const tool = b.tools?.[0]?.name, words = JSON.stringify(b.messages);
    if (tool === "plan_work") { asked.push({ tool, words }); return { tool, input: PLAN }; }
    if (tool === "review_changes") { asked.push({ tool, words }); return { tool, input: FOUND }; }
    if (tool !== "change_files") return { text: "OK" };
    const request = words.slice(words.lastIndexOf("THE REQUEST:")), key = Object.keys(PIECES).find((k) => request.includes(k));
    asked.push({ tool, words, request, key });
    if (!key) return { tool, input: { say: "Με άδειο καλάθι βγάζει 0.", found_in: "shop/total.js", changes: [change("shop/total.js", "return sum < 30", "if (items.length === 0) return 0;\n  return sum < 30")] } };
    atWork++; most = Math.max(most, atWork);
    await new Promise((r) => setTimeout(r, pause));
    atWork--;
    return failing === key ? { error: 400 } : { tool, input: { found_in: "", ...PIECES[key] } };
  },
});

try {
  const on = { "coding-helpers": "staff", "coding-stage": "staff", "editor-shell": "staff", "background-work": "staff" };
  app.setFlags(on);
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p, row = () => store.code_sessions[0], panel = page.getByTestId("coding-job"), pieces = page.getByTestId("coding-piece"), states = () => pieces.evaluateAll((all) => all.map((e) => e.getAttribute("data-state")));
    for (const k of Object.keys(store)) store[k].length = 0;
    asked.length = 0; most = 0; failing = null; pause = 700; app.setFlags(on);
    const show = async () => { if (device.touch) { const b = page.getByTestId("editor-switch-result"); if (await b.isVisible().catch(() => false)) await p.press(b); } }, chat = async () => { if (device.touch) { const b = page.getByTestId("editor-switch-chat"); if (await b.isVisible().catch(() => false)) await p.press(b); } };
    const file = (name) => row()?.files?.find((f) => f.path === name)?.now, settled = () => app.ledger.settled.length;
    const plan = async () => {
      await page.goto(`${origin}/dashboard/coding`, { waitUntil: "networkidle" });
      await (device.touch ? page.getByTestId("coding-files-input").setInputFiles(zipped) : page.getByTestId("coding-folder-input").setInputFiles(folder));
      await show();
      await page.getByTestId("coding-workshop").waitFor({ timeout: 15_000 });
      await chat();
      await p.press("coding-in-pieces");
      await p.say("Βάλε μεταφορικά, καλησπέρα, tests και οδηγίες");
      await until(() => row()?.talk?.some((t) => t.job), 30_000);
      await show();
      await panel.waitFor({ timeout: 15_000 });
    };

    console.log(`\n== ${tag}: the plan ==`);
    await page.goto(`${origin}/dashboard/coding`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    await plan();
    const had = settled(), words = await panel.innerText();
    check("four pieces, each with its files and its price, and a limit; nothing has started and no file has changed", (await pieces.count()) === 4 && (words.match(/περίπου \d+ credits/g) ?? []).length === 4 && words.includes("shop/total.js") && words.includes(T.after.replace("{which}", "1")) && Number(await page.getByTestId("coding-job-limit").inputValue()) > 0 && asked.every((a) => a.tool === "plan_work") && file("shop/total.js") === TOTAL, words);
    await p.shot(`coding-helpers-plan-${tag}`);
    check("as wide as the screen, and as big as a finger", (await p.sideways()) <= 0 && (await page.getByTestId("coding-job-start").boundingBox()).height >= 44 && (await page.getByTestId("coding-piece-drop").first().boundingBox()).height >= 44);
    await p.press(pieces.nth(3).getByTestId("coding-piece-drop"));
    await until(async () => (await pieces.count()) === 3);

    console.log(`\n== ${tag}: the helpers ==`);
    await p.press("coding-job-start");
    await until(async () => (await states()).filter((s) => s === "working").length === 2);
    await p.shot(`coding-helpers-working-${tag}`);
    await until(async () => (await panel.getAttribute("data-state")) === "done", 40_000);
    check("two worked at the same moment, and the third after what it waited for", most === 2 && asked.filter((a) => a.key).map((a) => a.key).at(-1) === "PIECE-TEST" && /16|sum \+ 4/.test(asked.filter((a) => a.key).at(-1).words) && (await states()).join() === "done,done,done", [most, asked.map((a) => a.key), await states()]);
    await until(() => /EVENING/.test(file("shop/text.js") ?? "") && /toBe\(16\)/.test(file("shop/total.test.js") ?? ""));
    check("all of it is in the files, and what one wrote in another's file is not", /sum \+ 4/.test(file("shop/total.js")) && /EVENING/.test(file("shop/text.js")) && /Καλημέρα/.test(file("shop/text.js")) && !/ΟΧΙ ΔΙΚΟ/.test(file("shop/text.js")) && !row().files.some((f) => f.path === "README.md"), row().files.map((f) => f.path));
    check("each piece was charged apart, and there is a point to go back to", settled() === had + 3 && store.work_versions.some((v) => v.note === T.point && JSON.stringify(v.content).includes("sum + i.price")), [settled() - had, store.work_versions.map((v) => v.note)]);
    await until(async () => (await page.getByTestId("coding-tests").getAttribute("data-state").catch(() => null)) === "done", 30_000);
    check("and then the project's own tests ran, and every change waits for a yes", /1/.test(await page.getByTestId("coding-tests").innerText()) && (await page.getByTestId("coding-change").count()) === 3);
    await p.shot(`coding-helpers-done-${tag}`);

    console.log(`\n== ${tag}: a second look ==`);
    const review = page.getByTestId("coding-review"), finding = page.getByTestId("coding-finding");
    await p.press("coding-review-start");
    await finding.first().waitFor({ timeout: 30_000 });
    check("what is wrong, the serious first, by file and line, and nothing changed", (await finding.count()) === 2 && (await finding.first().getAttribute("data-severity")) === "high" && (await finding.first().innerText()).includes("shop/total.js:3") && /sum \+ 4/.test(asked.at(-1).words) && !/package\.json/.test(asked.at(-1).words.split("WHAT HAD BEEN ASKED")[0]), await review.innerText());
    await p.shot(`coding-helpers-review-${tag}`);
    await p.press(page.getByTestId("coding-finding-fix").first());
    await until(() => /items\.length === 0/.test(file("shop/total.js") ?? ""), 30_000);
    await show();
    await until(async () => (await review.getAttribute("data-fresh")) === "false");
    check("the repair is a change like any other, is not offered twice, and the look is now an old one", asked.at(-1).request.includes("Με άδειο καλάθι το σύνολο") && (await finding.first().innerText()).includes(T.review.sent) && (await review.innerText()).includes(T.review.old) && (await page.getByTestId("coding-review-start").count()) === 1);
    check("as wide as the screen", (await p.sideways()) <= 0);

    console.log(`\n== ${tag}: the limit, one that fails, Stop, and a page that closes ==`);
    store.code_sessions.length = 0; asked.length = 0;
    await plan();
    await page.getByTestId("coding-job-limit").fill("1");
    await p.press("coding-job-start");
    await until(async () => (await states()).every((s) => s === "held"));
    check("a limit that holds nothing starts nothing, and says so", !asked.some((a) => a.key) && (await pieces.first().innerText()).includes(T.why.limit));
    await page.getByTestId("coding-job-limit").fill("500");
    failing = "PIECE-SHIP";
    await p.press("coding-job-start");
    await until(async () => (await panel.getAttribute("data-state")) === "done" && !(await states()).includes("working"), 60_000);
    check("one that fails holds what waited for it, and the others are done", (await states()).join() === "failed,done,held,done" && (await pieces.nth(2).innerText()).includes(T.why.before), await states());
    failing = null; pause = 6_000;
    const before = asked.length;
    await p.press("coding-job-start");
    await until(() => asked.length === before + 1);
    await until(async () => (await states())[0] === "working");
    await p.press("coding-job-stop");
    await until(async () => (await states()).join() === "stopped,done,stopped,done", 15_000);
    check("Stop is for all of them, and what was done stays", (await states()).join() === "stopped,done,stopped,done" && /EVENING/.test(file("shop/text.js")) && file("shop/total.js") === TOTAL, await states());
    await p.press("coding-job-start");
    await until(async () => (await states())[0] === "working");
    await page.waitForTimeout(1_200);
    await page.goto(`${origin}/dashboard/coding?record=${row().id}`, { waitUntil: "networkidle" });
    await show();
    await panel.waitFor({ timeout: 20_000 });
    check("a page that closed in the middle finds its plan, and nobody at work", !(await states()).includes("working") && (await states())[1] === "done" && (await page.getByTestId("coding-job-start").innerText()).includes(T.goOn), await states());
    pause = 300;
    await p.press("coding-job-start");
    await until(async () => (await states()).join() === "done,done,done,done", 60_000);
    check("...and goes on from there", (await states()).join() === "done,done,done,done" && /sum \+ 4/.test(file("shop/total.js")));

    app.setFlags({ ...on, "coding-helpers": "off" });
    await until(async () => { await page.goto(`${origin}/dashboard/coding`, { waitUntil: "networkidle" }); return (await page.getByTestId("coding-in-pieces").count()) === 0; }, 90_000);
    const closed = await page.evaluate(async () => (await fetch("/api/coding/helpers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ act: "plan", ask: "α", files: [] }) })).status);
    check("with the switch closed it is Coding as it was", closed === 404 && (await page.getByTestId("coding-job").count()) === 0);
    check("no error on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }
} catch (err) {
  check("the walk reached its end", false, String(err?.stack ?? err).slice(0, 1200));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
