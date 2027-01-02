// Mutation test for team-things.test.mjs: each mutant loses what somebody wrote in a sheet or on a slide, puts it in another's row, or lets
// somebody write who may not.
//
// Run: node scripts/tests/team-things.mutation.mjs
import { runMutations } from "./lib/mutation-runner.mjs";

const TREE = "src/lib/team/tree.ts", SHEET = "src/lib/team/sheet.ts", MERGE = "src/lib/team/merge.ts", THINGS = "src/lib/team/things.ts", STORE = "src/lib/team/things-store.ts", ROUTE = "src/app/api/team/thing/route.ts", PAGE = "src/app/dashboard/team/page.tsx", SHEETS = "src/app/api/sheets/[id]/route.ts", DECK = "src/app/api/presentations/[id]/route.ts", EDIT = "src/app/api/presentations/[id]/edit/route.ts", HOOK = "src/components/team/use-thing.ts", BOOK = "src/components/sheets/use-workbook.ts", CANVAS = "src/app/api/canvases/[id]/route.ts", SQL = "supabase/migrations/20270122000000_team_things.sql";
const MUTANTS = [
  { name: "a row that another put in is not seen", file: SHEET, from: 'for (const axis of ["row", "col"] as const) {', to: 'for (const axis of ["col"] as const) {', expect: "nine thousand rows with one put in" },
  { name: "blank rows tell where things went", file: SHEET, from: 'x.flatMap((l, i) => (l === "" ? [] : [i]))', to: "x.map((_, i) => i)", expect: "a row above, and a number below it" },
  { name: "a formula down the whole column says which row it is", file: SHEET, from: "const worth = (c: string) => 1 / Math.max(1, (seen.get(c) ?? 1) / 2)", to: "const worth = (_c: string) => 1", expect: "what each wrote is there" },
  { name: "another row in its place is the same row", file: SHEET, from: "if (x >= 0 && y >= 0 && a !== c && ((otherMine && c !== base[i]) || (otherTheirs && a !== base[i]))) {", to: "if (false as boolean) {", expect: "what each wrote is there" },
  { name: "a long sheet is all changed", file: MERGE, from: "const stops = [...onlyOnce(a.slice(from, endA), b.slice(from, endB)), [n, m] as const];", to: "const stops = [[n, m] as const];", expect: "nine thousand rows with one put in" },
  { name: "a row that only moved has changed", file: SHEET, from: 'const y = row(p.row), x = col(p.col), to = y > 0 && x > 0 ? refOf(y, x) : ""', to: 'const y = p.row, x = p.col, to = y > 0 && x > 0 ? refOf(y, x) : ""', expect: "what is said to have changed is those two" },
  { name: "whoever is under a new row stays at its number", file: SHEET, from: "return (at) => (at > to.length", to: "return (at) => at || (at > to.length", expect: "goes down with it" },
  { name: "what one took out comes back", file: TREE, from: "if (mine === GONE) return theirs === GONE || (was !== GONE && alike(was, theirs)) ? GONE : theirs;", to: "if (mine === GONE) return theirs;", expect: "a part that one took out and the other left is out" },
  { name: "an order is nobody's", file: TREE, from: "  return orderOfMine(was, mine, theirs, out, ids);", to: "  return out;", expect: "an order that one of them alone changed" },
  { name: "of two halves of a sentence one is lost", file: TREE, from: 'if (how.words && typeof mine === "string"', to: 'if (!how.words && typeof mine === "string"', expect: "two forms of a line of words" },
  { name: "whoever is on a slide is left on another", file: THINGS, from: "return to >= 0 ? to : Math.max(0, Math.min(at, now.slides.length - 1));", to: "return Math.max(0, Math.min(at, now.slides.length - 1));", expect: "stays on it when another puts one in" },
  { name: "what is typed is written over what another wrote", file: THINGS, from: "if (!began || !from || began.deck === now || !onlyWords) return next;", to: "return next;", expect: "goes in around what another wrote on it" },
  { name: "a presentation is put together as it comes", file: THINGS, from: "return (parseStoredDeck(both) ?? theirs) as Bodies[K];", to: "return (parseStoredDeck(theirs) ?? both) as Bodies[K];", expect: "what each wrote, on its slide" },
  { name: "written over whatever is there", file: STORE, from: "  if (now.rev !== o.rev) return { ok: false, now };\n", to: "", expect: "over an older one: nothing is written" },
  { name: "the number is only looked at before", file: STORE, from: '.eq("user_id", o.item.shared_by).eq("rev", o.rev).select("rev")', to: '.eq("user_id", o.item.shared_by).select("rev")', expect: "the number is asked of the update itself" },
  { name: "any photo by its name", file: STORE, from: 's.image?.kind === "own" && !had.has(s.image.path) ? { ...s, image: null } : s', to: "s", expect: "a photo that is not in it" },
  { name: "the model writes over them", file: STORE, from: "raw: joinThing(o.kind, o.was, o.made, now.body as Bodies[K], o.said)", to: "raw: o.made", expect: "a change in words goes in around" },
  { name: "no earlier version", file: STORE, from: "  if (tool) await keepVersion(admin, {", to: "  if (false as boolean) await keepVersion(admin, {", expect: "is an earlier version of whoever has it" },
  { name: "the route does not ask", file: ROUTE, from: 'return write && !mayWith(team.standing, "write", item) ? no("not_allowed", 403) : { admin, user, item, kind: item.kind };', to: "return { admin, user, item, kind: item.kind };", expect: "asked again on every request" },
  { name: "how it was, for everybody", file: ROUTE, from: 'asked(q.get("item"), before !== null)', to: 'asked(q.get("item"), false)', expect: "how it was before is given" },
  { name: "the page without the tool", file: PAGE, from: "if (isThingKind(named.kind) && (await isFeatureOn(STAGE[named.kind], user))) {", to: "if (isThingKind(named.kind)) {", expect: "has the tool it is written with" },
  { name: "their own sheet over the team's", file: SHEETS, from: '  if (common) return NextResponse.json({ ok: false, code: "together"', to: '  if (!common && o.id === "") return NextResponse.json({ ok: false, code: "together"', expect: "one's own page never writes over" },
  { name: "their own presentation over the team's", file: DECK, from: '    if (common) return NextResponse.json({ error: "together"', to: '    if (!common && id === "") return NextResponse.json({ error: "together"', expect: "one's own page never writes over" },
  { name: "their own board over the team's", file: CANVAS, from: '  if (common) return NextResponse.json({ ok: false, code: "together"', to: '  if (!common && o.row.id === "") return NextResponse.json({ ok: false, code: "together"', expect: "and of a whiteboard the same" },
  { name: "a dashboard is written as a whiteboard", file: STORE, from: 'kind === "whiteboard" ? asked.eq("kind", "whiteboard") : asked', to: "asked", expect: "a dashboard, which is kept in the same table" },
  { name: "an arrow to nowhere", file: THINGS, from: "return readBoard(joined(base, mine, theirs, { words: true })) as Bodies[K];", to: "return joined(base, mine, theirs, { words: true }) as Bodies[K];", expect: "an arrow goes with the end" },
  { name: "what was made there is dropped", file: BOOK, from: "keepForTeam(d.item, { base: kept.current, mine: now.current });", to: "", expect: "with what was made there" },
  { name: "the change in words is blind", file: EDIT, from: "    if (common) {\n      const put = await putThingAround(", to: "    if (false as boolean) {\n      const put = await putThingAround(", expect: "nor does a change in words" },
  { name: "undo takes back the others' too", file: HOOK, from: "join(step.made, step.was, was)", to: "step.was", expect: "undo takes back what this person did" },
  { name: "the writer chooses the number", file: SQL, from: "  new.rev := old.rev + (case when new.books", to: "  new.rev := new.rev + (case when new.books", expect: "the number is counted by the database" },
];

runMutations({ name: "team-things", gate: "scripts/tests/team-things.test.mjs", targets: [TREE, SHEET, MERGE, THINGS, STORE, ROUTE, PAGE, SHEETS, DECK, EDIT, HOOK, BOOK, CANVAS, SQL], mutants: MUTANTS });
