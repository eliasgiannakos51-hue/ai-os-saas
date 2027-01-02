/*
 * YOUR WEEK, IN CHAT (docs/BUILD-SPECS.md 3Γ Εβδομάδα, scenarios 1 to 4; the switch "week-note").
 *
 * Run: node scripts/tests/week-note.test.mjs
 *
 * On the screen and through the schedule: scripts/tests/week-note.prodtest.mjs; the wish: scripts/tests/week-note.dbtest.mjs.
 */
import { readFileSync } from "node:fs";
import { loadTsLinked } from "./load-ts.mjs";
import { runWith, smallTables } from "./lib/run-with.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const N = await loadTsLinked("src/lib/week/note.ts"), code = (p) => stripComments(readFileSync(p, "utf8")), el = JSON.parse(readFileSync("messages/el.json", "utf8"));
const send = code("src/lib/week/send.ts"), route = code("src/app/api/week/route.ts"), cron = code("src/app/api/cron/morning/route.ts"), settings = code("src/app/dashboard/settings/page.tsx"), sql = readFileSync("supabase/migrations/20270202000000_week_note.sql", "utf8").replace(/--.*$/gm, "");
const say = (at) => (k, v = {}) => { let s = k.split(".").reduce((o, x) => o[x], at); if (typeof s === "object") s = s[v.count === 1 ? "one" : "other"]; return Object.entries(v).reduce((t, [n, x]) => t.split(`{${n}}`).join(String(x)), s); };
const W = say(el.week.note), M = say(el.morning.note), o = { say: W, made: M, money: (n) => `${n} €`, number: String, day: (d) => d };
const week = (more = {}) => ({ ...structuredClone(N.NO_WEEK), ...more }), goal = (id, more = {}) => ({ id, goal: `Στόχος ${id}`, done: 0, steps: 3, next: `βήμα ${id}`, late: 0, measure: null, ...more }), measure = (more = {}) => ({ name: "Πελάτες", percent: 40, behind: false, over: false, done: false, look: false, aWeek: 3, by: "2027-03-01", ...more });
const next = (w) => N.nextOf(w, W, String, (d) => d).map((l) => l.text);

console.log("\n== 1. what the week had ==");
const full = week({ made: { documents: 2, slides: 0, images: 1, posts: 0, sites: 0 }, money: { income: 300, expense: 100, before: 200 }, contacts: { added: 2, won: 1, quiet: 0 }, meetings: { count: 1, open: null } });
ok("each thing once, in order, and nothing that was not there", JSON.stringify(N.weekLines(full, W, M, o.money, String).map((l) => l.text)) === JSON.stringify(["Έφτιαξες: 2 έγγραφα, 1 εικόνα.", "Μπήκαν 300 € και βγήκαν 100 €. Μπήκαν 50% περισσότερα από την προηγούμενη.", "Κερδήθηκε 1 επαφή.", "2 νέες επαφές.", "Κρατήθηκε 1 συνάντηση."]), N.weekLines(full, W, M, o.money, String).map((l) => l.text));
ok("with nothing the week before there is no comparison", N.weekLines(week({ money: { income: 300, expense: 0, before: 0 } }), W, M, o.money, String)[0].text === "Μπήκαν 300 € και βγήκαν 0 €.");
ok("less is said as less", N.weekLines(week({ money: { income: 50, expense: 0, before: 200 } }), W, M, o.money, String)[0].text.includes("75% λιγότερα"));
ok("a goal is said when it has a number or a step that was done", JSON.stringify(N.goalLines(week({ goals: [goal("α"), goal("β", { done: 1 }), goal("γ", { measure: measure() }), goal("δ", { measure: measure({ done: true }) })] }), W, String).map((l) => l.text)) === JSON.stringify(["Στόχος β: έγιναν 1 από τα 3 βήματα.", "Στόχος γ (Πελάτες): στο 40% του δρόμου.", "Στόχος δ (Πελάτες): τα κατάφερες."]));

