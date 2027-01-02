/*
 * A TEAM WRITES ONE DOCUMENT TOGETHER (docs/QUEUE.md CO51.1, CO51.4 and CO51.5; the switch "team-space").
 *
 * Run: node scripts/tests/team-together.test.mjs
 *
 * Several people on one page are walked in scripts/tests/team-together.prodtest.mjs. Here: that two people's changes become
 * one with nothing lost, on sentences chosen by hand and on two thousand pairs made by chance; that the store writes only over
 * the number a change was made from, run as it is against a small table with the trigger's rule; and who may.
 */
import { readFileSync } from "node:fs";
import { loadTs, loadTsLinked } from "./load-ts.mjs";
import { runWith, smallTables } from "./lib/run-with.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const M = await loadTsLinked("src/lib/team/merge.ts"), S = await loadTs("src/lib/team/space.ts"), B = await loadTsLinked("src/lib/pdf/blocks.ts"), W = await loadTsLinked("src/lib/documents/writer.ts");
const code = (p) => stripComments(readFileSync(p, "utf8"));
const one = M.together;

console.log("\n== 1. two people's changes, made one ==");
check("one of them wrote nothing: the other's, as it is", one("<p>α β</p>", "<p>α β</p>", "<p>α γ</p>") === "<p>α γ</p>" && one("<p>α β</p>", "<p>α γ</p>", "<p>α β</p>") === "<p>α γ</p>");
check("both wrote the same: once", one("<p>α</p>", "<p>α β</p>", "<p>α β</p>") === "<p>α β</p>");
check("in two paragraphs", one("<p>ένα</p><p>δύο</p>", "<p>ένα!</p><p>δύο</p>", "<p>ένα</p><p>δύο!</p>") === "<p>ένα!</p><p>δύο!</p>");
check("in one sentence, at its two ends", one("<p>Καλημέρα κόσμε</p>", "<p>Καλημέρα σε όλους κόσμε</p>", "<p>Καλημέρα κόσμε μου</p>") === "<p>Καλημέρα σε όλους κόσμε μου</p>");
check("at the same place: both stay, and no two words run into one", one("<p>Γεια.</p>", "<p>Γεια. Εγώ</p>", "<p>Γεια. Εσύ</p>") === "<p>Γεια. Εγώ Εσύ</p>" && one("<p>τιμή</p>", "<p>τιμή100</p>", "<p>τιμή200</p>") === "<p>τιμή100 τιμή200</p>");
check("a new paragraph from each", one("<p>α</p>", "<p>α</p><p>δικό μου</p>", "<p>α</p><p>δικό του</p>") === "<p>α</p><p>δικό μου</p><p>δικό του</p>");
check("taken out by one and changed by the other: the changed one stays", one("<p>χ</p><p>ψ</p>", "<p>ψ</p>", "<p>χ!</p><p>ψ</p>") === "<p>χ!</p><p>ψ</p>" && one("<p>χ</p><p>ψ</p>", "<p>χ!</p><p>ψ</p>", "<p>ψ</p>") === "<p>χ!</p><p>ψ</p>");
check("taken out by one and left alone by the other: out", one("<p>χ</p><p>ψ</p><p>ω</p>", "<p>χ</p><p>ω</p>", "<p>χ</p><p>ψ</p><p>ω!</p>") === "<p>χ</p><p>ω!</p>");
check("one makes a word bold while the other writes it again: the new word, bold", one("<p>λέξη μία</p>", "<p><strong>λέξη</strong> μία</p>", "<p>λέξεις μία</p>") === "<p><strong>λέξεις</strong> μία</p>" && one("<p>λέξη μία</p>", "<p>λέξεις μία</p>", "<p><strong>λέξη</strong> μία</p>") === "<p><strong>λέξεις</strong> μία</p>");
check("one splits a paragraph while the other writes in it", one("<p>πρώτη δεύτερη</p>", "<p>πρώτη</p><p>δεύτερη</p>", "<p>πρώτη δεύτερη τρίτη</p>") === "<p>πρώτη</p><p>δεύτερη τρίτη</p>");
check("a list and a table take a row from each", one("<ul><li>α</li><li>β</li></ul>", "<ul><li>α</li><li>1</li><li>β</li></ul>", "<ul><li>α</li><li>β</li><li>2</li></ul>") === "<ul><li>α</li><li>1</li><li>β</li><li>2</li></ul>");
check("what comes of it is a document as it is stored, and no browser's markup", (() => { const d = one("<p>α</p>", "<div onclick=\"x()\">α <b>β</b></div>", "<p>α γ<script>x</script></p>"); return M.asStored(d) === d && !/onclick|<script|<div|<b>/.test(d); })());

