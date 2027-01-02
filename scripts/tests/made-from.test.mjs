#!/usr/bin/env node
/*
 * WHERE EVERYTHING CAME FROM (MASTER 4.1, docs/QUEUE.md Β.1; the switch "made-from").
 *
 * Run: node scripts/tests/made-from.test.mjs
 *
 * «Made from» that is wrong is worse than none: it says of somebody's letter that it came from a file that it never saw. So what is run here is when
 * an edge is written at all, whose it may be, what My Stuff reads back, and that nothing which counts a person's own links counts these.
 */
import { readFileSync, readdirSync } from "node:fs";
import { loadTsLinked } from "./load-ts.mjs";
import { runWith, smallTables } from "./lib/run-with.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const Sources = await loadTsLinked("src/lib/my-stuff/sources.ts");
const O = await runWith("src/lib/origin/origin.ts", { "@/lib/my-stuff/sources": Sources });
const id = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000001`;

console.log("\na thing, in a word");
ok("every kind that My Stuff knows, there and back", Sources.MY_STUFF_SOURCES.every((s) => JSON.stringify(O.readThing(O.thingWord({ kind: s.kind, id: id(1) }))) === JSON.stringify({ kind: s.kind, id: id(1) })));
ok("and nothing else", [null, "", "document", `:${id(1)}`, "document:1", `wallet:${id(1)}`, `document:${id(1)} or 1=1`, 7].every((w) => O.readThing(w) === null));

console.log("\nwhether it was made from what was sent");
const sent = "Πρόσκληση για τα εγκαίνια του νέου καταστήματος στη Θεσσαλονίκη, το Σάββατο στις επτά το απόγευμα, με μουσική και κεράσματα για όλους τους φίλους.";
const marks = O.marksOf(sent);
ok("as it was sent, with other spaces, with words around it", [sent, sent.replaceAll(" ", "\n"), `Κάν' το πιο σύντομο: ${sent}`].every((s) => O.stillIn(marks, s)));
ok("with one end of it cut off", O.stillIn(marks, sent.slice(0, 80)) && O.stillIn(marks, sent.slice(80)));
ok("and not when the words were thrown away and others were written", !O.stillIn(marks, "Γράψε μου ένα γράμμα για τον λογιστή μου") && !O.stillIn(marks, ""));
ok("a picture has no words, and is what it is", O.stillIn(O.marksOf(""), "οτιδήποτε"));

console.log("\nwhat this tab remembers");
const kept = new Map(), posts = [];
let where = "/dashboard/documents", now = 1_000_000;
const C = await runWith("src/lib/origin/carry.ts", { "@/lib/origin/origin": O });
Object.assign(globalThis, { sessionStorage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) }, window: { location: { get pathname() { return where; } } }, fetch: async (url, o) => { posts.push([url, JSON.parse(o.body)]); return { ok: true }; } });
const clock = Date.now; Date.now = () => now;
const doc = { kind: "document", id: id(1) }, deck = { kind: "slides", id: id(2) };
C.carry("/dashboard/presentations", doc, sent);
where = "/dashboard/presentations"; C.arrived(deck, sent);
ok("what is made where it was sent is tied to it", JSON.stringify(posts) === JSON.stringify([["/api/origin", { made: `slides:${id(2)}`, from: `document:${id(1)}` }]]), JSON.stringify(posts));
C.arrived({ kind: "slides", id: id(3) }, sent);
ok("once: the next one is not made from it", posts.length === 1);
C.carry("/dashboard/posts", doc, sent); C.arrived(deck, sent);
ok("what is made on another page is not, and what was sent still waits there", posts.length === 1 && kept.size === 1);
where = "/dashboard/posts"; C.arrived({ kind: "posts", id: id(4) }, "Κάτι άλλο, που δεν έχει σχέση");
ok("nor what is made of other words", posts.length === 1 && kept.size === 0);
C.carry("/dashboard/posts", doc, sent); now += 3 * 3_600_000; C.arrived({ kind: "posts", id: id(4) }, sent);
ok("nor hours later", posts.length === 1);
C.arrived(null); kept.set("ionexa-origin", "{"); C.arrived(deck, sent);
ok("a storage with rubbish in it breaks nothing", posts.length === 1);
Date.now = clock;

