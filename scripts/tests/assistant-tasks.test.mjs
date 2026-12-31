/*
 * TASKS AND REMINDERS, SAID OUT LOUD — src/lib/assistant/tasks.ts
 * (2026-12-31). The clock is fixed: Thursday 31 December 2026, 15:20.
 *
 * Run: node scripts/tests/assistant-tasks.test.mjs
 */
import { loadTs } from "./load-ts.mjs";

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
}

const T = await loadTs("src/lib/assistant/tasks.ts");
const now = new Date(2026, 11, 31, 15, 20);
const show = (r) => (r ? `${r.title} | ${r.due ? `${r.due.getDate()}/${r.due.getMonth() + 1} ${String(r.due.getHours()).padStart(2, "0")}:${String(r.due.getMinutes()).padStart(2, "0")}` : "-"} | ${r.timed}` : "null");

console.log("== what is heard ==");
for (const [said, want] of [
  ["Θύμισέ μου να πάρω τον Γιώργο αύριο στις 6", "Να πάρω τον Γιώργο | 1/1 18:00 | true"],
  ["θύμισέ μου σε 20 λεπτά να βγάλω το φαγητό", "Να βγάλω το φαγητό | 31/12 15:40 | true"],
  ["remind me to call Anna in 20 minutes", "Call Anna | 31/12 15:40 | true"],
  ["Remind me to pay the rent tomorrow", "Pay the rent | 1/1 23:59 | false"],
  ["πρόσθεσε εργασία: Έλεγχος και δοκιμές", "Έλεγχος και δοκιμές | - | false"],
  ["Υπενθύμισέ μου τη συνάντηση την Παρασκευή στις 10:30", "Τη συνάντηση | 1/1 10:30 | true"],
  ["θύμισέ μου να πληρώσω στις 9 το πρωί", "Να πληρώσω | 1/1 09:00 | true"],
  ["θύμισέ μου το γυμναστήριο στις 7", "Το γυμναστήριο | 31/12 19:00 | true"],
  ["βάλε μια υπενθύμιση για το backup στις 19:00", "Το backup | 31/12 19:00 | true"],
  ["thimise mou na paw gym stis 7", "Na paw gym | 31/12 19:00 | true"],
  ["θύμισέ μου σε μισή ώρα το πλυντήριο", "Το πλυντήριο | 31/12 15:50 | true"],
]) check(`«${said}» → ${want}`, show(T.hearTask(said, now)) === want, show(T.hearTask(said, now)));
for (const said of ["τι ώρα είναι", "φτιάξε μου μια εικόνα", "τι είναι η σχετικότητα;", "θύμισέ μου", "άνοιξε τις εργασίες"]) check(`«${said}» is not a task`, T.hearTask(said, now) === null, show(T.hearTask(said, now)));

console.log("\n== today ==");
const task = (id, dueAt, done = false, timed = true) => ({ id, title: id, dueAt, timed, done, createdAt: new Date(2026, 11, 30).toISOString() });
const list = [task("later", new Date(2026, 11, 31, 20).toISOString()), task("tomorrow", new Date(2027, 0, 1, 9).toISOString()), task("late", new Date(2026, 11, 29, 9).toISOString()), task("someday", null, false, false), task("old", new Date(2026, 11, 29, 9).toISOString(), true), task("done", new Date(2026, 11, 31, 8).toISOString(), true)];
check("overdue first, then today's, then those with no day, then what is done; not tomorrow's", T.todayTasks(list, now).map((t) => t.id).join() === "late,later,someday,done", T.todayTasks(list, now).map((t) => t.id).join());
const at = new Date(2026, 11, 31, 20).getTime();
check("a reminder rings once, as its minute passes", T.ringing(list, at - 1000, at).map((t) => t.id).join() === "later" && T.ringing(list, at, at + 1000).length === 0);
check("a day with no hour does not ring, nor does a finished one", T.ringing([task("day", new Date(at).toISOString(), false, false), task("fin", new Date(at).toISOString(), true)], at - 1000, at).length === 0);

console.log("\n== what comes back from storage ==");
check("the table's names and the page's are one task", JSON.stringify(T.readTask({ id: "a", title: " x ", due_at: "2026-12-31T10:00:00Z", timed: true, done: false, created_at: "2026-12-30T10:00:00Z" })) === JSON.stringify({ id: "a", title: "x", dueAt: "2026-12-31T10:00:00.000Z", timed: true, done: false, createdAt: "2026-12-30T10:00:00.000Z" }));
check("anything else is no task", [null, 3, {}, { id: 1, title: "x" }, { id: "a", title: "  " }].every((x) => T.readTask(x) === null) && T.readTask({ id: "a", title: "x", dueAt: "soon" }).dueAt === null);

console.log(failures.length === 0 ? `\nALL PASS: ${pass} passed, 0 failed` : `\nFAILURES: ${failures.length}\n${failures.join("\n")}`);
process.exit(failures.length === 0 ? 0 : 1);
