#!/usr/bin/env node
/*
 * A SHEET, A BOARD AND A DECK WRITTEN BY SEVERAL PEOPLE AT ONCE (docs/QUEUE.md CO51.1, 2027-01-02).
 *
 * Run: node scripts/tests/team-things.test.mjs
 *
 * The arithmetic is run, not read: lib/team/tree.ts and lib/team/sheet.ts are given thousands of pairs of changes made by chance, and every
 * word and number that either of the two wrote has to be there afterwards, in the row that it was written in.
 */
import { readFileSync } from "node:fs";
import { loadTs, loadTsLinked } from "./load-ts.mjs";
import { runWith, smallTables } from "./lib/run-with.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const T = await loadTsLinked("src/lib/team/tree.ts"), S = await loadTsLinked("src/lib/team/sheet.ts"), M = await loadTsLinked("src/lib/sheets/move.ts");
const same = (a, b) => T.alike(a, b), named = (n) => `Sheet${n}`;
/** The same numbers every time: a run that fails is the run that is mended. */
const dice = (seed) => { let x = seed >>> 0 || 1; return (n) => { x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0; return x % n; }; };

console.log("\na thing made of parts");
const j = (was, mine, theirs, words = true) => T.joined(was, mine, theirs, { words });
ok("what one of them alone changed is taken as it is", same(j({ a: 1, b: 2 }, { a: 5, b: 2 }, { a: 1, b: 7 }), { a: 5, b: 7 }));
ok("a part that one took out and the other left is out; one that the other changed stays", same(j({ a: 1, b: 2 }, { b: 2 }, { a: 1, b: 2, c: 3 }), { b: 2, c: 3 }) && same(j({ a: 1 }, {}, { a: 2 }), { a: 2 }) && same(j({ a: 1 }, { a: 2 }, {}), { a: 2 }));
ok("two forms of a line of words are one line with both", j("Παράδοση Παρασκευή", "Παράδοση Παρασκευή πρωί", "Γρήγορη παράδοση Παρασκευή") === "Γρήγορη παράδοση Παρασκευή πρωί", j("Παράδοση Παρασκευή", "Παράδοση Παρασκευή πρωί", "Γρήγορη παράδοση Παρασκευή"));
ok("...and where halves would mean nothing, the one who came second", j("=A1", "=A1+1", "=A1*2", false) === "=A1+1");

console.log("\na board: its notes and arrows, each with its name");
const note = (id, text, x = 0) => ({ id, kind: "note", x, y: 0, text }), base = [note("a", "ένα"), note("b", "δύο"), note("c", "τρία")];
ok("one moves a note and the other writes in it: both", same(j(base, [note("a", "ένα", 90), base[1], base[2]], [note("a", "ένα και μισό"), base[1], base[2]]), [note("a", "ένα και μισό", 90), base[1], base[2]]));
ok("a note from each is two notes, and the same one is one", j(base, [...base, note("m", "δικό μου")], [...base, note("t", "δικό τους")]).map((i) => i.id).sort().join() === "a,b,c,m,t" && j(base, [...base, note("n", "ίδιο")], [...base, note("n", "ίδιο")]).length === 4);
ok("a note that one took out while the other wrote in it stays", j(base, base.slice(1), [note("a", "άλλαξε"), base[1], base[2]]).some((i) => i.text === "άλλαξε") && j(base, base.slice(1), base).every((i) => i.id !== "a"));
ok("an order that one of them alone changed is the order", j(base, [base[2], base[0], base[1]], [base[0], note("b", "δύο!"), base[2]]).map((i) => i.id).join() === "c,a,b");

