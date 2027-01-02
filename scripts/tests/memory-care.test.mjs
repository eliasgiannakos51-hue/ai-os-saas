#!/usr/bin/env node
/*
 * A MEMORY THAT KNOWS WHAT MAY HAVE CHANGED (docs/BUILD-SPECS.md 2.2, scenarios 6 and 7; docs/QUEUE.md 1.2; the switch "memory-care").
 *
 * Run: node scripts/tests/memory-care.test.mjs
 *
 * A line that steps aside is a line that no tool is told any more, so what is run here is what may put one aside: which older lines are even asked about,
 * what of a model's answer is listened to, and that it is never one of somebody else's. What the database itself refuses is in memory-care.dbtest.mjs.
 */
import { readFileSync } from "node:fs";
import { loadTsLinked } from "./load-ts.mjs";
import { runWith, smallTables } from "./lib/run-with.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const C = await loadTsLinked("src/lib/memory/care.ts");
const NOW = Date.parse("2027-01-02T10:00:00Z"), ago = (days) => new Date(NOW - days * 86_400_000).toISOString();

console.log("\nwhat may have changed");
ok("what was said half a year ago, and not what was said last month", C.mayHaveChanged({ lastSeenAt: ago(181) }, NOW) && !C.mayHaveChanged({ lastSeenAt: ago(179) }, NOW));
ok("...unless its person said since then that it holds", !C.mayHaveChanged({ lastSeenAt: ago(400), confirmedAt: ago(10) }, NOW) && C.mayHaveChanged({ lastSeenAt: ago(400), confirmedAt: ago(200) }, NOW));
ok("a line with no date is not called old", !C.mayHaveChanged({ lastSeenAt: "" }, NOW));
const P = await loadTsLinked("src/lib/chat/memory-prompt.ts"), line = (o) => P.buildMemoryPromptAddition([{ text: "Έχει δύο καταστήματα", timesSeen: 1, lastSeenAt: new Date().toISOString(), ...o }]);
const old = new Date(Date.now() - 200 * 86_400_000).toISOString();
ok("the model is told «ίσως έχει αλλάξει», and what to do with it", /ίσως έχει αλλάξει\)/.test(line({ lastSeenAt: old })) && /μην το λες ως σίγουρο/.test(line({ lastSeenAt: old })));
ok("...and not a word of it when nothing has", !/ίσως έχει αλλάξει/.test(line({})) && !/ίσως έχει αλλάξει/.test(line({ lastSeenAt: old, confirmedAt: new Date().toISOString() })));
ok("what its person confirmed is not «said once»", /το επιβεβαίωσε/.test(line({ confirmedAt: new Date().toISOString() })) && /μία φορά\)/.test(line({})));

console.log("\nwhich older lines are asked about");
const L = (...t) => t.map((text, i) => ({ id: `m${i}`, text })), near = (fresh, ...older) => C.rivalsOf({ id: "new", text: fresh }, L(...older)).map((r) => r.text);
ok("where somebody lives, in other words", near("Μετακόμισε στη Θεσσαλονίκη", "Μένει στην Αθήνα", "Του αρέσει το τσάι").join() === "Μένει στην Αθήνα" && near("Moved to Lyon", "Lives in Paris").length === 1);
ok("the same count, the same preference, the same name", near("Έχει τρία καταστήματα", "Έχει δύο καταστήματα").length === 1 && near("Προτιμά αναλυτικές απαντήσεις", "Προτιμά σύντομες απαντήσεις").length === 1 && near("Το κατάστημα λέγεται Αστέρι", "Το κατάστημα λέγεται Φεγγάρι").length === 1);
ok("nothing in common is nothing asked, and nothing paid", near("Ο χρήστης είναι χορτοφάγος", "Ο χρήστης είναι από την Κρήτη", "Ο χρήστης έχει σκύλο").length === 0);
ok("never the line itself, and never more than eight", C.rivalsOf({ id: "m0", text: "Μένει στην Αθήνα" }, L("Μένει στην Αθήνα")).length === 0 && near("Έχει τρία καταστήματα", ...Array.from({ length: 20 }, (_, i) => `Έχει ${i} καταστήματα`)).length === C.MOST_RIVALS);
ok("the closest first", near("Το κατάστημα στην Πάτρα ανοίγει στις οκτώ", "Το κατάστημα έχει πάρκινγκ", "Το κατάστημα στην Πάτρα ανοίγει στις εννιά")[0] === "Το κατάστημα στην Πάτρα ανοίγει στις εννιά");

console.log("\nwhat of an answer is listened to");
const three = L("α", "β", "γ"), said = (a) => C.readRivals(a, three).map((x) => x.text).join("");
ok("numbers", said("2") === "β" && said(" 1, 3 ") === "αγ" && said("3.") === "γ" && said("2,2") === "β");
ok("and nothing that is not only numbers, or that is not one of them", ["NONE", "", "4", "0", "1, 4", "all", "1 and 2", "The answer is 2", "-1", "1;2"].every((a) => said(a) === ""));

