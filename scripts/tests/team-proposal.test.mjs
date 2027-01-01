/*
 * «@Ionexa» IN A COMMENT WRITES A PROPOSAL (docs/QUEUE.md CO51.3; the switch "team-space").
 *
 * Run: node scripts/tests/team-proposal.test.mjs
 *
 * lib/team/propose.ts runs here as it is, over tables that remember, with the writer, the charge and the bell answered by
 * this file: what is written changes nothing, whoever has the document alone puts it in, over the same words alone, and once.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { runWith, smallTables } from "./lib/run-with.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const P = await loadTs("src/lib/team/proposal.ts"), C = await loadTs("src/lib/team/comments.ts"), W = await loadTs("src/lib/documents/writer.ts"), B = await loadTs("src/lib/pdf/blocks.ts"), L = await loadTs("src/lib/text/resolve-language.ts");
const code = (p) => stripComments(readFileSync(p, "utf8")), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const route = code("src/app/api/team/comments/proposal/route.ts"), ui = code("src/components/team/team-proposal.tsx"), talk = code("src/components/team/team-comments.tsx"), sql = readFileSync("supabase/migrations/20270119000000_team_space.sql", "utf8");

console.log("\n== 1. what is asked ==");
check("it is asked by its name, in any case, and by nothing that only begins like it", P.asksIonexa("@Ionexa κάν' το πιο σύντομο") && P.asksIonexa("Ναι. @ionexa, βάλε τιμή") && !P.asksIonexa("Ionexa, γράψε") && !P.asksIonexa("@Ionexabot γράψε") && !P.asksIonexa("me@ionexa.ai"));
check("the wish is the words without the name", P.wishOf("@Ionexa: κάν' το  πιο σύντομο") === "κάν' το πιο σύντομο" && P.wishOf("Λοιπόν @IONEXA, γράψε το") === "Λοιπόν γράψε το");
const long = P.instructionFrom("ό,τι λέει η Μαρία", [{ author: "Νίκος", body: "α".repeat(290) }, { author: "Μαρία", body: "πες και την προκαταβολή" }, { author: "Άννα", body: "β".repeat(290) }], "γ".repeat(900));
check("what was said before it goes along, the newest first, and never past what the writer takes", long.startsWith("ό,τι λέει η Μαρία\n") && long.length <= W.MAX_DOC_INSTRUCTION_CHARS && long.indexOf("Άννα") < long.indexOf("Μαρία: πες και") && P.instructionFrom("δ".repeat(5_000), [], "").length === W.MAX_DOC_INSTRUCTION_CHARS);

// ---- the module itself
const PIC = "00000000-0000-4000-8000-000000000001/a.png", html = `<h1>Τιμή</h1><p>Μπουφές 2.400 €</p><h1>Όροι</h1><p>Προκαταβολή 30%</p>`;
const world = { bells: [], versions: [], asked: [], charged: [] }, store = {};
const item = { id: "item", owner_id: "team", shared_by: "nikos", kind: "document", item_id: "doc", title: "Προσφορά", created_at: "" };
const fresh = (over = {}) => {
  Object.assign(world, { bells: [], versions: [], asked: [], charged: [], answer: { ok: true, value: B.htmlToBlocks("<h1>Τιμή</h1><p>Μπουφές: 2.400 €, με ΦΠΑ.</p>") } });
  const row = (id, more) => ({ id, owner_id: "team", item: "item", part: "0", part_name: "Τιμή", reply_to: null, user_id: "maria", author: "Μαρία", body: "@Ionexa πες ότι είναι με ΦΠΑ", proposal: null, proposal_state: null, done_at: null, created_at: "1", ...more });
  Object.assign(store, { user_documents: [{ id: "doc", user_id: "nikos", title: "Προσφορά", content: { html, locale: "el", kept: 1 }, updated_at: "t0" }], team_comments: [row("c1", over), row("c2", { user_id: "anna", author: "Άννα", body: "Καλό", created_at: "0" })] });
};
const S = await runWith("src/lib/team/propose.ts", {
  "node:crypto": { createHash },
  "@/lib/billing/charged-step": { chargedStep: async (p) => { world.charged.push(p); const out = await p.run({}); return out.ok ? { ok: true, value: out.value, creditsCharged: 3 } : { ok: false, response: "no" }; } },
  "@/lib/documents/writer": W,
  "@/lib/documents/writer-prompt": { DOCUMENT_MODEL: "claude-sonnet-4-6" },
  "@/lib/documents/write-call": { rewriteSection: async (p) => { world.asked.push(p); return world.answer; } },
  "@/lib/email/email-locale": { emailLocaleFor: async () => "el", emailTranslator: () => (key, v) => `${key}|${v.who}|${v.what}` },
  "@/lib/notifications/store": { createNotification: async (b) => world.bells.push(b) },
  "@/lib/pdf/blocks": B,
  "@/lib/team/comments-store": { settle: async (_, owner, user, id) => { const r = store.team_comments.find((c) => c.id === id && c.owner_id === owner); r.done_at = "now"; return true; } },
  "@/lib/team/comments": C,
  "@/lib/team/proposal": P,
  "@/lib/team/space-store": { nameFor: async (_, id) => ({ nikos: "Νίκος", maria: "Μαρία" })[id] ?? "" },
  "@/lib/text/resolve-language": L,
  "@/lib/work/versions": { keepVersion: async (_, v) => world.versions.push(v) },
});
const admin = smallTables(store), maria = { id: "maria" }, nikos = { id: "nikos" }, anna = { id: "anna" }, signal = new AbortController().signal;
const doc = () => store.user_documents[0], said = () => store.team_comments[0];

console.log("\n== 2. a proposal ==");
fresh();
const made = await S.propose(admin, maria, item, "c1", signal);
check("one section is written again, and the document is as it was", made.ok && doc().content.html === html && said().proposal_state === "open" && world.asked[0].from === 0 && world.asked[0].to === 1 && /με ΦΠΑ/.test(made.proposal.html), made);
check("whoever asks pays, and nothing of anybody's memory goes in", world.charged[0].user === maria && !("memoryBlock" in world.asked[0]) && world.charged[0].feature === "document_edit");
check("whoever has the document hears of it", world.bells.length === 1 && world.bells[0].userId === "nikos" && world.bells[0].title.startsWith("teamTalk.bell.proposed|Μαρία"));
check("once for each comment", (await S.propose(admin, maria, item, "c1", signal)).code === "already" && world.charged.length === 1);
fresh();
check("for one's own words alone: nobody's credits are spent by somebody else's press", (await S.propose(admin, anna, item, "c1", signal)).code === "not_found" && (await S.propose(admin, anna, item, "c2", signal)).code === "nothing_asked" && world.charged.length === 0);
check("the section is known by its name, and when it is gone nothing is written", await (async () => { doc().content.html = `<h1>Νέο</h1><p>α</p>${html}`; await S.propose(admin, maria, item, "c1", signal); const moved = world.asked[0]?.from === 2; fresh(); doc().content.html = "<h1>Άλλο</h1><p>β</p>"; return moved && (await S.propose(admin, maria, item, "c1", signal)).code === "changed" && world.charged.length === 0; })());
fresh({ part: "", part_name: "" });
check("the whole of a document is not written again from one comment", (await S.propose(admin, maria, item, "c1", signal)).code === "changed" && world.charged.length === 0);
fresh(); world.answer = { ok: false, kind: "provider", detail: "down" };
check("when nothing was written there is no proposal, and it can be asked again", (await S.propose(admin, maria, item, "c1", signal)).ok === false && said().proposal_state === null);

console.log("\n== 3. put in, or left ==");
fresh(); await S.propose(admin, maria, item, "c1", signal); world.bells = [];
check("only whoever has the document puts it in", (await S.decide(admin, maria, item, "c1", true, false)).code === "not_allowed" && (await S.decide(admin, anna, item, "c1", true, true)).code === "not_allowed" && doc().content.html === html);
check("...and then that section changes and no other, and the rest of the document is kept", (await S.decide(admin, nikos, item, "c1", true, false)).ok && doc().content.html === "<h1>Τιμή</h1><p>Μπουφές: 2.400 €, με ΦΠΑ.</p><h1>Όροι</h1><p>Προκαταβολή 30%</p>" && doc().content.kept === 1 && doc().content.locale === "el", doc().content.html);
check("what it was is a version, the thread is settled, and whoever asked hears", world.versions.length === 1 && world.versions[0].content.html === html && world.versions[0].userId === "nikos" && said().done_at === "now" && world.bells.length === 1 && world.bells[0].userId === "maria" && world.bells[0].title.startsWith("teamTalk.bell.used|Νίκος"));
check("once, whoever presses again", (await S.decide(admin, nikos, item, "c1", true, false)).ok === false && world.versions.length === 1);
fresh(); await S.propose(admin, maria, item, "c1", signal);
const both = await Promise.all([S.decide(admin, nikos, item, "c1", true, false), S.decide(admin, nikos, item, "c1", true, false)]);
check("...and of two presses at the same moment one does it", both.filter((b) => b.ok).length === 1 && world.versions.length === 1 && said().proposal_state === "used", [both, world.versions.length]);
fresh(); await S.propose(admin, maria, item, "c1", signal); doc().content.html = html.replace("2.400", "2.600");
check("what was changed since is not written over", (await S.decide(admin, nikos, item, "c1", true, false)).code === "changed" && /2\.600/.test(doc().content.html) && said().proposal_state === "open" && world.versions.length === 0);
fresh(); await S.propose(admin, maria, item, "c1", signal);
const between = { from: (t) => { const q = admin.from(t); if (t === "user_documents") { const update = q.update; q.update = (v) => { doc().updated_at = "t1"; return update(v); }; } return q; } };
check("somebody who writes in it at that moment loses nothing, and it can be put in again", (await S.decide(between, nikos, item, "c1", true, false)).code === "changed" && doc().content.html === html && said().proposal_state === "open");
fresh(); await S.propose(admin, maria, item, "c1", signal);
check("left by whoever asked or whoever has it, and by nobody else", (await S.decide(admin, anna, item, "c1", false, false)).code === "not_allowed" && (await S.decide(admin, maria, item, "c1", false, false)).ok && said().proposal_state === "left" && doc().content.html === html);

console.log("\n== 4. how it is shown ==");
const blocks = B.htmlToBlocks(`<h1>Τιμή</h1><img data-file="${PIC}" src="/api/files/image?path=x" alt="α">`);
const shown = S.drawnHtml(`<h1>Τιμή <script>alert(1)</script></h1><p onclick="x">καλό</p><img data-file="${PIC}" src="https://evil.example/x.png" alt="α"><img data-file="00000000-0000-4000-8000-000000000002/b.png" src="y" alt="β">`, blocks, "item");
check("as words, and a picture only when it is the document's own, by its place and never by its path", !/<script|onclick|evil|data-file|0000-4000/.test(shown) && (shown.match(/<img /g) ?? []).length === (blocks.some((b) => b.kind === "image") ? 1 : 0) && /part=1"/.test(shown), shown);
check("only what has the shape of a proposal is one", P.readKept({ html: "<p>α</p>", was: "0".repeat(64) }) !== null && [null, {}, { html: "", was: "0".repeat(64) }, { html: "<p>α</p>", was: "x" }].every((v) => P.readKept(v) === null));

console.log("\n== 5. the door and the screen ==");
check("who the person is in the team is asked each time, and the thing is one of this team's", /may\(team\.standing, "comment"\)/.test(route) && /itemIn\(admin, team\.ownerId, body\.item\)/.test(route) && route.indexOf('may(team.standing, "comment")') < route.indexOf("itemIn(admin"));
check("whose plan does not write documents is told before anything is spent", route.indexOf("writerGate(a.user)") > 0 && route.indexOf("writerGate(a.user)") < route.indexOf("propose(a.admin"));
check("its price, and that it changes nothing by itself, are said before the comment is sent", /asksIonexa\(words\) && <ProposalPrice chars=/.test(talk) && /proposal\.hint/.test(ui) && /<CostEstimateHint credits=\{credits\}/.test(ui));
check("«put it in» is drawn only for whoever has the document, and the others read whose it is to decide", /\{has \? <button[^]*?team-proposal-use[^]*?: <p [^>]*>\{t\("proposal\.waits"/.test(ui) && /has: named\.shared_by === user\.id/.test(code("src/app/dashboard/team/page.tsx")));
check("it can be stopped", /abortRef\.current\?\.stop\(\)/.test(ui) && /await workSignal\(request, a\.user\)/.test(route));
check("three states and no other, held by the database", /proposal_state text check \(proposal_state in \('open', 'used', 'left'\)\)/.test(sql));
process.exit(end() > 0 ? 1 : 0);