console.log("\na deck: its slides have no names");
const slide = (title, ...bullets) => ({ layout: "bullets", title, bullets, notes: "" }), deck = [slide("Ποιοι είμαστε", "Φούρνος από το 1982", "Δύο μαγαζιά"), slide("Τι ζητάμε", "Τριάντα χιλιάδες"), slide("Ευχαριστούμε")];
const two = j(deck, [deck[0], slide("Τι ζητάμε", "Τριάντα χιλιάδες", "Σε δύο δόσεις"), deck[2]], [slide("Ποιοι είμαστε", "Φούρνος από το 1982", "Τρία μαγαζιά"), deck[1], slide("Η ομάδα", "Τέσσερα άτομα"), deck[2]]);
ok("a slide that one put in, and lines that each of them wrote on others", two.length === 4 && two[1].bullets.join() === "Τριάντα χιλιάδες,Σε δύο δόσεις" && two[0].bullets[1] === "Τρία μαγαζιά" && two[2].title === "Η ομάδα", JSON.stringify(two));
ok("the same slide written by both keeps what each wrote", (() => { const r = j(deck, [slide("Ποιοι είμαστε εμείς", ...deck[0].bullets), deck[1], deck[2]], [slide("Ποιοι είμαστε", "Φούρνος από το 1982", "Δύο μαγαζιά", "Σαράντα χρόνια"), deck[1], deck[2]]); return r.length === 3 && r[0].title === "Ποιοι είμαστε εμείς" && r[0].bullets.includes("Σαράντα χρόνια"); })());

console.log("\na sheet: rows first, then cells");
const sj = (b, m, t) => S.joinedBooks(b, m, t, named), put = (books, n, cells) => ({ ...books, [n]: { ...books[n], ...cells } });
const book = { 1: { A1: "Είδος", B1: "Τιμή", A2: "Ψωμί", B2: "1.5", A3: "Κουλούρι", B3: "0.7", B4: "=SUM(B2:B3)" } };
ok("two cells by two people", same(sj(book, put(book, 1, { B2: "1.6" }), put(book, 1, { B3: "0.8" })), put(book, 1, { B2: "1.6", B3: "0.8" })));
ok("the same cell by both has what the one who came second wrote", sj(book, put(book, 1, { B2: "9" }), put(book, 1, { B2: "8" }))[1].B2 === "9");
const pushed = put(M.reshape(book, 1, named, "row", 3, 1), 1, { A3: "Τυρόπιτα", B3: "2" });
const met = sj(book, put(book, 1, { B3: "0.8", C3: "νέα τιμή" }), pushed);
ok("a row that one put in takes the other's change along with its own row, and the sum follows", met[1].B4 === "0.8" && met[1].C4 === "νέα τιμή" && met[1].A3 === "Τυρόπιτα" && met[1].B3 === "2" && met[1].B5 === "=SUM(B2:B4)", JSON.stringify(met));
ok("...whoever of the two came second", same(sj(book, pushed, put(book, 1, { B3: "0.8", C3: "νέα τιμή" })), met));
const out = sj(book, M.reshape(book, 1, named, "row", 2, -1), put(book, 1, { C2: "στο πρωινό" }));
ok("a row that one took out while the other wrote in it stays", out[1].A2 === "Ψωμί" && out[1].C2 === "στο πρωινό" && out[1].A3 === "Κουλούρι", JSON.stringify(out));
const chart = (id) => ({ id, sheet: 1, kind: "bar", title: id, categories: "A2:A3", series: [{ name: "x", values: "B2:B3" }] }), X = await loadTsLinked("src/lib/sheets/extras.ts"), withChart = (b, ...ids) => X.withExtras(b, { title: "", names: {}, charts: ids.map(chart) });
ok("a chart from each is two charts", X.readExtras(sj(withChart(book), withChart(book, "one"), withChart(book, "two"))).charts.map((c) => c.id).sort().join() === "one,two");
ok("what changed is said cell by cell", JSON.stringify(S.cellsChanged(book, put(book, 1, { B2: "1.6", C1: "Σημείωση" }), named, 10)) === JSON.stringify([{ was: "", now: "C1: Σημείωση" }, { was: "B2: 1.5", now: "B2: 1.6" }]));