console.log("\n== 2. three for the next one ==");
ok("what holds a goal back is first, with how much a week it takes", next(week({ goals: [goal("α"), goal("β", { measure: measure({ behind: true }) })] }))[0] === "Στόχος β: Πελάτες έμεινε πίσω. Θέλει 3 την εβδομάδα ως τις 2027-03-01.");
ok("a day that has gone, steps that are late, a number nobody looked at", next(week({ goals: [goal("α", { measure: measure({ over: true }) }), goal("β", { late: 2 }), goal("γ", { measure: measure({ look: true }) })] })).map((t) => t.slice(0, 22)).join("|") === "Στόχος α: πέρασε η μέρ|Στόχος β: πέρασε η μέρ|Στόχος γ: γράψε πόσο ε");
ok("never more than three, and the third is for what waits", (() => { const all = next(week({ goals: ["α", "β", "γ", "δ"].map((x) => goal(x)), contacts: { added: 0, won: 0, quiet: 2 } })); return all.length === 3 && all[0].startsWith("Στόχος α") && all[1].startsWith("Στόχος β") && all[2].includes("2 επαφές"); })());
ok("with no goals, what waits: contacts, what a meeting left open, no posts", next(week({ contacts: { added: 0, won: 0, quiet: 1 }, meetings: { count: 1, open: { what: "Η τιμή", id: "m1" } }, noPosts: true })).length === 3 && N.nextOf(week({ meetings: { count: 1, open: { what: "x", id: "m1" } } }), W, String, String)[0].href === "/dashboard/meetings?record=m1");
ok("one goal has its step too only after every other had its own", JSON.stringify(next(week({ goals: [goal("α", { late: 1 }), goal("β")] })).map((t) => t.slice(0, 8))) === JSON.stringify(["Στόχος α", "Στόχος β", "Στόχος α"]));
ok("one that was reached asks for nothing", next(week({ goals: [goal("α", { measure: measure({ done: true }) })] })).length === 0);

console.log("\n== 3. the message ==");
const text = N.weekMessage({ ...full, goals: [goal("α", { goal: "Αύξηση [τώρα](https://x.example) *π*", measure: measure() })] }, o);
ok("three parts, each line a press away", text.startsWith(`**${el.week.note.had}**\n\n- [`) && text.includes(`**${el.week.note.goals}**`) && text.includes(`**${el.week.note.ahead}**`) && text.includes("](/dashboard/mission?mission=α)"));
ok("what a person wrote is words, never a link or a mark of its own", text.includes("\\[τώρα\\](https://x.example) \\*π\\*") && !/[^\\]\]\(https/.test(text));
ok("a quiet week is one line and one thing to begin with", N.weekMessage(week(), o) === el.week.note.quiet && N.weekMessage(week({ goals: [goal("α"), goal("β")] }), o) === `${el.week.note.quiet}\n\n**${el.week.note.begin}**\n\n- [Στόχος α: το επόμενο βήμα είναι «βήμα α».](/dashboard/mission?mission=α)`);

console.log("\n== 4. when it goes ==");
const row = (more = {}) => ({ weekly: true, weekly_day: 1, weekly_hour: 9, last_week: null, ...more }), at = (date, time) => ({ date, time });
ok("on their day, at their hour and up to two after, once", N.isWeek(row(), at("2027-01-04", "09:00")) && N.isWeek(row(), at("2027-01-04", "10:59")) && ![[row(), "2027-01-04", "11:00"], [row(), "2027-01-04", "08:59"], [row(), "2027-01-05", "09:10"], [row({ last_week: "2027-01-04" }), "2027-01-04", "09:10"], [row({ weekly: false }), "2027-01-04", "09:10"]].some(([r, d, h]) => N.isWeek(r, at(d, h))) && N.isWeek(row({ weekly_day: 0, last_week: "2026-12-27" }), at("2027-01-03", "09:10")));
ok("a day of the week and an hour that is no night", N.readWeekday(0) === 0 && N.readWeekday(6) === 6 && N.readWeekday(7) === null && N.readWeekHour(5) === 5 && N.readWeekHour(22) === 22 && N.readWeekHour(23) === null && N.readWeekHour("9") === null && /weekly_day between 0 and 6 and weekly_hour between 5 and 22/.test(sql));

