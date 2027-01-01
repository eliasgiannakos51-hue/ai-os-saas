/*
 * Mutation tests for view-link.test.mjs.
 *
 * Run: node scripts/tests/view-link.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const VIEW = "src/lib/client-link/view.ts", STORE = "src/lib/client-link/store.ts", RULES = "src/lib/client-link/rules.ts", OWNER = "src/app/api/client-links/route.ts", OPEN = "src/app/api/client-links/public/route.ts", PAGE = "src/app/c/[token]/page.tsx", MENU = "src/components/client-link/client-link-menu.tsx", DASH = "src/components/dashboards/dashboards-shell.tsx";
const MUTANTS = [
  { name: "what is written next is read too", file: STORE, from: '.lte("created_at", link.created_at)', to: "", expect: "only until the link was made" },
  { name: "anybody's talk", file: STORE, from: '.eq("conversation_id", link.item_id).eq("user_id", link.user_id)', to: '.eq("conversation_id", link.item_id)', expect: "only until the link was made" },
  { name: "what the system was told is in it", file: VIEW, from: '(m.role === "user" || m.role === "assistant") && ', to: "", expect: "what was asked and what was answered" },
  { name: "a talk without an end", file: VIEW, from: "said.slice(0, MOST_MESSAGES)", to: "said", expect: "a long one shows its beginning" },
  { name: "nobody says that there is more", file: STORE, from: "cut: said.length > MOST_MESSAGES", to: "cut: false", expect: "a long one shows its beginning" },
  { name: "the newer part comes by itself", file: OWNER, from: 'if (a.kind === "chat" && body?.until_now === true)', to: 'if (a.kind === "chat")', expect: "what came after is added by a press" },
  { name: "made without a word about who reads it", file: MENU, from: 'kind === "chat" ? v("whyChat") : ', to: "", expect: "before it is made, it is said" },
  { name: "the rows leave with the numbers", file: VIEW, from: 'return { ...head, is: "number", value: made.value };', to: 'return { ...head, is: "number", value: made.value, table: c.table } as never;', expect: "and never the rows they came from" },
  { name: "a dashboard with no data is an error", file: VIEW, from: " || !c.table?.headers", to: "", expect: "one with no data has no page" },
  { name: "a whiteboard read as numbers", file: STORE, from: 'row.kind === "dashboard" ? dashboardParts', to: "true ? dashboardParts", expect: "a whiteboard is not opened as one" },
  { name: "the formula leaves", file: VIEW, from: "Object.entries(values[i])", to: "Object.entries(books[n] as SheetData)", expect: "what a cell comes to, never its formula" },
  { name: "the sheet nobody sees is seen", file: VIEW, from: "extras.names[n] || `Sheet${n}`", to: "`Sheet${n}`", expect: "each tab under its own name" },
  { name: "a tall sheet whole", file: VIEW, from: "Math.min(last, MOST_SHEET_ROWS)", to: "last", expect: "a tall one shows its first rows" },
  { name: "a stranger writes on a talk", file: OPEN, from: '    if (isViewOnly(found.link.kind)) return no("not_found", 404);\n', to: "", expect: "nothing is written there" },
  { name: "a dashboard asks to be approved", file: RULES, from: 'VIEW_ONLY = ["chat", "dashboard", "sheet"]', to: 'VIEW_ONLY = ["chat", "sheet"]', expect: "the three are only seen" },
  { name: "a talk on the customer's page", file: PAGE, from: "isViewOnly(link.kind) ? <SharedView", to: "false ? <SharedView", expect: "the page of each is its own" },
  { name: "a talk's address gives a picture", file: STORE, from: '  if (link.kind !== "image") return null;\n', to: "", expect: "a picture's address answers only" },
  { name: "made with the switch closed", file: OWNER, from: '  if (!(await linkIsOpen(kind, user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });\n', to: "", expect: "the switch of each kind is asked" },
  { name: "without the migration it only fails", file: OWNER, from: '    if (error?.code === "23514") return NextResponse.json({ ok: false, code: "not_ready" }, { status: 503 });\n', to: "", expect: "before the migration" },
  { name: "the page shows what was stored a minute ago", file: DASH, from: "id={savedId} before={saveNow} disabled={running}", to: "id={savedId} disabled={running}", expect: "the button is in the three tools" },
];

runMutations({ name: "view-link", gate: "scripts/tests/view-link.test.mjs", targets: [VIEW, STORE, RULES, OWNER, OPEN, PAGE, MENU, DASH], mutants: MUTANTS });
