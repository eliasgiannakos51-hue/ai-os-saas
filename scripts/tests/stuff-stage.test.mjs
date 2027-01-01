// MY STUFF AND PROJECTS ON THEIR APPROVED SCREENS: what a thing looks like beside the list
// (src/lib/my-stuff/preview.ts), its day in words, what «Send to…» carries and that it is
// carried once, what a project shows as cards and as lines that are known, and whose things
// any of it may read (the routes).
//
// Run: node scripts/tests/stuff-stage.test.mjs
import { existsSync, readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const V = await loadTs("src/lib/my-stuff/preview.ts");
const S = await loadTs("src/lib/my-stuff/sources.ts");
const B = await loadTs("src/lib/my-stuff/buckets.ts");
const W = await loadTs("src/lib/my-stuff/when.ts");
const SEND = await loadTs("src/lib/my-stuff/send.ts");
const P = await loadTs("src/lib/projects/stage.ts");
const code = (file) => readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"])\/\/.*$/gm, "$1");

console.log("\neverything that can be made is in the list");
{
  ok("no kind is read with a column of its own missing: what `keep` looks at is asked for", S.MY_STUFF_SOURCES.every((s) => [...String(s.keep).matchAll(/row\.([a-z_]+)/g)].every((m) => s.columns.split(",").map((c) => c.trim()).includes(m[1]))), S.MY_STUFF_SOURCES.filter((s) => [...String(s.keep).matchAll(/row\.([a-z_]+)/g)].some((m) => !s.columns.includes(m[1]))).map((s) => s.kind));
  ok("code that was written is there", S.sourceForKind("coding").columns.includes("status") && S.sourceForKind("coding").keep({ status: "done" }) && !S.sourceForKind("coding").keep({}));
  const of = (kind) => S.MY_STUFF_SOURCES.filter((s) => s.table === "footage_projects" && s.keep({ kind })).map((s) => s.kind).join();
  ok("one table of the studios, and each thing in its own tool", of("video") === "video" && of("film") === "films" && of("avatar") === "avatars" && of("voice") === "audio" && of("podcast") === "audio", ["video", "film", "avatar", "voice", "podcast"].map(of));
  ok("the kind of a row of a project is the same", S.kindOfRow("footage_projects", { kind: "film" }) === "films" && S.kindOfRow("user_documents", {}) === "document" && S.kindOfRow("user_agents", {}) === null);
  ok("Video and Sound are no longer empty by rule", Object.values(B.BUCKET_KINDS).every((k) => k.length > 0));
  ok("a thing opens at itself, and the page it opens on reads which", ["coding", "meetings", "apps", "video", "films", "avatars", "audio", "translation", "games", "sheets"].every((k) => { const href = S.sourceForKind(k).hrefFor("x y"), page = `src/app${href.split("?")[0]}/page.tsx`; return href.endsWith("?record=x%20y") && existsSync(page) && /record\b/.test(code(page)); }));
  ok("a table that is not there yet is nothing, and not a fault", /error\?\.code === "42P01" \|\| error\?\.code === "PGRST205"\) return \[\]/.test(code("src/lib/my-stuff/load.ts")));
}

console.log("\nhow it looks");
{
  const doc = V.previewOf("document", { title: "Προσφορά catering", content: { html: "<h1>Προσφορά catering</h1><p>Γάμος 14 Ιουνίου · 120 άτομα</p><h2>1. Τι περιλαμβάνει</h2><ul><li>Κουλούρια</li></ul><script>alert(1)</script>" } }).preview;
  ok("a document is its first page, its title once", doc.as === "paper" && doc.lines[0].text === "Προσφορά catering" && doc.lines[1].text.startsWith("Γάμος") && doc.lines.some((l) => l.kind === "heading" && l.text.startsWith("1.")) && !JSON.stringify(doc).includes("alert"), doc);
  const data = V.previewOf("analysis", { headers: ["Μήνας", "Έσοδα"], rows: [["Ιαν", 1200], ["Φεβ", 900]], row_count: 640 });
  ok("a table is its top, and how many rows it has", data.preview.as === "table" && data.preview.rows[0].join() === "Ιαν,1200" && data.facts[0].n === 640, data);
  ok("rows kept by name read the same", V.previewOf("analysis", { headers: ["a"], rows: [{ a: 5 }], row_count: 1 }).preview.rows[0][0] === "5");
  const sheet = V.previewOf("sheets", { books: { 2: { A1: "όχι" }, 1: { A1: "Έξοδα", B1: "Ποσό", A2: "Αλεύρι", B2: "120", Z9: "μακριά" } } }).preview;
  ok("a sheet is the corner of its first page", sheet.as === "table" && sheet.head.slice(0, 2).join() === "Έξοδα,Ποσό" && sheet.rows[0][1] === "120" && !JSON.stringify(sheet).includes("μακριά") && !JSON.stringify(sheet).includes("όχι"), sheet);
  const film = V.previewOf("films", { title: "Το φουρνάρικο", plan: { scenes: [{ says: "Καλημέρα" }, { title: "Ο δρόμος" }] } });
  ok("a film before it is shot is its scenes", film.facts[0].what === "scenes" && film.facts[0].n === 2 && film.preview.lines.map((l) => l.text).join("|") === "Το φουρνάρικο|Καλημέρα|Ο δρόμος", film);
  ok("a voice-over is its lines", V.previewOf("audio", { title: "t", plan: { lines: [{ text: "السلام عليكم" }, { text: "こんにちは" }] } }).preview.lines.length === 3);
  ok("a long line is cut, and never in the middle of a letter", (() => { const [t] = V.previewOf("finance", { description: "👨‍👩‍👧".repeat(200), amount: 3 }).preview.lines; return t.text.length < 400 && t.text.endsWith("…") && t.text.slice(0, -1).replaceAll("👨‍👩‍👧", "") === ""; })());
  ok("nothing in it is no picture, for every kind", S.MY_STUFF_KINDS.every((k) => { const made = V.previewOf(k, {}); return made.preview === null && Array.isArray(made.facts); }), S.MY_STUFF_KINDS.filter((k) => V.previewOf(k, {}).preview !== null));
  ok("every kind says what it is read with", S.MY_STUFF_KINDS.every((k) => V.PREVIEW_COLUMNS[k]?.length > 1));
  const view = code("src/components/my-stuff/stuff-preview.tsx");
  ok("somebody's page is drawn with no scripts and takes no clicks", /sandbox=""/.test(view) && /pointer-events-none/.test(view) && !/allow-/.test(view));
}

