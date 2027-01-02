/*
 * Mutation tests for team-proposal.test.mjs.
 *
 * Run: node scripts/tests/team-proposal.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const RULES = "src/lib/team/proposal.ts", STORE = "src/lib/team/propose.ts", ROUTE = "src/app/api/team/comments/proposal/route.ts", UI = "src/components/team/team-proposal.tsx", TALK = "src/components/team/team-comments.tsx";
const MUTANTS = [
  { name: "the name stays in the wish", file: RULES, from: 'body.replace(/@ionexa(?![\\p{L}\\p{N}])[:,·]?/giu, " ")', to: "body", expect: "the wish is the words without the name" },
  { name: "the thread is longer than the writer takes", file: RULES, from: "if (out.length + line.length + 1 <= MAX_DOC_INSTRUCTION_CHARS) out +=", to: "out +=", expect: "what was said before it goes along" },
  { name: "anybody puts it in", file: RULES, from: "userId === sharedBy;", to: "userId !== \"\";", expect: "only whoever has the document puts it in" },
  { name: "anybody leaves it", file: RULES, from: "o.takesAny || userId === o.sharedBy || userId === o.asked", to: "true", expect: "left by whoever asked" },
  { name: "anybody starts it on their own credits' owner", file: STORE, from: "if (!said || said.user_id !== user.id) return", to: "if (!said) return", expect: "for one's own words alone" },
  { name: "written twice for one comment", file: STORE, from: 'if (said.proposal_state) return no("already", 409);', to: "", expect: "once for each comment" },
  { name: "the whole document when the section is gone", file: STORE, from: 'return at === "" ? null : (all.find((s) => String(s.from) === at) ?? null);', to: "return all.find((s) => String(s.from) === at) ?? all[0];", expect: "the section is known by its name" },
  { name: "nobody hears of a proposal", file: STORE, from: 'await ring(item.shared_by, "proposed", item, said.author, wish);', to: "void 0;", expect: "whoever has the document hears of it" },
  { name: "it is put in over what was changed since", file: STORE, from: " || markOf(doc.blocks.slice(section.from, section.to + 1)) !== kept.was", to: "", expect: "what was changed since is not written over" },
  { name: "somebody who is typing loses it", file: STORE, from: '.eq("updated_at", doc.updatedAt)', to: "", expect: "somebody who writes in it at that moment loses nothing" },
  { name: "it is closed though nothing was written", file: STORE, from: 'await turn("used", "open"); ', to: "", expect: "somebody who writes in it at that moment loses nothing" },
  { name: "no version is kept", file: STORE, from: "  await keepVersion(admin,", to: "  void (async (..._: unknown[]) => undefined)(admin,", expect: "what it was is a version" },
  { name: "put in by every press", file: STORE, from: 'if (!(await turn("open", "used"))) return no("already", 409);', to: "", expect: "...and of two presses at the same moment one does it" },
  { name: "the rest of the document's record is lost", file: STORE, from: "content: { ...doc.content, html: blocksToHtml(next) }", to: "content: { html: blocksToHtml(next) }", expect: "...and then that section changes and no other" },
  { name: "a picture of somebody else's is drawn", file: STORE, from: '.filter((b) => b.kind !== "image" || places.has(b.path))', to: "", expect: "as words, and a picture only when it is the document's own" },
  { name: "what comes from the writer is drawn as it came", file: STORE, from: "  return blocksToHtml(shown).replace(", to: "  return html.replace(", expect: "as words, and a picture only when it is the document's own" },
  { name: "whoever only looks asks for one", file: ROUTE, from: '  if (!may(team.standing, "comment")) return no("not_allowed", 403);\n', to: "", expect: "who the person is in the team is asked each time" },
  { name: "the plan is not asked", file: ROUTE, from: '    if (!(await writerGate(a.user)).ok) return no("not_included", 403);\n', to: "", expect: "whose plan does not write documents" },
  { name: "the price is not said", file: TALK, from: "{proposals && mayAsk && asksIonexa(words) && <ProposalPrice chars={proposals.chars} words={words.length} />}", to: "", expect: "its price, and that it changes nothing by itself" },
  { name: "everybody is shown «put it in»", file: UI, from: "{has ? <button", to: "{true ? <button", expect: "«put it in» is drawn only for whoever has the document" },
  { name: "it cannot be stopped", file: UI, from: "abortRef.current?.stop()", to: "undefined", expect: "it can be stopped" },
];

runMutations({ name: "team-proposal", gate: "scripts/tests/team-proposal.test.mjs", targets: [...new Set(MUTANTS.map((m) => m.file))], mutants: MUTANTS });