// BY CHANCE. Each row has a name of its own in A, which nobody writes over; one of the two writes in B and C, the other in D and E, and F reads
// B of its own row. So the two never write in the same cell, and nothing may be lost: every word is found in the row it was written in.
const COLS = { mine: ["B", "C"], theirs: ["D", "E"] }, lastRow = (s) => Math.max(0, ...Object.keys(s).map((r) => Number(r.match(/\d+/)[0])));
function edits(books, who, roll, tag) {
  let b = books;
  for (let i = 0, n = 1 + roll(5); i < n; i++) {
    const rows = lastRow(b[1]), at = 1 + roll(Math.max(1, rows)), what = roll(10);
    if (what < 6) b = put(b, 1, { [`${COLS[who][roll(2)]}${at}`]: `${tag}${i}` });
    else if (what < 8) { b = M.reshape(b, 1, named, "row", at, 1); b = put(b, 1, { [`A${at}`]: `new-${tag}${i}`, [`${COLS[who][0]}${at}`]: `${tag}${i}`, [`F${at}`]: `=B${at}` }); }
    else if (rows > 3) b = M.reshape(b, 1, named, "row", at, -1);
  }
  return b;
}
const rowsBy = (s) => { const r = new Map(); for (const [ref, v] of Object.entries(s)) { const [, c, n] = /^([A-Z]+)(\d+)$/.exec(ref); if (!r.has(n)) r.set(n, {}); r.get(n)[c] = v; } return [...r.entries()]; };
const wrong = { lost: [], row: [], formula: [], alone: [], back: [] };
const TIMES = 3000;
for (let seed = 1; seed <= TIMES; seed++) {
  const roll = dice(seed * 7919), rows = 3 + roll(6), start = { 1: Object.fromEntries(Array.from({ length: rows }, (_, i) => [[`A${i + 1}`, `row${i}`], [`F${i + 1}`, `=B${i + 1}`], ...(roll(2) ? [[`B${i + 1}`, `b${i}`]] : []), ...(roll(2) ? [[`D${i + 1}`, `d${i}`]] : [])]).flat()) };
  const mine = edits(start, "mine", roll, "m"), theirs = edits(start, "theirs", roll, "t"), all = sj(start, mine, theirs), by = new Map(rowsBy(all[1]).map(([n, r]) => [r.A, { ...r, n }]));
  if (!same(sj(start, mine, start), mine) || !same(sj(start, start, theirs), theirs) || !same(sj(start, mine, mine), mine)) wrong.alone.push(seed);
  for (const side of [mine, theirs]) for (const [, r] of rowsBy(side[1])) for (const [c, v] of Object.entries(r)) {
    if (!/^[mt]\d+$/.test(v)) continue;
    const there = by.get(r.A);
    if (!there) wrong.lost.push(seed); else if (there[c] !== v) wrong.row.push(seed);
  }
  for (const [n, r] of rowsBy(all[1])) if (r.F && r.F !== `=B${n}`) wrong.formula.push(seed);
  // A row that one took out and the other left alone is out.
  const names = (b) => new Set(rowsBy(b[1]).map(([, r]) => r.A)), has = (b, a) => JSON.stringify(rowsBy(b[1]).find(([, r]) => r.A === a)?.[1] ?? null), face = (s) => s.replace(/=B\d+/g, "=B");
  for (const a of names(start)) { const inM = names(mine).has(a), inT = names(theirs).has(a); if (inM !== inT && face(has(inM ? mine : theirs, a)) === face(has(start, a)) && by.has(a)) wrong.back.push(seed); }
}
ok(`${TIMES} pairs by chance: what each wrote is there`, wrong.lost.length === 0, `${wrong.lost.length}: ${[...new Set(wrong.lost)].slice(0, 8)}`);
ok("...in the row that it was written in", wrong.row.length === 0, `${wrong.row.length}: ${[...new Set(wrong.row)].slice(0, 8)}`);
ok("...every formula reads its own row", wrong.formula.length === 0, `${wrong.formula.length}: ${[...new Set(wrong.formula)].slice(0, 8)}`);
ok("...what one of them alone did is exactly that", wrong.alone.length === 0, `${wrong.alone.length}: ${wrong.alone.slice(0, 8)}`);
ok("...and a row that was taken out does not come back", wrong.back.length === 0, `${wrong.back.length}: ${[...new Set(wrong.back)].slice(0, 8)}`);