console.log("\nwhose it may be");
const at = (n) => `2027-01-0${n}T10:00:00.000Z`;
const store = {
  user_documents: [{ id: id(1), user_id: "a", title: "Πρόσκληση", updated_at: at(5) }, { id: id(5), user_id: "b", title: "Ξένο", updated_at: at(1) }],
  ai_presentations: [{ id: id(2), user_id: "a", title: "Εγκαίνια", slides: {}, updated_at: at(1) }], research_reports: [{ id: id(6), user_id: "a", topic: "Αγορά", status: "ready", updated_at: at(1) }],
  footage_projects: [{ id: id(7), user_id: "a", title: "Βίντεο", kind: "video" }, { id: id(8), user_id: "a", title: "Εκφώνηση", kind: "voice" }], entity_links: [],
};
let open = true, broken = false; const logged = [];
const small = smallTables(store), db = { from: (t) => { if (broken) throw new Error("down"); const q = small.from(t), insert = q.insert; if (insert) q.insert = (row) => insert({ created_at: at(3), ...row }); return q; } };
const S = await runWith("src/lib/origin/store.ts", { "@/lib/flags/flags": { isFeatureOn: async (k) => k === "made-from" && open }, "@/lib/log-error": { logApiError: (...a) => logged.push(a) }, "@/lib/my-stuff/sources": Sources, "@/lib/origin/origin": O });
const a = { id: "a" };
ok("one's own from one's own", (await S.recordOrigin(db, a, deck, doc)) && store.entity_links.length === 1 && store.entity_links[0].relationship_type === "made_from");
ok("...once", (await S.recordOrigin(db, a, deck, doc)) && store.entity_links.length === 1);
ok("not from another's, nor another's from one's own, nor from what is not there, nor from itself", !(await S.recordOrigin(db, a, deck, { kind: "document", id: id(5) })) && !(await S.recordOrigin(db, a, { kind: "document", id: id(5) }, deck)) && !(await S.recordOrigin(db, a, deck, { kind: "document", id: id(9) })) && !(await S.recordOrigin(db, a, doc, doc)) && store.entity_links.length === 1);
open = false; ok("nothing is written with the switch closed", !(await S.recordOrigin(db, a, deck, { kind: "research", id: id(6) })) && store.entity_links.length === 1); open = true;
broken = true; ok("a fault is written down, and what was made is made", (await S.recordOrigin(db, a, deck, doc)) === false && logged.length === 1); broken = false;

console.log("\nwhat My Stuff says");
await S.recordOrigin(db, a, deck, { kind: "research", id: id(6) }); await S.recordOrigin(db, a, { kind: "video", id: id(7) }, deck); await S.recordOrigin(db, a, { kind: "audio", id: id(8) }, doc);
const of = await S.originsOf(db, "a", deck), names = (l) => l.map((o) => o.title).sort().join();
ok("what it was made from, and what was made from it", names(of.madeFrom) === "Αγορά,Πρόσκληση" && names(of.usedIn) === "Βίντεο", JSON.stringify(of));
ok("...each with its own address, and as the kind that its row says", of.usedIn[0].href.startsWith("/dashboard/video-studio") && (await S.originsOf(db, "a", doc)).usedIn.find((o) => o.title === "Εκφώνηση").kind === "audio");
ok("the one that was changed after it was used says so, and no other", of.madeFrom.filter((o) => o.changed).map((o) => o.title).join() === "Πρόσκληση" && of.usedIn.every((o) => !o.changed));
ok("a minute of grace", !O.changedSince(at(1), "2027-01-01T10:00:50.000Z") && O.changedSince(at(1), "2027-01-01T10:02:00.000Z") && !O.changedSince(at(1), null));
store.ai_presentations.length = 0;
ok("what was deleted is not there", (await S.originsOf(db, "a", doc)).usedIn.every((o) => o.kind !== "slides"));
ok("and nobody else's is", JSON.stringify(await S.originsOf(db, "b", doc)) === JSON.stringify({ madeFrom: [], usedIn: [] }));

console.log("\nwho counts a person's own links");
const code = (f) => stripComments(readFileSync(f, "utf8"));
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []));
const reads = walk("src").flatMap((f) => [...code(f).matchAll(/\.from\("entity_links"\)((?:(?!\.from\()[^;]){0,600})/g)].filter((m) => /^\s*\.select\(/.test(m[1])).map((m) => ({ f, q: m[1] })));
const loose = reads.filter((r) => !/relationship_type", (?:MADE_FROM|IN_PROJECT)/.test(r.q));
ok("every reading of the links says which ones it means", reads.length >= 10 && loose.length === 0, loose.map((r) => `${r.f}: ${r.q.slice(0, 120)}`).join("\n"));

console.log("\nin the tools");
const tied = { "src/app/api/presentations/generate/route.ts": "slides", "src/app/api/research/[id]/document/route.ts": "research", "src/app/api/meetings/[id]/document/route.ts": "meetings", "src/app/api/whiteboard/slides/route.ts": "whiteboard", "src/app/api/data-analysis/[id]/report/route.ts": "analysis" };
for (const [f, kind] of Object.entries(tied)) ok(`${f} says what it was made from`, new RegExp(`recordOrigin\\([^;]*kind: "${kind}"`).test(code(f)));
const made = { "src/components/documents/documents-shell.tsx": "document", "src/components/presentations/presentations-shell.tsx": "slides", "src/components/posts/posts-shell.tsx": "posts", "src/components/translate/translate-stage.tsx": "translation", "src/components/video/video-stage.tsx": "video", "src/lib/website-builder/site-requests.ts": "site" };
for (const [f, kind] of Object.entries(made)) ok(`${f} ties what it makes to what was sent to it`, new RegExp(`arrived\\(\\{ kind: "${kind}"`).test(code(f)));
const send = await loadTsLinked("src/lib/my-stuff/send.ts"), where_ = { document: "document", slides: "slides", posts: "posts", translate: "translation", audio: "audio", site: "site" };
ok("every tool that My Stuff sends to is one of them", send.SEND_TARGETS.every((t) => where_[t.id] && (Object.values(made).includes(where_[t.id]) || code("src/components/audio/audio-stage.tsx").includes("arrived({ kind: speechKind"))));
const door = code("src/app/api/origin/route.ts");
ok("the address asks who, the switch, how often and both things, in that order", ["getUser()", 'isFeatureOn("made-from"', "checkRateLimit(", "readThing(body?.made)", "recordOrigin("].map((w) => door.indexOf(w)).every((n, i, all) => n > 0 && (i === 0 || n > all[i - 1])));

process.exit(end() > 0 ? 1 : 0);