console.log("\nits day, in words");
{
  const now = new Date(2027, 0, 1, 9, 0).getTime(), at = (...d) => W.dayWord(new Date(...d).toISOString(), "el", now);
  ok("today and yesterday are said, and by the day and not by the hours", at(2027, 0, 1, 0, 5) === "Σήμερα" && at(2026, 11, 31, 23, 55) === "Χθες" && W.dayWord(new Date(2027, 0, 1, 1).toISOString(), "en", now) === "Today", [at(2027, 0, 1, 0, 5), at(2026, 11, 31, 23, 55)]);
  ok("another year says which", /2026/.test(at(2026, 9, 22)) && !/2027/.test(W.dayWord(new Date(2027, 0, 20).toISOString(), "el", new Date(2027, 1, 3).getTime())), at(2026, 9, 22));
  ok("no date is no words", W.dayWord("", "en") === "" && W.hourWord("x", "en") === "");
}

console.log("\n«Send to…»");
{
  const kept = new Map();
  globalThis.sessionStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
  const slides = SEND.SEND_TARGETS.find((t) => t.id === "slides");
  ok("the words go to the page they were sent to, and no other", SEND.putSent(slides, "  Τιμοκατάλογος  ") && SEND.takeSent("/dashboard/posts") === null && SEND.takeSent(slides.page) === "Τιμοκατάλογος");
  ok("once", SEND.takeSent(slides.page) === null);
  SEND.putSent(slides, "χθεσινό");
  kept.set("ionexa-sent", JSON.stringify({ ...JSON.parse(kept.get("ionexa-sent")), at: Date.now() - 5 * 60_000 }));
  ok("something sent long ago is not put in a field today", SEND.takeSent(slides.page) === null);
  kept.set("ionexa-sent", "{");
  ok("what cannot be read is nothing", SEND.takeSent(slides.page) === null);
  const long = "Μια πρόταση που λέει κάτι. ".repeat(400);
  ok("a long one ends where a sentence ends, inside what the field takes", [long, "这是一个句子。".repeat(900), "هذه جملة؟ ".repeat(900)].every((t) => { const cut = SEND.cutTo(t, 2800); return cut.length <= 2800 && cut.length > 1600 && /[.。؟]$/.test(cut); }), SEND.cutTo(long, 2800).slice(-20));
  globalThis.sessionStorage = { getItem: () => { throw new Error("no"); }, setItem: () => { throw new Error("no"); } };
  ok("a browser that keeps nothing says so", SEND.putSent(slides, "x") === false && SEND.takeSent(slides.page) === null);
  const bound = { document: ["src/lib/documents/writer.ts", "MAX_DOC_DESCRIPTION_CHARS"], slides: ["src/lib/presentations/deck.ts", "MAX_DECK_DESCRIPTION_CHARS"], posts: ["src/lib/posts/platforms.ts", "MAX_DESCRIPTION_CHARS"], translate: ["src/lib/translate/text-source.ts", "MAX_TRANSLATE_TEXT_CHARS"] };
  ok("no field is given more than it takes", Object.entries(bound).every(([id, [file, name]]) => SEND.SEND_TARGETS.find((t) => t.id === id).most <= Number(new RegExp(`${name} = ([0-9_]+)`).exec(readFileSync(file, "utf8"))[1].replace(/_/g, ""))));
  ok("the words are all of them: a document with its table, a report with its parts", V.wordsOf("document", { title: "Τ", content: { html: "<p>α</p><table><tr><td>β</td><td>γ</td></tr></table>" } }) === "Τ\n\nα\n\nβ · γ" && V.wordsOf("research", { topic: "Θ", sections: [{ heading: "Η", body: "## Σ **κ**" }] }).includes("Σ κ") && V.wordsOf("finance", { description: "x" }) === "", V.wordsOf("document", { title: "Τ", content: { html: "<p>α</p><table><tr><td>β</td><td>γ</td></tr></table>" } }));
  const field = code("src/components/chat/chat-composer.tsx");
  ok("they are put in the field and not sent on", /const sent = takeSent\(window\.location\.pathname\);\s*if \(!sent\) return;\s*setInput\(sent\);/.test(field) && !/takeSent[\s\S]{0,400}onSend\(/.test(field));
}

console.log("\na project");
{
  const m = (kind, table, id) => ({ kind, table, id, slug: "", titleKey: "", headline: id, createdAt: "" });
  const cards = P.cardsOf([m("films", "footage_projects", "1"), m("video", "footage_projects", "2"), m("file", "user_files", "3"), m(null, "user_agents", "4"), m("games", "user_games", "5")]);
  ok("five cards from the first day, the rest when there is something in them", P.cardsOf([]).map((c) => c.card).join() === "site,posts,images,video,documents" && cards.map((c) => `${c.card}${c.members.length}`).join() === "site0,posts0,images0,video2,documents1,other2", cards.map((c) => `${c.card}${c.members.length}`));
  ok("nothing of a project is in no card", S.MY_STUFF_KINDS.every((k) => P.CARDS.includes(P.cardOf({ kind: k }))) && P.cardOf({ kind: null }) === "other");
  const notes = "- Κοινό: τουρίστες\n\n* Χρώματα από το Brand Kit\nΠροσφορά 2+1", facts = P.factsOf(notes);
  ok("what was written before as one text is lines now", facts.join("|") === "Κοινό: τουρίστες|Χρώματα από το Brand Kit|Προσφορά 2+1", facts);
  ok("one is changed, one is forgotten, one is added, and the others stay", P.notesWith(facts, 1, "Χρώματα:\nμπλε") === "Κοινό: τουρίστες\nΧρώματα: μπλε\nΠροσφορά 2+1" && P.notesWith(facts, 0, "") === "Χρώματα από το Brand Kit\nΠροσφορά 2+1" && P.notesWith(facts, 3, "τέσσερα").endsWith("\nτέσσερα"));
  ok("more than is kept is refused, and nothing is lost quietly", P.notesWith(["α".repeat(3990)], 1, "β".repeat(50)) === null);
  ok("a question goes to the Chat in any of their marks", ["Πόσα ξοδέψαμε;", "How much?", "多少钱？", "كم أنفقنا؟"].every(P.isQuestion) && !P.isQuestion("Φτιάξε μια ανάρτηση"));
  const load = code("src/lib/projects/load-project-detail.ts");
  ok("a file is asked for the day it has", /table === "user_files" \? "uploaded_at" : "created_at"/.test(load) && /dayOf\(table\)\}/.test(load) && /uploaded_at/.test(/create table if not exists public\.user_files[\s\S]*?\n\);/.exec(readFileSync("supabase/migrations/20260803000000_baseline_schema.sql", "utf8"))[0]));
}