console.log("\na long sheet, and where a row went");
{
  const rows = 9000, cells = {};
  for (let n = 1; n <= rows; n++) Object.assign(cells, { [`A${n}`]: `item ${n}`, [`B${n}`]: String((n * 37) % 500), [`D${n}`]: `=B${n}*2`, [`E${n}`]: n % 3 ? "yes" : "no" });
  const base = { 1: cells }, mine = M.reshape(base, 1, named, "row", 5, 1), theirs = { 1: { ...cells, [`B${rows - 3}`]: "999", B7: "1" } }, t0 = performance.now(), all = S.joinedBooks(base, mine, theirs, named), took = performance.now() - t0;
  ok("nine thousand rows with one put in, and two cells that the other wrote: each in its row", all[1][`B${rows - 2}`] === "999" && all[1].B8 === "1" && all[1].A8 === "item 7" && all[1][`A${rows + 1}`] === `item ${rows}` && all[1][`D${rows + 1}`] === `=B${rows + 1}*2`);
  ok(`...in less time than anybody notices (${took.toFixed(0)} ms; the limit is 4,000, for a slow machine)`, took < 4_000);
  const said = S.cellsChanged(base, all, named, 200);
  ok("...and what is said to have changed is those two, not the rows under them", said.length === 2 && said[0].was === "B7: 259" && said[0].now === "B8: 1" && said[1].now === `B${rows - 2}: 999`, JSON.stringify(said).slice(0, 300));
  const to = S.wentTo(cells, mine[1], "row");
  ok("whoever is in a cell under the new row goes down with it; above it, stays", to(3) === 3 && to(5) === 6 && to(rows) === rows + 1 && to(rows + 40) === rows + 41);
  const out = S.wentTo(cells, M.reshape(base, 1, named, "row", 5, -1)[1], "row");
  ok("a row that is out is nowhere", out(5) === -1 && out(6) === 5);
}