// Two thousand pairs made by chance. Every word is its own, so each can be looked for.
let seed = 20270102;
const chance = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
let made = 0;
const fresh = (who) => `${who}${(made++).toString(36)}`;
const html = (doc) => doc.map((p) => `<p>${p.join(" ")}</p>`).join("");
function changedBy(doc, who) {
  const out = doc.map((p) => [...p]), wrote = [], took = [];
  for (let n = 1 + chance(5); n > 0; n--) {
    const p = chance(out.length), what = chance(6);
    if (what <= 2) { const w = fresh(who); out[p].splice(chance(out[p].length + 1), 0, w); wrote.push(w); }
    else if (what === 3 && out[p].length > 3) took.push(...out[p].splice(chance(out[p].length - 1), 1));
    else if (what === 4) { const w = fresh(who); out.splice(p, 0, [w, fresh(who)]); wrote.push(w, out[p][1]); }
    else if (out[p].length > 4) { const at = 2 + chance(out[p].length - 3); out.splice(p + 1, 0, out[p].splice(at)); }
  }
  const all = new Set(out.flat());
  return { out, wrote: wrote.filter((w) => all.has(w)), took };
}
let lost = [], back = [], torn = [], twice = [];
for (let n = 0; n < 2_000; n++) {
  const doc = Array.from({ length: 1 + chance(7) }, () => Array.from({ length: 3 + chance(9) }, () => fresh("ω"))), a = changedBy(doc, "α"), b = changedBy(doc, "β");
  const put = one(html(doc), html(a.out), html(b.out)), words = put.replace(/<[^>]*>/g, " ").split(/\s+/).filter(Boolean), have = new Map();
  for (const w of words) have.set(w, (have.get(w) ?? 0) + 1);
  const gone = new Set([...a.took, ...b.took]);
  for (const w of [...a.wrote, ...b.wrote, ...doc.flat().filter((x) => !gone.has(x))]) if (!have.has(w)) lost.push(`${w}: ${html(doc)} | ${html(a.out)} | ${html(b.out)} -> ${put}`);
  for (const [w, n2] of have) if (n2 > 1) twice.push(`${w}: ${html(doc)} | ${html(a.out)} | ${html(b.out)} -> ${put}`);
  // A word that one took out of a paragraph the other did not touch stays out.
  doc.forEach((p) => { if (b.out.some((q) => q.join(" ") === p.join(" "))) for (const w of a.took) if (p.includes(w) && have.has(w)) back.push(w); });
  if (M.asStored(put) !== put) torn.push(put);
}
check("by chance, two thousand times: no word that somebody wrote or left is lost", lost.length === 0, lost.slice(0, 2));
check("...none that was taken out comes back where nobody else was writing", back.length === 0, back.slice(0, 5));
check("...and every one of them is a whole document", torn.length === 0, torn.slice(0, 2));
check(`...a word stands twice in no more than one in a hundred (${twice.length})`, twice.length <= 20, twice.slice(0, 2));
const big = Array.from({ length: 600 }, (_, n) => Array.from({ length: 40 }, () => fresh("π"))), from = Date.now(), both = one(html(big), html(changedBy(big, "α").out), html(changedBy(big, "β").out));
check(`a document of a hundred pages is put together at once (${Date.now() - from} ms)`, Date.now() - from < 1_500 && both.length > 100_000);

