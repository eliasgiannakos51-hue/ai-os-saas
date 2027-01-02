/*
 * SALES AS A BOARD (docs/BUILD-SPECS.md 3Δ Πωλήσεις, scenarios 1, 3, 6 and 7; the switch "sales-board").
 *
 * Run: node scripts/tests/sales-board.test.mjs
 *
 * What may be expected and between which two amounts, an amount as it is typed, who was left alone, and that an amount is
 * written in the finances once. On the screen: scripts/tests/sales-board.prodtest.mjs; the trigger: scripts/tests/lead-board.dbtest.mjs.
 */
import { readFileSync } from "node:fs";
import { loadTsLinked } from "./load-ts.mjs";
import { runWith } from "./lib/run-with.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const P = await loadTsLinked("src/lib/sales/pipeline.ts"), code = (p) => stripComments(readFileSync(p, "utf8"));
const route = code("src/app/api/sales/[id]/route.ts"), ui = code("src/components/sales/sales-board.tsx"), page = code("src/app/dashboard/[module]/page.tsx"), cron = code("src/app/api/cron/lead-reminders/route.ts");
const NOW = Date.parse("2027-01-20T10:00:00Z"), ago = (d) => new Date(NOW - d * 86_400_000).toISOString(), lead = (id, stage, value, more = {}) => ({ id, lead_name: id, stage, value, remind_at: null, touched_at: ago(1), next_steps: null, income_id: null, ...more });

console.log("\n== 1. an amount, as people type it ==");
const typed = { "1.200,50": 1200.5, "1,200.50": 1200.5, "1200 €": 1200, "1.200": 1200, "12,5": 12.5, "€ 99": 99, "0": 0, "1.234.567,89": 1234567.89 };
ok("with either mark, with its sign, and a thousand is a thousand", Object.entries(typed).every(([k, v]) => P.readValue(k) === v), Object.keys(typed).map((k) => P.readValue(k)));
ok("nothing typed is none, and what is no amount is refused", P.readValue("") === null && P.readValue(null) === null && P.readValue("  ") === null && ["πολλά", "-5", "1e9", "12 τεμάχια", "999999999999", {}, -1].every((v) => P.readValue(v) === undefined));

console.log("\n== 2. the columns ==");
const board = P.columnsOf([lead("a", "new", 100, { touched_at: ago(1) }), lead("b", "new", null, { touched_at: ago(9) }), lead("c", "new", 50, { remind_at: ago(-2) }), lead("d", "won", 480)]);
ok("six, in their order, each with what it is worth", board.map((c) => c.stage).join() === "new,contacted,meeting,proposal,won,lost" && board[0].sum === 150 && board[4].sum === 480);
ok("the next reminder first, then who was left alone longest", board[0].leads.map((l) => l.id).join() === "c,b,a");