console.log("\nread back, joined and said, as the page and the server ask for it");
const G = await loadTsLinked("src/lib/team/things.ts"), said = { tab: named };
{
  const d = (...slides) => ({ title: "Παρουσίαση", slides, locale: "el", imageSource: "none", theme: "plain" }), read = (x) => G.readThing("slides", x), a = read(d(...deck)), b = read(d(deck[0], slide("Τι ζητάμε", "Τριάντα χιλιάδες", "Σε δύο δόσεις"), deck[2])), c = read(d(slide("Ποιοι είμαστε", "Φούρνος από το 1982", "Τρία μαγαζιά"), deck[1], deck[2]));
  const both = G.joinThing("slides", a, b, c, said);
  ok("a presentation: what each wrote, on its slide", both.slides[0].bullets[1] === "Τρία μαγαζιά" && both.slides[1].bullets.includes("Σε δύο δόσεις") && both.slides.length === 3);
  ok("...said slide by slide", JSON.stringify(G.thingChanges("slides", a, c, said)) === JSON.stringify([{ was: "Ποιοι είμαστε · Φούρνος από το 1982 · Δύο μαγαζιά", now: "Ποιοι είμαστε · Φούρνος από το 1982 · Τρία μαγαζιά" }]), JSON.stringify(G.thingChanges("slides", a, c, said)));
  ok("...what is not a presentation is not read as one", read({ slides: [] }) === null && read("x") === null && G.readThing("sheet", [1]) === null);
  const put = read(d(slide("Νέα πρώτη", "Κάτι"), ...deck));
  ok("whoever is on a slide stays on it when another puts one in before it", G.slideNow(a, put, 1) === 2 && G.slideNow(a, a, 2) === 2 && G.slideNow(put, a, 0) === 0);
  // One began to type on the title of the second slide; meanwhile another wrote a point on the same slide and put one in before it.
  const began = { deck: a, at: 1 }, now = read(d(slide("Νέα πρώτη", "Κάτι"), deck[0], slide("Τι ζητάμε", "Τριάντα χιλιάδες", "Δικό τους"), deck[2])), next = { ...now, slides: now.slides.map((s2, n) => (n === 2 ? { ...s2, title: "Τι ζητάμε από εσάς", bullets: s2.bullets } : s2)) };
  const typed = G.typedOn(began, now, next, 2, said);
  ok("what is typed on a slide goes in around what another wrote on it meanwhile", typed.slides[2].title === "Τι ζητάμε από εσάς" && typed.slides[2].bullets.includes("Δικό τους") && typed.slides.length === 4, JSON.stringify(typed.slides[2]));
  const old = { ...now, slides: now.slides.map((s2, n) => (n === 2 ? { ...s2, title: "Τι ζητάμε", bullets: ["Τριάντα χιλιάδες"] } : s2)) };
  ok("...and a field that was only looked into puts nothing old back", G.typedOn(began, now, old, 2, said).slides[2].bullets.includes("Δικό τους"));
  const moved = { ...now, slides: [now.slides[1], now.slides[0], ...now.slides.slice(2)] };
  ok("...anything else than words is taken as it is", G.typedOn(began, now, moved, 2, said) === moved && G.typedOn(null, now, next, 2, said) === next);
  const it = (id, text, x = 0, kind = "note", more = {}) => ({ id, kind, x, y: 0, w: 180, h: 100, text, tone: 0, ...more }), on = (...items) => G.readThing("whiteboard", { title: "Πλάνο", items }), first = on(it("a", "Παραγγελία"), it("b", "Ψήσιμο", 300), it("ab", "", 0, "arrow", { from: "a", to: "b" }));
  const drawn = G.joinThing("whiteboard", first, on(it("a", "Παραγγελία", 90), it("b", "Ψήσιμο", 300), it("ab", "", 0, "arrow", { from: "a", to: "b" }), it("m", "Δικό μου")), on(it("a", "Παραγγελία στο τηλέφωνο"), it("b", "Ψήσιμο", 300), it("ab", "μετά", 0, "arrow", { from: "a", to: "b" }), it("t", "Δικό τους")), said), by = (id) => drawn.items.find((i) => i.id === id);
  ok("a whiteboard: one moved a note and the other wrote in it, and each put one on it", by("a").x === 90 && by("a").text === "Παραγγελία στο τηλέφωνο" && by("ab").text === "μετά" && Boolean(by("m") && by("t")) && drawn.items.length === 5, JSON.stringify(drawn.items));
  ok("...an arrow goes with the end that somebody took out", !G.joinThing("whiteboard", first, on(it("a", "Παραγγελία")), on(it("a", "Παραγγελία!"), it("b", "Ψήσιμο", 300), it("ab", "μετά", 0, "arrow", { from: "a", to: "b" })), said).items.some((i) => i.kind === "arrow"));
  ok("...said by what is written on it; one that only moved has said nothing", JSON.stringify(G.thingChanges("whiteboard", first, drawn, said).map((c) => c.now).sort()) === JSON.stringify(["Δικό μου", "Δικό τους", "Παραγγελία στο τηλέφωνο", "Παραγγελία στο τηλέφωνο → Ψήσιμο: μετά"].sort()) && G.thingChanges("whiteboard", first, on(it("a", "Παραγγελία", 500), it("b", "Ψήσιμο", 300), it("ab", "", 0, "arrow", { from: "a", to: "b" })), said).length === 0, JSON.stringify(G.thingChanges("whiteboard", first, drawn, said)));
  ok("...and what has no things on it is not one", G.readThing("whiteboard", { dashboard: {} }) === null && G.readThing("whiteboard", null) === null);
  const books = { 1: { A1: "Ενοίκιο", B1: "600" }, 2: { A1: "=Sheet1!B1" } };
  ok("a sheet: a row above, and a number below it, with the formula of the other tab after both", (() => { const r = G.joinThing("sheet", books, M.reshape(books, 1, named, "row", 1, 1), { ...books, 1: { ...books[1], B1: "650" } }, said); return r[1].B2 === "650" && r[1].A2 === "Ενοίκιο" && r[2].A1 === "=Sheet1!B2"; })());
  ok("...said by its tab, when there is more than one", JSON.stringify(G.thingChanges("sheet", books, { ...books, 1: { ...books[1], B1: "650" } }, said)) === JSON.stringify([{ was: "Sheet1, B1: 600", now: "Sheet1, B1: 650" }]));
}