console.log("\n== 2. the caret, and what changed ==");
check("the caret stays beside the letters it was beside", M.caretIn("Γεια σου", "Α! Γεια σου", 8) === 11 && M.caretIn("Γεια σου", "Γεια σου κόσμε", 8) === 8 && M.caretIn("Γεια σου", "Γεια σου", 4) === 4 && M.caretIn("", "Γεια", 0) === 0 && M.caretIn("ένα δύο", "δύο", 7) === 3);
check("paragraph by paragraph, what was and what is", JSON.stringify(M.changesBetween("<p>ένα</p><p>δύο</p>", "<p>ένα τρία</p><p>δύο</p><p>νέο &amp; ωραίο</p>")) === JSON.stringify([{ was: "ένα", now: "ένα τρία" }, { was: "", now: "νέο & ωραίο" }]));
const typed = [["α", "αβ"], ["αβ", "αβγ"], ["αβγ", "α"]].reduce((all, [was, now], i) => { const next = M.onto(all, [{ was, now }]); return i === 1 ? (check("letter by letter is one change", JSON.stringify(next) === JSON.stringify([{ was: "α", now: "αβγ" }])), next) : next; }, []);
check("put back as it was is none", typed.length === 0, typed);
check("a change shown: what stayed, went and came", JSON.stringify(M.pieces({ was: "τιμή 100 ευρώ", now: "τιμή 120 ευρώ" })) === JSON.stringify([{ text: "τιμή ", is: "same" }, { text: "100", is: "gone" }, { text: "120", is: "new" }, { text: " ευρώ", is: "same" }]));

