/*
 * WHAT IT BRINGS UP BY ITSELF — src/lib/assistant/nudges.ts and
 * src/lib/assistant/mail.ts (the owner, 2026-12-31: «να σου προτείνει πράγματα
 * από μόνος του», «δεν απάντησες στον τάδε»). Only what the account holds, one
 * at a time, once a day each.
 *
 * Run: node scripts/tests/assistant-nudges.test.mjs
 */
import { loadTs } from "./load-ts.mjs";

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
}

const N = await loadTs("src/lib/assistant/nudges.ts");
const M = await loadTs("src/lib/assistant/mail.ts");
const now = new Date(2026, 11, 31, 15, 0);
const at = (min) => new Date(now.getTime() + min * 60_000).toISOString();
const empty = { plan: "pro", credits: { left: 500, total: 1000 }, projects: [], missions: [], agents: [], log: [], actions: [], events: { connected: true, list: [] }, mail: null, memory: null, unread: 0, week: null };
const task = (title, min, more = {}) => ({ id: title, title, dueAt: min === null ? null : at(min), timed: true, done: false, createdAt: at(-9999), ...more });
const event = (title, min, allDay = false) => ({ title, start: at(min), allDay, place: null, link: null });
const kinds = (state, tasks = []) => N.nudges({ ...empty, ...state }, tasks, now).map((n) => n.kind).join();

console.log("== nothing to say ==");
check("a quiet account is left alone", kinds({}) === "" && N.nudges(null, [], now).length === 0);
check("what was not read is not guessed at", kinds({ credits: null, missions: null, agents: null, actions: null, events: null, mail: null }) === "");

console.log("\n== what it notices ==");
const soon = N.nudges({ ...empty, events: { connected: true, list: [event("Συνάντηση", 30)] } }, [], now);
check("an appointment in half an hour, and it offers to prepare", soon.length === 1 && soon[0].kind === "soon" && soon[0].minutes === 30 && soon[0].act.kind === "prepare");
check("…never carrying the invitation's words into the question", !JSON.stringify(soon[0].act).includes("Συνάντηση"));
check("not one that is hours away, about to start, or all day", kinds({ events: { connected: true, list: [event("α", 200)] } }) === "" && kinds({ events: { connected: true, list: [event("α", 2)] } }) === "" && kinds({ events: { connected: true, list: [event("α", 30, true)] } }) === "");
check("two things at one hour", kinds({ events: { connected: true, list: [event("α", 120), event("β", 130)] } }) === "clash");
const late = N.nudges(empty, [task("νέα", -10), task("παλιά", -600), task("έγινε", -700, { done: true }), task("χωρίς ώρα", null)], now);
check("late tasks, counted, the oldest named", late.length === 1 && late[0].kind === "late" && late[0].count === 2 && late[0].title === "παλιά");
check("an agent that keeps failing, not one that is paused", kinds({ agents: [{ id: "a", name: "Νέα", status: "failing" }] }) === "failing" && kinds({ agents: [{ id: "a", name: "Νέα", status: "paused" }] }) === "");
const mission = (days, more = {}) => ({ id: "m", goal: "Καφετέρια", status: "in_progress", done: 2, total: 5, updatedAt: at(-days * 1440), team: false, ...more });
check("a plan left halfway for days, until it is a month old", kinds({ missions: [mission(5)] }) === "stuck" && kinds({ missions: [mission(1)] }) === "" && kinds({ missions: [mission(40)] }) === "" && kinds({ missions: [mission(5, { status: "completed" })] }) === "" && kinds({ missions: [mission(5, { team: true })] }) === "");
check("a meeting's action that is due, not tomorrow's", kinds({ actions: [{ id: "1", what: "x", due: "2026-12-31", meeting: "m" }] }) === "action" && kinds({ actions: [{ id: "1", what: "x", due: "2027-01-01", meeting: "m" }] }) === "");
check("credits under a tenth; an account with none counted is not low", kinds({ credits: { left: 60, total: 1000 } }) === "credits" && kinds({ credits: { left: 100, total: 1000 } }) === "" && kinds({ credits: { left: 0, total: 0 } }) === "");
const all = N.nudges({ ...empty, events: { connected: true, list: [event("α", 30), event("β", 35)] }, mail: { waiting: [{ id: "t", from: "Άννα", subject: "Προσφορά", at: at(-3000), link: "https://mail.google.com/mail/u/0/#inbox/t" }] }, agents: [{ id: "a", name: "Νέα", status: "failing" }], credits: { left: 1, total: 1000 } }, [task("x", -5)], now);
check("the most pressing is first and the money last", all.map((n) => n.kind).join() === "soon,clash,late,mail,failing,credits", all.map((n) => n.kind).join());
check("everything it can do is on this list and nothing is done by itself", all.every((n) => ["open", "view", "prepare"].includes(n.act.kind)));