console.log("\nwhat steps aside");
let answer = "1", asked = [], moved = [], logged = 0, fail = null, open = true, toldRows = [];
const store = { chat_memory: [{ id: "m1", user_id: "a", memory_text: "Μένει στην Αθήνα", last_seen_at: "1" }, { id: "m2", user_id: "a", memory_text: "Πίνει τσάι", last_seen_at: "2" }, { id: "x1", user_id: "b", memory_text: "Μένει στη Λάρισα", last_seen_at: "3" }, { id: "new", user_id: "a", memory_text: "Μετακόμισε στη Θεσσαλονίκη", last_seen_at: "4" }] };
const small = smallTables(store), db = { from: (t) => small.from(t), rpc: async (name, args) => { if (fail) return { data: null, error: fail }; moved.push([name, args]); return { data: 1, error: null }; } };
const S = await runWith("src/lib/memory/settle.ts", {
  "@/lib/ai/providers/complete": { runCompletion: async (r) => { asked.push(r); return answer === null ? { ok: false } : { ok: true, text: answer, usage: {}, model: "small" }; } },
  "@/lib/ai-models": { CLASSIFIER_MODEL: "small" }, "@/lib/flags/flags": { isFeatureOn: async (k) => k === "memory-care" && open },
  "@/lib/health/classify": await loadTsLinked("src/lib/health/classify.ts"), "@/lib/log-error": { logApiError: () => { logged += 1; } }, "@/lib/memory/care": C,
  "@/lib/supabase/admin": { createAdminClient: () => ({ rpc: async (name, args) => { if (fail) return { data: null, error: fail }; toldRows.push([name, args]); return { data: 1, error: null }; } }) },
});
const fresh = { id: "new", text: "Μετακόμισε στη Θεσσαλονίκη" }, costs = { n: 0, record() { this.n += 1; } };
ok("the older line that the new one replaced, by both their numbers", (await S.settleRivals({ supabase: db, userId: "a", fresh, costs })) === 1 && JSON.stringify(moved) === JSON.stringify([["memory_put_aside", { p_old: ["m1"], p_new: "new" }]]) && costs.n === 1, JSON.stringify(moved));
ok("only the person's own lines were shown", asked.length === 1 && !JSON.stringify(asked[0].messages).includes("Λάρισα") && JSON.stringify(asked[0].messages).includes("Αθήνα"));
answer = "NONE"; ok("both hold: nothing moves", (await S.settleRivals({ supabase: db, userId: "a", fresh })) === 0 && moved.length === 1);
answer = null; ok("no answer: nothing moves", (await S.settleRivals({ supabase: db, userId: "a", fresh })) === 0 && moved.length === 1);
asked = []; ok("nothing to ask about: no model", (await S.settleRivals({ supabase: db, userId: "a", fresh: { id: "new", text: "Κολυμπάει" } })) === 0 && asked.length === 0);
answer = "1"; fail = { code: "PGRST202" }; ok("before the migration: nothing moves, and it is no fault", (await S.settleRivals({ supabase: db, userId: "a", fresh })) === 0 && logged === 0);
fail = { code: "XX000" }; ok("a fault is written down, and the message goes on", (await S.settleRivals({ supabase: db, userId: "a", fresh })) === 0 && logged === 1); fail = null;

console.log("\nwho was told");
await S.tellMemories({ id: "a" }, ["m1", undefined, null, "m2"], "website");
ok("the tool, and the lines that it was told", JSON.stringify(toldRows) === JSON.stringify([["memory_told", { p_user: "a", p_ids: ["m1", "m2"], p_surface: "website" }]]));
open = false; await S.tellMemories({ id: "a" }, ["m1"], "website"); open = true; await S.tellMemories({ id: "a" }, [], "website");
ok("nothing with the switch closed, and nothing for nothing", toldRows.length === 1);
fail = { code: "PGRST202" }; logged = 0; await S.tellMemories({ id: "a" }, ["m1"], "posts"); ok("before the migration there is nowhere to write it", logged === 0); fail = null;
const code = (f) => stripComments(readFileSync(f, "utf8"));
const readers = { "src/app/api/websites/generate/process/route.ts": "website", "src/app/api/presentations/generate/route.ts": "presentation", "src/app/api/presentations/[id]/edit/route.ts": "presentation", "src/app/api/posts/generate/route.ts": "posts", "src/app/api/documents/generate/route.ts": "document", "src/app/api/documents/[id]/edit/route.ts": "document", "src/app/api/coding/run/route.ts": "coding", "src/app/api/coding/change/route.ts": "coding", "src/app/api/coding/helpers/route.ts": "coding", "src/lib/agents/execute-agent.ts": "agent" };
for (const [f, surface] of Object.entries(readers)) { const calls = code(f).match(/memoryPromptFor\(/g) ?? [], named = code(f).match(new RegExp(`\\{ user, surface: "${surface}" \\}\\)`, "g")) ?? []; ok(`${f} says that it is the one who reads`, calls.length > 0 && named.length === calls.length); }
const chat = code("src/app/api/chat/route.ts");
ok("Chat says only what its answer leaned on", /memoriesUsed = citedMemories\(memories, finished\.cited\);\s*await tellMemories\(user, memoriesUsed\.map\(\(m\) => m\.id\), "chat"\);/.test(chat) && /care: await isFeatureOn\("memory-care", user\)/.test(chat));
const sql = readFileSync("supabase/migrations/20270124000000_memory_care.sql", "utf8"), surfaces = /surface in \(([^)]+)\)/.exec(sql)[1].match(/'(\w+)'/g).map((s) => s.slice(1, -1)).sort();
ok("the database takes every name that a tool gives itself", [...new Set([...Object.values(readers), "chat"])].sort().join() === surfaces.join(), surfaces.join());

process.exit(end() > 0 ? 1 : 0);
