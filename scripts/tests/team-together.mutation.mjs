// Mutation test for team-together.test.mjs: each mutant loses somebody's words, or lets somebody write who may not.
//
// Run: node scripts/tests/team-together.mutation.mjs
import { runMutations } from "./lib/mutation-runner.mjs";

const DOCPAGE = "src/components/documents/document-page.tsx", MERGE = "src/lib/team/merge.ts", STORE = "src/lib/team/together-store.ts", SPACE = "src/lib/team/space.ts", ROUTE = "src/app/api/team/write/route.ts", RIGHTS = "src/app/api/team/space/route.ts", PAGE = "src/app/dashboard/team/page.tsx", OWN = "src/app/api/documents/[id]/route.ts", SHELL = "src/components/documents/documents-shell.tsx", EDIT = "src/app/api/documents/[id]/edit/route.ts", OLD = "src/app/dashboard/documents/[id]/page.tsx", SQL = "supabase/migrations/20270121000000_team_write.sql";
const MUTANTS = [
  { name: "the other's new paragraphs are dropped", file: MERGE, from: "out.push(...fresh[0], ...(same(fresh[0], fresh[1]) ? [] : fresh[1]));", to: "out.push(...fresh[0]);", expect: "a new paragraph from each" },
  { name: "what one took out comes back", file: MERGE, from: "if (of >= i && of < toI && other[of] < 0 && was[of] === list[n]) continue;", to: "", expect: "taken out by one and left alone" },
  { name: "two words run into one", file: MERGE, from: 'LETTER.test(start[0] ?? "") ? [" "] : []', to: 'LETTER.test(start[0] ?? "") ? [] : []', expect: "no two words run into one" },
  { name: "the last to come wins", file: MERGE, from: "  return [...first, ...(LETTER", to: "  if (first.length) return first;\n  return [...first, ...(LETTER", expect: "at the same place: both stay" },
  { name: "a split paragraph is read without its other half", file: MERGE, from: "/ letters(list[end]).length >= FROM) end++;", to: "/ letters(list[end]).length >= 2) end++;", expect: "one splits a paragraph" },
  { name: "the caret stays at its number", file: MERGE, from: "if (to[i] >= 0) last = starts[to[i]] + inside;", to: "if (to[i] >= 0) last = seen + inside;", expect: "the caret stays beside the letters" },
  { name: "a change for every letter", file: MERGE, from: "if (there) there.now = n.now; else out.push({ ...n });", to: "out.push({ ...n });", expect: "letter by letter is one change" },
  { name: "written over whatever is there", file: STORE, from: "if (now.rev !== o.rev) return { ok: false, now };", to: "", expect: "over an older one: nothing is written" },
  { name: "the number is only looked at before", file: STORE, from: '.eq("user_id", o.item.shared_by).eq("rev", o.rev).select(', to: '.eq("user_id", o.item.shared_by).select(', expect: "the number is asked of the update itself" },
  { name: "any picture by its name", file: STORE, from: 'b.kind !== "image" || had.has(b.path)', to: "true", expect: "a picture that is not in it" },
  { name: "a row for every moment", file: STORE, from: '.eq("who", who).gte("at", since)', to: '.eq("who", "").gte("at", since)', expect: "the same person a moment later" },
  { name: "somebody who left is still here", file: STORE, from: '.neq("who", user.id).gte("at", new Date(Date.now() - HERE_SECONDS * 1000).toISOString())', to: '.neq("who", user.id)', expect: "not those who left a minute ago" },
  { name: "another thing's history", file: STORE, from: '.select("before").eq("id", id).eq("item", item.id)', to: '.select("before").eq("id", id)', expect: "the whole before it can be had" },
  { name: "the model writes over them", file: STORE, from: "html: together(o.was, o.made, now.html)", to: "html: o.made", expect: "a change by words goes in around" },
  { name: "whoever only looks writes", file: SPACE, from: "may(who, act) && letsFor(item.kind)", to: "letsFor(item.kind)", expect: "no more than one's place in the team" },
  { name: "everything common is written in", file: SPACE, from: '(act === "write" ? item.lets === "write" : item.lets !== "see")', to: 'item.lets !== "see"', expect: "no more than the thing lets" },
  { name: "a dashboard too, where nothing puts them together", file: SPACE, from: 'WRITTEN_TOGETHER: readonly TeamKind[] = ["document", "sheet", "slides", "whiteboard"]', to: 'WRITTEN_TOGETHER: readonly TeamKind[] = ["document", "sheet", "slides", "whiteboard", "dashboard"]', expect: "what several cannot write at once" },
  { name: "the route does not ask", file: ROUTE, from: 'return write && !mayWith(team.standing, "write", item) ? no("not_allowed", 403) : { admin, user, item };', to: "return { admin, user, item };", expect: "asked again on every request" },
  { name: "how it was, for everybody", file: ROUTE, from: 'asked(q.get("item"), before !== null)', to: 'asked(q.get("item"), false)', expect: "how it was before is given" },
  { name: "anybody says who writes", file: RIGHTS, from: "    if (!letsFor(item.kind).includes(lets)) return no(\"invalid\", 400);\n", to: "", expect: "who says what the team may do" },
  { name: "the page for everybody", file: PAGE, from: 'searchParams?.write === "1" && mayWith(team.standing, "write", named)', to: 'searchParams?.write === "1"', expect: "the page is opened only for" },
  { name: "their own page writes over the team", file: OWN, from: "{ status: done.ok ? 200 : 409 }", to: "{ status: 200 }", expect: "one's own page never writes over" },
  { name: "...and sends the same again", file: SHELL, from: "      html = together(from.html, html, now.html);\n", to: "", expect: "one's own page never writes over" },
  { name: "the change by words is blind", file: EDIT, from: "    if (common) {\n      const put = await putAround(", to: "    if (false as boolean) {\n      const put = await putAround(", expect: "nor the model's half a minute" },
  { name: "the older page opens it too", file: OLD, from: "  if (common) redirect(", to: "  if (!common && params.id === \"\") redirect(", expect: "nor the older page" },
  { name: "a word typed between two runs into the next", file: DOCPAGE, from: '(node as Text).insertData(left, "\\u00a0");', to: "void 0;", expect: "a space that is not stored" },
  { name: "the writer chooses the number", file: SQL, from: "  new.rev := old.rev + (case", to: "  new.rev := new.rev + (case", expect: "the number is counted by the database" },
];

runMutations({ name: "team-together", gate: "scripts/tests/team-together.test.mjs", targets: [DOCPAGE, MERGE, STORE, SPACE, ROUTE, RIGHTS, PAGE, OWN, SHELL, EDIT, OLD, SQL], mutants: MUTANTS });