console.log("\nwhose it is");
{
  const route = code("src/app/api/my-stuff/preview/route.ts"), load = code("src/lib/my-stuff/preview-load.ts");
  ok("signed in, switched on, a real id, and not without limit", ["if (!user) return", 'isFeatureOn("stuff-stage", user)', 'isFeatureOn("projects-stage", user)', "readRequestedId(", "checkRateLimit("].every((x) => route.includes(x)) && route.indexOf("checkRateLimit(") < route.indexOf("loadWords("));
  const reads = [...load.matchAll(/supabase\.from\((?:source\.table|"[a-z_]+")\)[^;]*/g)].map((x) => x[0]);
  ok("every read is of this person's own rows, by their id as well as by the database", reads.length >= 5 && reads.every((r) => r.includes('.eq("user_id", userId)')), reads.filter((r) => !r.includes('.eq("user_id", userId)')));
  ok("no address is signed outside their own folder", /t\.path\.startsWith\(`\$\{userId\}\/`\)/.test(load));
  ok("the column of projects is theirs too", (code("src/lib/my-stuff/projects-of.ts").match(/\.eq\("user_id", userId\)/g) ?? []).length === 2);
  const pages = ["src/app/dashboard/my-stuff/page.tsx", "src/app/dashboard/projects/page.tsx"].map(code);
  ok("each screen behind its own switch, and the one of before without it", pages[0].includes('isFeatureOn("stuff-stage", user)') && pages[0].includes("<MyStuffWorkspace") && pages[1].includes('isFeatureOn("projects-stage", user)') && pages[1].includes("<ProjectsShell"));
}
process.exit(end() > 0 ? 1 : 0);
