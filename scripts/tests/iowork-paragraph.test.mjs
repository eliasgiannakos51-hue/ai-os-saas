// Run: node scripts/tests/iowork-paragraph.test.mjs
//
// THE OWNER'S TEST PARAGRAPH, END TO END (2026-12-05: «θέλω να το ξαναδείς
// και να δεις ότι δεν θα βγάλει error και όντως θα το κάνει»).
//
// The one part that cannot run here is the model; its answer is written
// out below as the tool call a model gives for that paragraph. Everything
// after it is the real code: readAiPlan (lib/pilot/ai-plan.ts) → readCommand
// in api/iowork/commands (lib/iowork/commands.ts) → the stored row, written
// to scripts/tests/fixtures/iowork-paragraph.json → the computer: wire.rs and
// agent.rs in apps/iowork/agent run that same JSON on real folders, with
// real files, in tests/paragraph.rs (cargo test, run below), and undo it.
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { loadTs } from "./load-ts.mjs";

let pass = 0, fail = 0;
function check(name, ok, detail = "") { if (ok) { pass++; console.log(`  PASS  ${name}`); } else { fail++; console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ""}`); } }

const a = await loadTs("src/lib/pilot/ai-plan.ts");
const c = await loadTs("src/lib/iowork/commands.ts");

const PARAGRAPH = "Θέλω να κάνεις μια ολόκληρη δουλειά στον υπολογιστή μου, με αυτή τη σειρά. Πρώτα δείξε μου ποιους φακέλους μου έχω επιτρέψει. Μετά φτιάξε στα Έγγραφα έναν φάκελο που να λέγεται «Δοκιμή IOWork», και μέσα του δύο φακέλους, «Αναφορές» και «Εικόνες». Μέσα στις «Αναφορές» φτιάξε ένα αρχείο «σημειώσεις.txt» που να γράφει «Αυτή είναι μια δοκιμή του IOWork. Ημερομηνία: σήμερα.». Μετά φτιάξε ένα αντίγραφό του με το όνομα «σημειώσεις-αντίγραφο.txt» στον ίδιο φάκελο, και μετονόμασε το αντίγραφο σε «τελικό.txt». Μετά μετακίνησε το «τελικό.txt» από τις «Αναφορές» στον φάκελο «Δοκιμή IOWork». Μετά διάβασε μου τι γράφει το «τελικό.txt». Μετά ψάξε σε όλους τους φακέλους μου για αρχεία που έχουν στο όνομα τη λέξη «σημειώσεις». Μετά πάρε ένα στιγμιότυπο οθόνης και αποθήκευσέ το στον φάκελο «Εικόνες». Μετά βάλε την ένταση του ήχου στο 25 και άνοιξε τις ρυθμίσεις ήχου. Μετά άνοιξε τον φάκελο «Δοκιμή IOWork» για να τον δω. Μετά άνοιξε την Αριθμομηχανή, υπολόγισε 1234 επί 56, και κλείσε την. Στο τέλος άνοιξε τις Σημειώσεις (ή το Σημειωματάριο αν είναι Windows) και γράψε σε μια νέα σημείωση «Το IOWork τελείωσε τη δοκιμή».";

const D = "Έγγραφα/Δοκιμή IOWork";
const MODEL_ANSWER = {
  action: "computer",
  possible: true,
  computer_steps: [
    { kind: "list", args: { path: "" } },
    { kind: "create_dir", args: { path: D } },
    { kind: "create_dir", args: { path: `${D}/Αναφορές` } },
    { kind: "create_dir", args: { path: `${D}/Εικόνες` } },
    { kind: "write_file", args: { path: `${D}/Αναφορές/σημειώσεις.txt`, text: "Αυτή είναι μια δοκιμή του IOWork. Ημερομηνία: σήμερα." } },
    { kind: "copy", args: { from: `${D}/Αναφορές/σημειώσεις.txt`, to: `${D}/Αναφορές/σημειώσεις-αντίγραφο.txt` } },
    { kind: "rename", args: { path: `${D}/Αναφορές/σημειώσεις-αντίγραφο.txt`, new_name: "τελικό.txt" } },
    { kind: "move", args: { from: `${D}/Αναφορές/τελικό.txt`, to: `${D}/τελικό.txt` } },
    { kind: "read", args: { path: `${D}/τελικό.txt` } },
    { kind: "search", args: { query: "σημειώσεις" } },
    { kind: "screenshot", args: { folder: `${D}/Εικόνες` } },
    { kind: "setting", args: { name: "volume", value: "25" } },
    { kind: "open_settings", args: { page: "sound" } },
    { kind: "open_folder", args: { path: D } },
    { kind: "screen_task", args: { task: "Άνοιξε την Αριθμομηχανή, υπολόγισε 1234 επί 56, και κλείσε την." } },
    { kind: "screen_task", args: { task: "Άνοιξε τις Σημειώσεις (ή το Σημειωματάριο στα Windows) και γράψε σε νέα σημείωση «Το IOWork τελείωσε τη δοκιμή»." } },
  ],
  steps: ["Δείχνω τους φακέλους", "Φάκελος Δοκιμή IOWork", "Φάκελος Αναφορές", "Φάκελος Εικόνες", "Αρχείο σημειώσεις.txt", "Αντίγραφο", "Μετονομασία σε τελικό.txt", "Μετακίνηση", "Διαβάζω το τελικό.txt", "Αναζήτηση «σημειώσεις»", "Στιγμιότυπο", "Ένταση 25", "Ρυθμίσεις ήχου", "Άνοιγμα φακέλου", "Αριθμομηχανή", "Σημείωση"],
};

console.log("\n== 1. the web side: the plan the screen shows and the row that is stored ==");
check("the paragraph fits the route (MAX_COMMAND)", PARAGRAPH.length <= Number(readFileSync("src/app/api/pilot/plan/route.ts", "utf8").match(/export const MAX_COMMAND = (\d+);/)?.[1] ?? 0), `${PARAGRAPH.length} characters`);
const plan = a.readAiPlan(MODEL_ANSWER);
check("the model's answer becomes ONE computer plan", plan.kind === "computer" && plan.command.kind === "batch");
check("…with all 16 steps, one line each", plan.kind === "computer" && plan.command.args.steps.length === 16 && plan.stepText.length === 16);
// What «Στείλ' το στον υπολογιστή» posts, read again by api/iowork/commands:
const stored = plan.kind === "computer" ? c.readCommand(plan.command.kind, plan.command.args) : null;
check("api/iowork/commands accepts it unchanged", !!stored && JSON.stringify(stored.args) === JSON.stringify(plan.command.args));

const row = { id: "paragraph-1", kind: stored?.kind, args: stored?.args, summary: stored?.summary };
const FIXTURE = "scripts/tests/fixtures/iowork-paragraph.json";
const json = JSON.stringify(row, null, 2) + "\n";
let committed = "";
try { committed = readFileSync(FIXTURE, "utf8"); } catch {}
if (process.argv.includes("--write")) writeFileSync(FIXTURE, json);
check("the stored row is the fixture the computer runs (node scripts/tests/iowork-paragraph.test.mjs --write to refresh)", process.argv.includes("--write") || committed === json);

{
  // Longer than any paragraph: 200 mixed steps still pass the web side.
  const kinds = [["create_dir", { path: "Έγγραφα/a" }], ["open_app", { name: "Steam" }], ["setting", { name: "volume", value: "40" }], ["screen_task", { task: "άλλαξε παιχνίδι" }], ["search", { query: "x" }]];
  const many = Array.from({ length: 200 }, (_, i) => ({ kind: kinds[i % kinds.length][0], args: kinds[i % kinds.length][1] }));
  const big = a.readAiPlan({ action: "computer", possible: true, computer_steps: many, steps: [] });
  check("200 mixed steps pass the web side, one line each", big.kind === "computer" && big.command.args.steps.length === 200 && big.stepText.length === 200);
}

console.log("\n== 2. the computer side: the same row, on real folders (apps/iowork/agent tests/paragraph.rs) ==");
const CARGO_ENV = Object.fromEntries(["PATH", "HOME", "CARGO_HOME", "RUSTUP_HOME", "HTTPS_PROXY", "https_proxy", "SSL_CERT_FILE", "CARGO_HTTP_CAINFO"].filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
const r = spawnSync("cargo", ["test", "--quiet", "--locked", "--test", "paragraph"], { cwd: "apps/iowork/agent", encoding: "utf8", env: CARGO_ENV });
if (r.error) check("cargo is installed", false, String(r.error.message));
else {
  const out = `${r.stdout}\n${r.stderr}`;
  const ran = Number(out.match(/test result: ok\. (\d+) passed/)?.[1] ?? 0);
  check("the paragraph, a 120-step list, the always-ask rule and «Επίτρεψε και συνέχισε» for Documents run on the computer side", r.status === 0 && ran >= 5, out.split("\n").filter((l) => /panicked|FAILED|error|assert/.test(l)).slice(0, 12).join("\n        "));
}

console.log(`\n${fail === 0 ? "ALL PASS" : "FAILED"}: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
