/*
 * Mutation tests for reports.test.mjs.
 *
 * Run: node scripts/tests/reports.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const RULES = "src/lib/reports/rules.ts", STORE = "src/lib/reports/store.ts", OWN = "src/app/api/reports/route.ts", OPEN = "src/app/api/reports/content/route.ts", OWNER = "src/app/api/admin/reports/route.ts", ASK = "src/components/reports/report-answer.tsx", ROW = "src/components/chat/chat-workspace.tsx", CARD = "src/app/b/[slug]/page.tsx", SQL = "supabase/migrations/20270111000000_reports.sql";
const MUTANTS = [
  { name: "the address keeps what stood after it", file: RULES, from: "v.split(/[?#]/)[0]", to: "v", expect: "a path of the app" },
  { name: "a host that only ends like ours", file: RULES, from: "host.endsWith(`.${h}`)", to: "host.endsWith(h)", expect: "nothing that is not ours" },
  { name: "a page of the app is reported", file: RULES, from: "first in kinds && second ?", to: "first ?", expect: "nothing that is not ours" },
  { name: "an address with a name in it", file: RULES, from: " || url.username || url.password", to: "", expect: "nothing that is not ours" },
  { name: "apps are not known", file: RULES, from: 'app: "app", ', to: "", expect: "what is published here" },
  { name: "what may hurt a child waits its turn", file: RULES, from: 'FIRST.includes(r.reason) ? 0 : 1', to: "FIRST.includes(r.reason) ? 1 : 1", expect: "what cannot wait first" },
  { name: "no good faith asked", file: OPEN, from: 'if (body.goodFaith !== true) return no("good_faith", 400);', to: "", expect: "what the law asks for" },
  { name: "a name asked of who reports harm to a child", file: OPEN, from: 'body.reason !== "child"', to: "true", expect: "harm to a child is reported without a name" },
  { name: "no limit on reports", file: OPEN, from: 'scope: "report_content"', to: 'scope: "x"', expect: "anybody reports a page" },
  { name: "a report carries the account", file: STORE, from: 'r.kind === "content" ? null :', to: "", expect: "a report names no account" },
  { name: "the address stays for ever", file: OWNER, from: ', email: "", picture: ""', to: ', picture: ""', expect: "a report names no account" },
  { name: "the conversation is read without the tick", file: OWN, from: "body?.mayRead === true && ", to: "", expect: "an answer is read only with the tick" },
  { name: "anybody's answer is read", file: OWN, from: '.eq("user_id", user.id).eq("role", "assistant")', to: '.eq("role", "assistant")', expect: "an answer is read only with the tick" },
  { name: "the screenshot stays when the report is closed", file: OWNER, from: "if (close && row.picture) await dropPicture(row.picture);", to: "", expect: "a screenshot goes when its report is closed" },
  { name: "the tick starts ticked", file: ASK, from: "[mayRead, setMayRead] = useState(false)", to: "[mayRead, setMayRead] = useState(true)", expect: "the tick starts empty" },
  { name: "asked after a thumb up too", file: ROW, from: "askWhy && rating === -1 ?", to: "askWhy ?", expect: "the thumb is kept first" },
  { name: "the words go out in the owner's mail", file: STORE, from: 'text: t("reports.mail.where")', to: "text: r.body", expect: "the owner's mail says that there is one" },
  { name: "the file is kept as it came", file: STORE, from: "upload(path, drawn,", to: "upload(path, bytes,", expect: "a screenshot is drawn again" },
  { name: "any admin page switch", file: OWNER, from: 'isAdminEmail(user.email) && ', to: "", expect: "the owner alone" },
  { name: "an answer nobody wrote down", file: OWNER, from: 'await logAdminAction(me.email ?? "", "answer_report"', to: 'void (me.email ?? "", "answer_report"', expect: "every look and every answer is written down" },
  { name: "says it went when it did not", file: STORE, from: "return { bell, mail: false };", to: "return { bell, mail: true };", expect: "it says which way the answer went" },
  { name: "an account writes reports itself", file: SQL, from: "revoke all on public.reports from anon, authenticated;", to: "", expect: "the server writes it" },
  { name: "before the migration it says sent", file: STORE, from: 'if (notThere(error)) return "not_ready";', to: 'if (notThere(error)) return "kept";', expect: "before the migration it says so" },
  { name: "a card without the link", file: CARD, from: "<ReportLink path={`/b/${", to: "<span data-x={`/b/${", expect: "/b/ says where to report it" },
];

runMutations({ name: "reports", gate: "scripts/tests/reports.test.mjs", targets: [RULES, STORE, OWN, OPEN, OWNER, ASK, ROW, CARD, SQL], mutants: MUTANTS });