console.log("\n== 3. written only over the number it was made from ==");
const DOC = "d1", kept = [], tables = { user_documents: [{ id: DOC, user_id: "nikos", title: "Προσφορά", content: { html: "<p>Τιμή 100</p>", locale: "el" }, rev: 4 }], team_items: [{ id: "i1", owner_id: "nikos", shared_by: "nikos", kind: "document", item_id: DOC, title: "Προσφορά", lets: "write" }], team_edits: [], team_here: [] };
const admin = smallTables(tables, { user_documents: (was, now) => { now.rev = was.rev + (JSON.stringify(was.content) === JSON.stringify(now.content) ? 0 : 1); } });
const T = await runWith("src/lib/team/together-store.ts", {
  "@/lib/assistant/missing-table": await loadTs("src/lib/assistant/missing-table.ts"), "@/lib/pdf/blocks": B, "@/lib/documents/writer": W, "@/lib/team/merge": M, "@/lib/presentations/deck": { parseStoredDeck: (raw) => raw ?? null },
  "@/lib/team/space-store": { nameFor: async (_, id) => ({ nikos: "Νίκος", maria: "Μαρία" })[id] ?? "", hasTeamPlan: (u) => u.plan === true },
  "@/lib/work/versions": { SITTING_MINUTES: 10, keepVersion: async (_, v) => { kept.push(v); } },
});
const item = tables.team_items[0], nikos = { id: "nikos" }, maria = { id: "maria" }, doc = () => tables.user_documents[0];
const wrote = await T.writeOver(admin, { item, user: maria, rev: 4, html: "<p>Τιμή 120</p>" });
check("over the same number: written, and the number goes up", wrote.ok && wrote.now.rev === 5 && doc().content.html === "<p>Τιμή 120</p>" && doc().content.locale === "el", wrote);
const late = await T.writeOver(admin, { item, user: nikos, rev: 4, html: "<p>Τιμή 100 ευρώ</p>" });
check("over an older one: nothing is written, and they are given what is there", !late.ok && late.now.rev === 5 && late.now.html === "<p>Τιμή 120</p>" && doc().content.html === "<p>Τιμή 120</p>", late);
const around = await T.writeOver(admin, { item, user: nikos, rev: late.now.rev, html: M.together("<p>Τιμή 100</p>", "<p>Τιμή 100 ευρώ</p>", late.now.html) });
check("put together and sent again: both are in it", around.ok && doc().content.html === "<p>Τιμή 120 ευρώ</p>", doc().content.html);
check("the number is asked of the update itself, not only looked at before it", /\.update\(\{ title, content: [^;]*\.eq\("rev", o\.rev\)\.select\(/.test(code("src/lib/team/together-store.ts")));
check("what it was is an earlier version of whoever has it, with the name of who changed it", kept.length === 2 && kept[0].userId === "nikos" && kept[0].note === "Μαρία" && kept[0].content.html === "<p>Τιμή 100</p>" && kept[0].everyMinutes === 10);
check("who changed what: a row each, and each only their own", tables.team_edits.length === 2 && tables.team_edits[0].who_name === "Μαρία" && JSON.stringify(tables.team_edits[0].changes) === JSON.stringify([{ was: "Τιμή 100", now: "Τιμή 120" }]) && JSON.stringify(tables.team_edits[1].changes) === JSON.stringify([{ was: "Τιμή 120", now: "Τιμή 120 ευρώ" }]), tables.team_edits);
const more = await T.writeOver(admin, { item, user: maria, rev: around.now.rev, html: "<p>Τιμή 120 ευρώ</p><p>Με ΦΠΑ</p>" });
check("the same person a moment later: the same row", more.ok && tables.team_edits.length === 2 && tables.team_edits[0].changes.length === 2 && tables.team_edits[0].before === "<p>Τιμή 100</p>", tables.team_edits[0]);
check("read as theirs or another's, and the whole before it can be had", (await T.sittingsOf(admin, item, "maria")).find((s) => s.mine)?.who === "Μαρία" && (await T.beforeSitting(admin, item, tables.team_edits[1].id)) === "<p>Τιμή 120</p>" && (await T.beforeSitting(admin, { ...item, id: "i2" }, tables.team_edits[1].id)) === null);
const path = "00000000-0000-4000-8000-000000000001/a.png", image = `<img data-file="${path}" alt="">`;
const brought = await T.writeOver(admin, { item, user: maria, rev: more.now.rev, html: `<p>Τιμή 120 ευρώ</p>${image}<p>Με ΦΠΑ</p>` });
check("a picture that is not in it is not brought in by its name", brought.ok && !/data-file/.test(doc().content.html) && (await T.partWith(admin, item, path)) === "none");
doc().content.html = `<p>Τιμή</p>${image}`; doc().rev = 20;
const moved = await T.writeOver(admin, { item, user: maria, rev: 20, html: `${image}<p>Τιμή</p>` });
check("one that is in it may be moved", moved.ok && /^<img data-file/.test(doc().content.html) && (await T.partWith(admin, item, path)) === "0");
tables.ai_presentations = [{ id: "p1", user_id: "nikos", slides: { slides: [{ image: null }, { image: { kind: "own", path } }] } }];
const onDeck = { ...item, kind: "slides", item_id: "p1" };
check("a photo of a slide, by the slide that it is on now; none that is not on it", (await T.partWith(admin, onDeck, path)) === "1" && (await T.partWith(admin, onDeck, "x/b.png")) === "none" && (await T.partWith(admin, { ...onDeck, shared_by: "maria" }, path)) === "none");
check("who is here: the others, not oneself", (await T.hereWith(admin, item, nikos, 0)).length === 0 && JSON.stringify(await T.hereWith(admin, item, maria, 2)) === JSON.stringify([{ name: "Νίκος", place: 0 }]) && tables.team_here.length === 2);
tables.team_here[0].at = new Date(Date.now() - 60_000).toISOString();
check("and not those who left a minute ago", (await T.hereWith(admin, item, maria, 2)).length === 0);
// The model took half a minute over the whole document, and somebody wrote meanwhile.
doc().content.html = "<p>Πρώτη.</p><p>Δεύτερη. Και άλλα.</p>"; doc().rev = 30;
const model = await T.putAround(admin, { item, user: nikos, was: "<p>Πρώτη.</p><p>Δεύτερη.</p>", made: "<p>Η πρώτη, καλύτερη.</p><p>Δεύτερη.</p>", title: "Προσφορά" });
check("a change by words goes in around what was written meanwhile", model?.html === "<p>Η πρώτη, καλύτερη.</p><p>Δεύτερη. Και άλλα.</p>", model);
check("a document of one's own that the team writes is found, and only for who is in a team", (await T.commonDocument(() => admin, { ...nikos, plan: true }, DOC))?.id === "i1" && (await T.commonDocument(() => admin, { id: "maria", user_metadata: { team_owner_id: "nikos" } }, DOC)) === null && (await T.commonDocument(() => { throw new Error("asked"); }, { id: "x", user_metadata: {} }, DOC)) === null);

console.log("\n== 4. who may ==");
const thing = (kind, lets) => ({ kind, lets });
check("see, comment or write: no more than the thing lets", S.mayWith("member", "write", thing("document", "write")) && !S.mayWith("member", "write", thing("document", "comment")) && S.mayWith("member", "comment", thing("document", "write")) && S.mayWith("member", "comment", thing("slides", "comment")) && !S.mayWith("member", "comment", thing("slides", "see")) && !S.mayWith("owner", "comment", thing("slides", "see")));
check("and no more than one's place in the team", ["write", "comment"].every((act) => !S.mayWith("viewer", act, thing("document", "write")) && !S.mayWith(null, act, thing("document", "write"))));
check("what several cannot write at once is not offered", ["dashboard", "project"].every((k) => !S.letsFor(k).includes("write") && !S.mayWith("owner", "write", thing(k, "write"))) && ["document", "sheet", "slides", "whiteboard"].every((k) => S.letsFor(k).length === 3));
const route = code("src/app/api/team/write/route.ts"), space = code("src/app/api/team/space/route.ts"), page = code("src/app/dashboard/team/page.tsx"), own = code("src/app/api/documents/[id]/route.ts"), edit = code("src/app/api/documents/[id]/edit/route.ts"), shell = code("src/components/documents/documents-shell.tsx"), old = code("src/app/dashboard/documents/[id]/page.tsx");
check("asked again on every request, before anything is read or written", /item = team && may\(team\.standing, "see"\) \? await itemIn\(admin, team\.ownerId, id\) : null/.test(route) && /return write && !mayWith\(team\.standing, "write", item\) \? no\("not_allowed", 403\)/.test(route) && /const a = await asked\(body\?\.item, true\);/.test(route) && route.indexOf("await asked(body?.item, true)") < route.indexOf("await writeOver("));
check("how it was before is given to who may write it back", /asked\(q\.get\("item"\), before !== null\)/.test(route));
check("who says what the team may do with a thing: whoever may take it out", /async function theyMay[\s\S]*may\(a\.team\.standing, item\.shared_by === a\.user\.id \? "take_back_own" : "take_back_any"\)[\s\S]*letsFor\(item\.kind\)\.includes\(lets\)[\s\S]*setLets\(/.test(space));
check("the page is opened only for who may write", /searchParams\?\.write === "1" && mayWith\(team\.standing, "write", named\)/.test(page));
check("one's own page never writes over the team either", /const common = html === undefined \? null : await commonDocument\(createAdminClient, user, params\.id\);/.test(own) && /status: done\.ok \? 200 : 409/.test(own) && own.indexOf("commonDocument(createAdminClient") < own.indexOf('.from("user_documents")\n      .update(update)') && /res\.status === 409/.test(shell) && /html = together\(from\.html, html, now\.html\);/.test(shell));
check("a space that is not stored is still there for the next letter, at the end and between two words", /if \(loose && !\/\\s\$\/\.test\(old\.textContent \?\? ""\)\) old\.append\(/.test(code("src/components/documents/document-page.tsx")) && /const between = at < words\.length && \/\\s\$\/\.test\(words\.slice\(0, at\)\) && \/\^\\s\/\.test\(words\.slice\(at\)\);/.test(code("src/components/documents/document-page.tsx")) && /if \(between && [^)]*\)[\s\S]{0,80}insertData\(left, "\\u00a0"\)/.test(code("src/components/documents/document-page.tsx")));
check("nor the model's half a minute, nor the older page", /if \(common\) \{\s*const put = await putAround\(/.test(edit) && edit.indexOf("putAround(") < edit.indexOf(".update({ title: nextTitle") && /if \(common\) redirect\(/.test(old));
const sql = readFileSync("supabase/migrations/20270121000000_team_write.sql", "utf8");
check("the number is counted by the database, whoever writes", /new\.rev := old\.rev \+ \(case when new\.content is distinct from old\.content then 1 else 0 end\);/.test(sql) && /create trigger user_documents_rev before update on public\.user_documents/.test(sql));
process.exit(end() > 0 ? 1 : 0);