console.log("\n== 3. what may be expected ==");
const chances = P.readChances({ new: 10, contacted: 20, meeting: 50, proposal: 60 });
const e = P.expectedOf([lead("a", "meeting", 1000), lead("b", "proposal", 500), lead("c", "won", 9999), lead("d", "lost", 9999), lead("e", "new", null)], chances);
ok("each worth times its chance, the open ones only", e.value === 800 && e.total === 1500 && e.counted === 2 && e.noValue === 1);
// 1000²·0.25 + 500²·0.24 = 310000, whose root is 556.8; 1.2816 of it is 713.6.
ok("the range is the one of the method, never under nothing or over the whole", e.low === 86 && e.high === 1500 && P.expectedOf([lead("a", "new", 100)], chances).low === 0);
ok("more contacts, a narrower range for the same money", (() => { const r = (x) => (x.high - x.low) / x.value, many = P.expectedOf(Array.from({ length: 40 }, (_, i) => lead(String(i), "meeting", 25)), chances), few = P.expectedOf(Array.from({ length: 4 }, (_, i) => lead(String(i), "meeting", 250)), chances); return many.value === few.value && r(many) < r(few); })());
ok("a chance of a hundred has no doubt in it, and nobody open brings nothing", (() => { const x = P.expectedOf([lead("a", "proposal", 500)], P.readChances({ proposal: 100 })); return x.low === 500 && x.high === 500 && P.expectedOf([], chances).value === 0; })());
ok("a chance that is none is the one it starts from", JSON.stringify(P.readChances({ new: 101, contacted: "50", meeting: 33.3, proposal: 0 })) === JSON.stringify({ new: 10, contacted: 20, meeting: 40, proposal: 0 }) && JSON.stringify(P.readChances(null)) === JSON.stringify(P.CHANCES));
ok("with one contact the screen gives no range, and says what is a guess of ours", /expected\.counted > 1 \? t\("range"/.test(ui) && /percent === CHANCES\[stage\] && <span>\{t\("assumed"\)\}/.test(ui));
ok("the person's own share is said from ten closed on, and not before", P.wonShare(Array.from({ length: 9 }, () => ({ stage: "won" }))) === null && JSON.stringify(P.wonShare([...Array.from({ length: 3 }, () => ({ stage: "won" })), ...Array.from({ length: 7 }, () => ({ stage: "lost" })), { stage: "new" }])) === JSON.stringify({ won: 3, closed: 10, percent: 30 }));

console.log("\n== 4. left alone ==");
const q = P.quietOf([lead("a", "new", 1, { touched_at: ago(14) }), lead("b", "proposal", 1, { touched_at: ago(40) }), lead("c", "new", 1, { touched_at: ago(13) }), lead("d", "won", 1, { touched_at: ago(90) }), lead("e", "new", 1, { touched_at: ago(90), remind_at: ago(-3) }), lead("f", "new", 1, { touched_at: ago(20), remind_at: ago(5) })], NOW);
ok("open, for two weeks, with no reminder ahead; the longest first", q.map((l) => `${l.id}${l.days}`).join() === "b40,f20,a14");
const notes = [], asked = [], rows = [["1", "u1", "Άννα"], ["2", "u1", "Καφέ Μύλος"], ["3", "u1", "Νίκος"], ["4", "u1", "Μαρία"], ["5", "u2", "Ξένος"]].map(([id, user_id, lead_name]) => ({ id, user_id, lead_name, remind_at: id === "4" ? "2027-02-01T00:00:00Z" : null }));
let missing = false, race = null; const told = new Set();
const admin = {
  auth: { admin: { getUserById: async (id) => ({ data: { user: { id, email: id } } }) } },
  from: () => {
    const c = { kind: "read", ids: null };
    const b = { select: () => b, in: (k, v) => { if (k === "id") c.ids = v; else asked.push([k, v]); return b; }, is: (k, v) => { asked.push([k, v]); return b; }, lt: (k, v) => { asked.push([k, v]); return b; }, not: () => b, order: () => b, limit: () => b, eq: () => b, update: () => { c.kind = "claim"; return b; },
      then: (done) => done(c.kind === "read" ? (missing ? { data: null, error: { code: "42703", message: "column leads.touched_at does not exist" } } : { data: rows.filter((r) => !told.has(r.id)), error: null }) : { data: c.ids.filter((id) => id !== race && !told.has(id) && told.add(id)).map((id) => ({ id })), error: null }) };
    return b;
  },
};
const { tellQuiet } = await runWith("src/lib/sales/quiet.ts", {
  "@/lib/flags/flags": { isFeatureOn: async (_, u) => u.id === "u1" }, "@/lib/email/email-locale": { emailLocaleFor: async () => "el", emailTranslator: () => (k, v) => `${k} ${JSON.stringify(v)}` },
  "@/lib/notifications/store": { createNotification: async (n) => { notes.push(n); } }, "@/lib/auth/suspended-accounts": { suspendedIn: () => "()" }, "@/lib/assistant/missing-table": { isMissingColumn: (e) => e?.code === "42703" }, "@/lib/sales/pipeline": P,
});
const first = await tellQuiet(admin, new Date(NOW), []), second = await tellQuiet(admin, new Date(NOW), []);
ok("one note for a person, with the names, and told once", first === 1 && second === 0 && notes.length === 1 && notes[0].userId === "u1" && ["Άννα", "Καφέ Μύλος", "Νίκος"].every((n) => notes[0].body.includes(n)) && /"count":3/.test(notes[0].title));
ok("not one with a reminder ahead, and nobody the switch is closed to", !JSON.stringify(notes).includes("Μαρία") && !JSON.stringify(notes).includes("Ξένος"));
ok("only the open ones, untouched since two weeks, not told of yet", asked.some(([k, v]) => k === "stage" && v.join() === "new,contacted,meeting,proposal") && asked.some(([k, v]) => k === "touched_at" && v === ago(14)) && asked.some(([k, v]) => k === "quiet_told_at" && v === null));
told.clear(); notes.length = 0; race = "2"; await tellQuiet(admin, new Date(NOW), []);
ok("one that another run told of a moment ago is not told again", notes.length === 1 && /"count":2/.test(notes[0].title) && !notes[0].body.includes("Μύλος"));
missing = true;
ok("before the table has it, nothing is told and nothing breaks; and what goes wrong keeps no reminder", (await tellQuiet(admin, new Date(NOW), []).catch(() => "broke")) === 0 && /tellQuiet\(admin, new Date\(now\), suspended\)\.catch\(/.test(cron) && cron.indexOf("createNotification(") < cron.indexOf("tellQuiet(admin"));

console.log("\n== 5. one contact, and the finances ==");
const posted = route.slice(route.indexOf("export async function POST"));
ok("only the person's own, behind the switch", (route.match(/\.eq\("user_id", a\.user\.id\)/g) ?? []).length >= 4 && /isFeatureOn\("sales-board", user\)/.test(route) && /financeSales && moduleConfig\.slug === "sales" && rows\.length > 0 && "touched_at" in rows\[0\]! && \(await isFeatureOn\("sales-board", user\)\)/.test(page));
ok("what is not sent stays as it is, and a contact that is closed rings no more", /if \(body\.value !== undefined\)/.test(route) && /if \(body\.nextSteps !== undefined\)/.test(route) && /body\.stage === "won" \|\| body\.stage === "lost"\) Object\.assign\(change, \{ remind_at: null/.test(route));
ok("only what was won goes in the finances, once, and the second of two presses takes its own back", /lead\.stage !== "won"/.test(posted) && /if \(lead\.income_id\) return/.test(posted) && /\.is\("income_id", null\)/.test(posted) && /if \(keepError \|\| !kept\) await a\.supabase\.from\("finance_entries"\)\.delete\(\)/.test(posted));
ok("no model is asked and nothing is sent to a contact", ![route, ui, code("src/lib/sales/quiet.ts")].some((s) => /runCompletion|chargedStep|resend|sendEmail|telegram/i.test(s)));

process.exit(end() > 0 ? 1 : 0);