console.log("\n== 5. from the account's own rows ==");
const U = "u1", OTHER = "u2", now = new Date("2027-01-04T07:10:00Z"), on = (days) => new Date(now.getTime() - days * 86_400_000).toISOString(), m = (user_id, type, amount, days) => ({ id: `${user_id}-${days}-${type}`, user_id, type, amount, occurred_at: on(days), created_at: on(days), import_id: null });
const tables = {
  user_documents: [{ id: 1, user_id: U, created_at: on(2) }, { id: 2, user_id: U, created_at: on(9) }, { id: 3, user_id: OTHER, created_at: on(1) }],
  finance_entries: [m(U, "income", 300, 1), m(U, "income", 200, 8), m(U, "expense", 50, 3)],
  leads: [{ id: "l1", user_id: U, stage: "won", stage_changed_at: on(2), created_at: on(40), touched_at: on(2) }, { id: "l2", user_id: U, stage: "new", created_at: on(30), touched_at: on(20), remind_at: null }, { id: "l3", user_id: OTHER, stage: "new", created_at: on(1), touched_at: on(40) }],
  meetings: [{ id: "m1", user_id: U, created_at: on(1), outcome: { decisions: [], open: [{ what: "Η τιμή" }] } }],
  ai_missions: [{ id: "g1", user_id: U, goal: "Πελάτες", status: "in_progress", created_at: on(50), plan_steps: { steps: [{ text: "α", status: "completed" }, { text: "β", status: "pending", due: "2027-01-02" }] } }, { id: "g2", user_id: U, goal: "Παλιός", status: "done", created_at: on(60), plan_steps: null }],
  goal_measures: [{ goal_id: "g1", user_id: U, name: "Πελάτες", source: "typed", start_value: 0, target_value: 10, by_day: "2027-01-24", created_at: on(30), readings: [{ day: "2027-01-03", value: 1 }] }],
  generated_posts: [{ id: "p1", user_id: U, status: "done", created_at: on(20), posts: { posts: [{ at: on(3) }] } }], ai_presentations: [], generated_images: [], user_websites: [],
};
const store = { ...tables, morning_notes: [{ user_id: U, weekly: true, last_week: null, week_talk: null }], chat_conversations: [], chat_messages: [] }, went = [], gate = { on: true, paused: false }, admin = { ...smallTables(store), auth: { admin: { getUserById: async () => ({ data: { user: { id: U } } }) } } };
const { emailTranslator } = await loadTsLinked("src/lib/email/email-locale.ts").catch(() => ({ emailTranslator: null }));
const tr = emailTranslator ?? (() => { const t = (k, v) => say(el)(k, v); t.n = (k, c, v) => say(el)(k, { ...v, count: c }); return () => t; })();
const { weekOf, sendWeek } = await runWith("src/lib/week/send.ts", {
  "@/lib/supabase/admin": { createAdminClient: () => admin }, "@/lib/billing/problems": { isPaused: async () => gate.paused }, "@/lib/flags/flags": { isFeatureOn: async (k) => k === "week-note" && gate.on },
  "@/lib/business/profile": await loadTsLinked("src/lib/business/profile.ts"), "@/lib/format-number": await loadTsLinked("src/lib/format-number.ts"), "@/lib/email/email-locale": { emailLocaleFor: async () => "el", emailTranslator: tr },
  "@/lib/goals/measure": await loadTsLinked("src/lib/goals/measure.ts"), "@/lib/goals/measure-store": { countedFor: async () => null }, "@/lib/log-error": { logApiError: (...a) => went.push(["error", ...a]) }, "@/lib/meetings/outcome": await loadTsLinked("src/lib/meetings/outcome.ts"),
  "@/lib/morning/note": { readZone: (z) => z }, "@/lib/morning/send": { toTelegram: async (...a) => went.push(["telegram", a[3].length]) }, "@/lib/notifications/store": { createNotification: async (n) => went.push(["bell", n]) }, "@/lib/push/web-push": { sendPushToUser: async () => went.push(["push"]) },
  "@/lib/sales/pipeline": await loadTsLinked("src/lib/sales/pipeline.ts"), "@/lib/sales/stages": await loadTsLinked("src/lib/sales/stages.ts"), "@/lib/week/note": N,
});
const w = await weekOf(smallTables(store), U, { now, timezone: "Europe/Athens" }).catch((e) => ({ error: String(e?.stack ?? e).slice(0, 400) }));
ok("what was made and the money of seven days, and of the seven before", w.made?.documents === 1 && w.money?.expense === 50 && w.money?.income === 300 && w.money?.before === 200, w);
ok("the contacts, and who has gone quiet", w.contacts?.won === 1 && w.contacts?.quiet === 1 && w.contacts?.added === 0, w.contacts);
ok("the goals that are going, with their number and what is late", w.goals?.length === 1 && w.goals[0].measure?.behind === true && w.goals[0].late === 1 && w.goals[0].next === "β", w.goals);
ok("who writes posts and has none ahead", w.noPosts === true);
ok("the same in the settings, before anybody turns it on", /showWeek\(a\.supabase, a\.userId/.test(route));
ok("every query names the account", (send.match(/\.from\("(?!morning_notes|chat_)/g) ?? []).length > 0 && send.split("\n").filter((l) => /db\.from\(/.test(l)).every((l) => /\.eq\("user_id", userId\)/.test(l)));

console.log("\n== 6. how it goes ==");
const mine = (more = {}) => ({ user_id: U, weekly: true, weekly_day: 1, weekly_hour: 9, timezone: "Europe/Athens", telegram: false, last_week: null, week_talk: store.morning_notes[0].week_talk, ...more });
const first = await sendWeek(mine(), now), said = store.chat_messages[0];
ok("a message of their own talk in Chat, and a word in the bell that opens it", first === "sent" && store.chat_conversations.length === 1 && store.chat_conversations[0].title === el.week.title && said.role === "assistant" && said.user_id === U && said.content.includes(el.week.note.had) && went.some((x) => x[0] === "bell" && x[1].url === `/dashboard/chat?c=${store.chat_conversations[0].id}`) && !went.some((x) => x[0] === "error"), { first, went });
ok("twice in one day it is one message", (await sendWeek(mine(), now)) === "taken" && store.chat_messages.length === 1);
store.morning_notes[0].last_week = "2026-12-28";
ok("the next one is in the same talk, and in Telegram when they asked", (await sendWeek(mine({ telegram: true }), now)) === "sent" && store.chat_conversations.length === 1 && store.chat_messages.length === 2 && went.some((x) => x[0] === "telegram"));
store.morning_notes[0].last_week = null; store.chat_conversations.length = 0;
ok("a talk that they deleted is begun again", (await sendWeek(mine(), now)) === "sent" && store.chat_conversations.length === 1 && store.morning_notes[0].week_talk === store.chat_conversations[0].id);
store.morning_notes[0].last_week = null; gate.on = false; const shut = await sendWeek(mine(), now); gate.on = true; gate.paused = true;
ok("closed, or paused, nothing goes and the day is not taken", shut === "not_due" && (await sendWeek(mine(), now)) === "not_due" && store.morning_notes[0].last_week === null);
ok("the day is taken first, in one statement that only one run wins", send.indexOf(".update({ last_week: local.date })") > 0 && send.indexOf(".update({ last_week: local.date })") < send.indexOf("await weekOf(admin") && /last_week\.is\.null,last_week\.neq\.\$\{local\.date\}/.test(send) && /if \(!mine\?\.length\) return "taken";/.test(send));
ok("a suspended account gets none", /\.eq\("weekly", true\)[^;]*\.not\("user_id", "in", suspendedIn\(suspended\)\)/.test(cron));
ok("before its migration the mornings go on, and the setting says that it is not ready", (cron.match(/if \(isMissingColumn\(error\)\) return 0;/g) ?? []).length === 2 && /isMissingTable\(error\) \|\| isMissingColumn\(error\)\) return no\("not_ready", 503\)/.test(route));
ok("the person may write the wish, and not when it went or to which talk", /grant insert \(weekly, weekly_day, weekly_hour\), update \(weekly, weekly_day, weekly_hour\)/.test(sql) && !/grant[^;]*(last_week|week_talk)/.test(sql) && /weekly boolean not null default false/.test(sql));
ok("no model and no charge, behind the switch", ![send, route].some((c) => /runCompletion|chargedStep|reserveCredits/.test(c)) && /isFeatureOn\("week-note", user\)\) && <WeekSettings \/>/.test(settings) && /isFeatureOn\("week-note", user\)\) \? \{ supabase/.test(route));
process.exit(end() > 0 ? 1 : 0);