console.log("\nwritten only over the number it was made from");
{
  const kept = [], body = { 1: { A1: "Ενοίκιο", B1: "600" } }, at = (id, path) => ({ layout: "bullets", title: id, bullets: ["α"], notes: "", imageQuery: null, image: path ? { kind: "own", path } : null });
  const tables = {
    user_sheets: [{ id: "s1", user_id: "nikos", title: "Έξοδα", books: body, rev: 3 }],
    ai_presentations: [{ id: "p1", user_id: "nikos", title: "Τράπεζα", slides: { title: "Τράπεζα", locale: "el", imageSource: "own", slides: [at("Πρώτη", "nikos/a.png"), at("Δεύτερη")] }, rev: 7 }],
    user_canvases: [{ id: "w1", user_id: "nikos", kind: "whiteboard", title: "Πλάνο", content: { title: "Πλάνο", items: [{ id: "a", kind: "note", x: 0, y: 0, w: 180, h: 100, text: "Παραγγελία", tone: 0 }] }, rev: 2 }, { id: "d1", user_id: "nikos", kind: "dashboard", title: "Πωλήσεις", content: { items: [] }, rev: 0 }],
    team_items: [{ id: "i1", owner_id: "nikos", shared_by: "nikos", kind: "sheet", item_id: "s1", title: "Έξοδα", lets: "write" }, { id: "i2", owner_id: "nikos", shared_by: "nikos", kind: "slides", item_id: "p1", title: "Τράπεζα", lets: "write" }], team_edits: [],
  };
  const counts = (column) => (was, now) => { now.rev = was.rev + (JSON.stringify(was[column]) === JSON.stringify(now[column]) ? 0 : 1); };
  const admin = smallTables(tables, { user_sheets: counts("books"), ai_presentations: counts("slides"), user_canvases: counts("content") }), notes = [];
  const H = await loadTsLinked("src/lib/presentations/by-hand.ts"), V = await loadTsLinked("src/lib/sheets/saved.ts"), X = await loadTsLinked("src/lib/sheets/extras.ts");
  const P = await runWith("src/lib/team/things-store.ts", {
    "@/lib/assistant/missing-table": await loadTs("src/lib/assistant/missing-table.ts"), "@/lib/presentations/by-hand": H, "@/lib/sheets/saved": V, "@/lib/sheets/extras": X, "@/lib/team/things": G,
    "@/lib/team/space-store": { nameFor: async (_, id) => ({ nikos: "Νίκος", maria: "Μαρία" })[id] ?? "" },
    "@/lib/team/together-store": { remember: async (_a, item, o) => { notes.push({ item: item.id, ...o }); } },
    "@/lib/work/versions": { SITTING_MINUTES: 10, keepVersion: async (_a, v) => { kept.push(v); } },
  });
  const [sheet, deckItem] = tables.team_items, nikos = { id: "nikos" }, maria = { id: "maria" }, put = (o) => P.putThing(admin, { item: sheet, kind: "sheet", said, ...o });
  const wrote = await put({ user: maria, rev: 3, raw: { 1: { ...body[1], B1: "650" } } });
  ok("over the same number: written, and the number goes up", wrote.ok && wrote.now.rev === 4 && tables.user_sheets[0].books[1].B1 === "650");
  const late = await put({ user: nikos, rev: 3, raw: { 1: { ...body[1], A2: "Ρεύμα" } } });
  ok("over an older one: nothing is written, and they are given what is there", !late.ok && late.now.rev === 4 && late.now.body[1].B1 === "650" && !tables.user_sheets[0].books[1].A2);
  ok("the number is asked of the update itself, not only looked at before it", /\.update\(\{[^;]*\.eq\("rev", o\.rev\)\.select\("rev"\)/.test(stripComments(readFileSync("src/lib/team/things-store.ts", "utf8"))));
  ok("the form before it is an earlier version of whoever has it, with the name of who changed it", kept.length === 1 && kept[0].userId === "nikos" && kept[0].tool === "sheets" && kept[0].note === "Μαρία" && kept[0].content[1].B1 === "600" && kept[0].everyMinutes === 10);
  ok("who changed what is kept beside it, with the whole from before it", notes.length === 1 && notes[0].who === "maria" && notes[0].next[0].now === "B1: 650" && JSON.parse(notes[0].before)[1].B1 === "600");
  ok("the same again writes nothing", (await put({ user: nikos, rev: 4, raw: tables.user_sheets[0].books })).ok && tables.user_sheets[0].rev === 4 && notes.length === 1);
  ok("what is not a sheet is refused", (await put({ user: nikos, rev: 4, raw: { 1: { A1: 5 } } })) === "invalid" && tables.user_sheets[0].rev === 4);
  ok("somebody else's is not found by its name", (await P.thingNow(admin, { ...sheet, shared_by: "maria" }, "sheet")) === null);
  const wall = { ...sheet, id: "i3", kind: "whiteboard", item_id: "w1" }, keptSo = kept.length, drew = await P.putThing(admin, { item: wall, kind: "whiteboard", user: maria, rev: 2, raw: { title: "Πλάνο", items: [...tables.user_canvases[0].content.items, { id: "m", kind: "note", x: 300, y: 0, text: "Ψήσιμο" }] }, said });
  ok("a whiteboard by the same rule, with no form of it among the versions of the tool, which has none", drew.ok && drew.now.rev === 3 && tables.user_canvases[0].content.items.length === 2 && kept.length === keptSo && notes.at(-1).next[0].now === "Ψήσιμο", JSON.stringify(drew));
  ok("...and a dashboard, which is kept in the same table, is not one", (await P.thingNow(admin, { ...wall, item_id: "d1" }, "whiteboard")) === null);
  const slides = tables.ai_presentations[0].slides, by = (user, raw, rev = tables.ai_presentations[0].rev) => P.putThing(admin, { item: deckItem, kind: "slides", user, rev, raw, said });
  const brought = await by(maria, { ...slides, slides: [slides.slides[0], at("Δεύτερη", "nikos/secret.png")] });
  ok("a photo that is not in it is not brought in by its name; the one that is stays", brought.ok && tables.ai_presentations[0].slides.slides[1].image === null && tables.ai_presentations[0].slides.slides[0].image?.path === "nikos/a.png", JSON.stringify(tables.ai_presentations[0].slides.slides));
  ok("whoever has it may put in a photo of their own, and nobody else's", (await by(nikos, { ...slides, slides: [slides.slides[0], at("Δεύτερη", "nikos/b.png")] })).ok && tables.ai_presentations[0].slides.slides[1].image?.path === "nikos/b.png" && (await by(nikos, { ...slides, slides: [slides.slides[0], at("Δεύτερη", "maria/c.png")] })).ok && tables.ai_presentations[0].slides.slides[1].image === null);
  const was = G.readThing("slides", tables.ai_presentations[0].slides), made = { ...was, slides: [{ ...was.slides[0], title: "Πρώτη, καλύτερη" }, was.slides[1]] };
  await by(maria, { ...was, slides: [was.slides[0], { ...was.slides[1], bullets: ["α", "β"] }] });
  const around = await P.putThingAround(admin, { item: deckItem, kind: "slides", user: nikos, was, made, said });
  ok("a change in words goes in around what was written while the model took its half minute", around?.slides[0].title === "Πρώτη, καλύτερη" && around.slides[1].bullets.join() === "α,β", JSON.stringify(around?.slides));
}

console.log("\nwho may, and one's own page");
{
  const code = (p) => stripComments(readFileSync(p, "utf8")), route = code("src/app/api/team/thing/route.ts"), page = code("src/app/dashboard/team/page.tsx"), sheet = code("src/app/api/sheets/[id]/route.ts"), one = code("src/app/api/presentations/[id]/route.ts"), edit = code("src/app/api/presentations/[id]/edit/route.ts"), canvas = code("src/app/api/canvases/[id]/route.ts"), hook = code("src/components/team/use-thing.ts");
  ok("asked again on every request, before anything is read or written", /item = team && may\(team\.standing, "see"\) \? await itemIn\(admin, team\.ownerId, id\) : null/.test(route) && /return write && !mayWith\(team\.standing, "write", item\) \? no\("not_allowed", 403\)/.test(route) && route.indexOf("await asked(sent.item, true)") > 0 && route.indexOf("await asked(sent.item, true)") < route.indexOf("await putThing("));
  ok("how it was before is given to who may write it back", /asked\(q\.get\("item"\), before !== null\)/.test(route));
  ok("the page is opened only for who may write, and has the tool it is written with", /searchParams\?\.write === "1" && mayWith\(team\.standing, "write", named\)/.test(page) && /isThingKind\(named\.kind\) && \(await isFeatureOn\(STAGE\[named\.kind\], user\)\)/.test(page));
  ok("one's own page never writes over the team: it is sent to where it is put together", /const common = await commonOf\(createAdminClient, o\.user, "sheet", o\.id\);\s*if \(common\) return NextResponse\.json\(\{ ok: false, code: "together", item: common\.id \}, \{ status: 409 \}\);/.test(sheet) && sheet.indexOf('code: "together"') < sheet.indexOf(".update({ title, books") && /if \(common\) return NextResponse\.json\(\{ error: "together", item: common\.id \}, \{ status: 409 \}\);/.test(one) && one.indexOf('error: "together"') < one.indexOf(".update({ title: deck.title"));
  ok("...and of a whiteboard the same", /const common = o\.row\.kind === "whiteboard" \? await commonOf\(createAdminClient, o\.user, "whiteboard", o\.row\.id\) : null;\s*if \(common\) return NextResponse\.json\(\{ ok: false, code: "together", item: common\.id \}, \{ status: 409 \}\);/.test(canvas) && canvas.indexOf('code: "together"') < canvas.indexOf(".update({ title, content"));
  ok("...with what was made there", /keepForTeam\(d\.item, \{ base: kept\.current, mine: now\.current \}\)/.test(code("src/components/sheets/use-workbook.ts")) && /keepForTeam\(item, \{ base: [^}]*, mine: deck \}\)/.test(code("src/components/presentations/presentations-shell.tsx")) && /keepForTeam\(d\.item, \{ base: kept\.current \?\? board, mine: board \}\)/.test(code("src/components/whiteboard/whiteboard-shell.tsx")));
  ok("nor does a change in words", /if \(common\) \{\s*const put = await putThingAround\(/.test(edit) && edit.indexOf("putThingAround(createAdminClient()") < edit.indexOf("slide_count: deck.slides.length"));
  ok("undo takes back what this person did, and leaves what the others did since", /redo \? join\(step\.was, step\.made, was\) : join\(step\.made, step\.was, was\)/.test(hook));
  const sql = readFileSync("supabase/migrations/20270122000000_team_things.sql", "utf8");
  ok("the number is counted by the database, whoever writes", /new\.books is distinct from old\.books/.test(sql) && /new\.slides is distinct from old\.slides/.test(sql) && /new\.content is distinct from old\.content/.test(sql) && (sql.match(/new\.rev := old\.rev \+/g) ?? []).length === 3 && (sql.match(/before update on public\./g) ?? []).length === 3);
}

process.exit(end() > 0 ? 1 : 0);