console.log("\n== it is not a nag ==");
const fresh = N.readNudgeLog(null, now);
const first = N.nextNudge(all, fresh, now);
check("the first is said", first?.kind === "soon");
const after = { at: now.getTime(), seen: [first.key] };
check("nothing more for fifteen minutes", N.nextNudge(all, after, new Date(now.getTime() + 14 * 60_000)) === null);
check("then the next one, not the same one", N.nextNudge(all, after, new Date(now.getTime() + 16 * 60_000))?.kind === "clash");
check("all of them said: silence", N.nextNudge(all, { at: 0, seen: all.map((n) => n.key) }, now) === null);
const tomorrow = new Date(now.getTime() + 86_400_000);
check("yesterday's are forgotten, today's kept", N.readNudgeLog({ at: 5, seen: after.seen }, tomorrow).seen.length === 0 && N.readNudgeLog({ at: 5, seen: after.seen }, now).seen.length === 1);
check("a broken note, or a clock in the future, starts clean", [null, 7, "x", { at: "a", seen: 3 }, { at: now.getTime() + 1e9, seen: [4, null] }].every((x) => { const l = N.readNudgeLog(x, now); return l.at === 0 && l.seen.length === 0; }));

console.log("\n== letters that wait ==");
const msg = (from, hours, more = {}, headers = []) => ({ id: "x", labelIds: ["INBOX"], internalDate: String(now.getTime() - hours * 3_600_000), payload: { headers: [{ name: "From", value: from }, { name: "Subject", value: "Προσφορά" }, ...headers] }, ...more });
const waits = (messages) => M.waitingIn("t1", messages, now.getTime());
const anna = waits([msg("Anna Pappa <anna@shop.gr>", 30)]);
check("a person wrote a day ago and nobody answered", anna?.from === "Anna Pappa" && anna.subject === "Προσφορά" && anna.link.endsWith("#inbox/t1"));
check("answered: the last letter is the person's own", waits([msg("anna@shop.gr", 60), msg("me@x.gr", 30, { labelIds: ["SENT"] })]) === null);
check("written again after the answer: it waits", waits([msg("me@x.gr", 60, { labelIds: ["SENT"] }), msg("anna@shop.gr", 30)])?.from === "anna@shop.gr");
check("this morning's is not late yet", waits([msg("anna@shop.gr", 3)]) === null);
for (const from of ["no-reply@bank.gr", "Shop <newsletter@shop.gr>", "GitHub <notifications@github.com>", "do-not-reply@x.gr", "MAILER-DAEMON@x.gr"]) check(`${from} is not waiting for anybody`, waits([msg(from, 30)]) === null);
check("nor a list or an automatic answer, by its own headers", waits([msg("Anna <anna@shop.gr>", 30, {}, [{ name: "List-Unsubscribe", value: "<x>" }])]) === null && waits([msg("Anna <anna@shop.gr>", 30, {}, [{ name: "Auto-Submitted", value: "auto-replied" }])]) === null && waits([msg("Anna <anna@shop.gr>", 30, {}, [{ name: "precedence", value: "bulk" }])]) === null);
check("nothing readable is nothing", waits([]) === null && waits([{}]) === null && waits([msg("", 30)]) === null);

console.log(failures.length === 0 ? `\nALL PASS: ${pass} passed, 0 failed` : `\nFAILURES: ${failures.length}\n${failures.join("\n")}`);
process.exit(failures.length === 0 ? 0 : 1);
