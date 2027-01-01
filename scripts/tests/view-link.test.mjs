/*
 * A LINK THAT IS ONLY SEEN (docs/QUEUE.md PAR-20 and DB49.5; the switch "view-link").
 *
 * Run: node scripts/tests/view-link.test.mjs
 *
 * A talk, a dashboard and a sheet at an address of their own. Here: that what leaves is what is seen and
 * never what is behind it, that a talk stops where its link was made, and that nobody can write there.
 * Opened by a stranger, in the built app: scripts/tests/view-link.prodtest.mjs.
 */
import { readFileSync } from "node:fs";
import { loadTs, loadTsLinked } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const V = await loadTsLinked("src/lib/client-link/view.ts"), R = await loadTs("src/lib/client-link/rules.ts");
const code = (p) => stripComments(readFileSync(p, "utf8"));
const store = code("src/lib/client-link/store.ts"), owner = code("src/app/api/client-links/route.ts"), open = code("src/app/api/client-links/public/route.ts"), page = code("src/app/c/[token]/page.tsx"), view = code("src/components/client-link/shared-view.tsx"), menu = code("src/components/client-link/client-link-menu.tsx");

console.log("\n== 1. a talk ==");
const talk = V.talkParts([{ role: "user", content: "Πόσο κάνει;" }, { role: "system", content: "κρυφό" }, { role: "assistant", content: "**12 €**" }, { role: "assistant", content: "  " }]);
check("what was asked and what was answered, and nothing else of it", JSON.stringify(talk.map((p) => [p.is, p.text])) === JSON.stringify([["said", "Πόσο κάνει;"], ["answer", "**12 €**"]]));
check("only until the link was made, and only its owner's own", /from\("chat_messages"\)\.select\("role, content"\)\.eq\("conversation_id", link\.item_id\)\.eq\("user_id", link\.user_id\)\.lte\("created_at", link\.created_at\)/.test(store));
check("no file, no memory and no mark of where it came from is read", !/attachments|provenance|chat_memory/.test(store));
check("a long one shows its beginning and says so", V.talkParts(Array.from({ length: 900 }, () => ({ role: "user", content: "α" }))).length === R.MOST_MESSAGES && /limit\(MOST_MESSAGES \+ 1\)/.test(store) && /cut: said\.length > MOST_MESSAGES/.test(store) && /item\.cut && .*t\("cut"\)/.test(view));
check("what came after is added by a press, and only in a talk", /if \(a\.kind === "chat" && body\?\.until_now === true\)/.test(owner) && /update\(\{ created_at: new Date\(\)\.toISOString\(\) \}\)\.eq\("user_id", a\.userId\)\.eq\("kind", "chat"\)\.eq\("item_id", a\.id\)/.test(owner) && /make\(true\)/.test(menu));
check("before it is made, it is said what will be read", /kind === "chat" \? v\("whyChat"\) : kind === "dashboard" \? v\("whyDashboard"\) : kind === "sheet" \? v\("whySheet"\)/.test(menu));

console.log("\n== 2. a dashboard ==");
const table = { headers: ["Πελάτης", "Μήνας", "Ποσό"], rows: [["Μυστικός Α", "2026-10-03", "100,50"], ["Μυστικός Β", "2026-10-20", "20"], ["Μυστικός Γ", "2026-11-02", "7"]] };
const tile = (o) => ({ id: "x", kind: "number", title: "Σύνολο", measure: "Ποσό", agg: "sum", by: null, period: null, filter: null, limit: 12, ...o });
const dash = V.dashboardParts({ dashboard: { title: "", tiles: [tile({}), tile({ kind: "bar", title: "Ανά μήνα", by: "Μήνας", period: "month" })] }, table });
check("its numbers, worked out from the whole table", dash[0].is === "number" && dash[0].value === 127.5 && dash[1].is === "chart" && dash[1].as === "bar" && JSON.stringify(dash[1].points.map((p) => p.value)) === "[120.5,7]", dash);
check("and never the rows they came from", !JSON.stringify(dash).includes("Μυστικός") && !JSON.stringify(dash).includes("headers"));
const none = (raw) => { try { return V.dashboardParts(raw) === null; } catch { return false; } };
check("one with no data has no page", none({ dashboard: { title: "", tiles: [] }, table }) && none({ dashboard: { title: "", tiles: [tile({})] }, table: null }) && none(null));
check("a whiteboard is not opened as one", /row\.kind === "dashboard" \? dashboardParts/.test(store));

console.log("\n== 3. a sheet ==");
const book = V.sheetParts({ 1: { A1: "Ψωμί", B1: "2", A2: "Γάλα", B2: "1,5", B3: "=B1*10" }, 2: {}, 1000: { C1: "Τιμές", B1: "Οκτώβριος" } });
check("each tab under its own name, and an empty one is not there", book.title === "Τιμές" && book.parts.length === 1 && book.parts[0].name === "Οκτώβριος");
check("what a cell comes to, never its formula", book.parts[0].rows[2][1] === "20" && !JSON.stringify(book).includes("=B1"), book.parts[0].rows);
const tall = V.sheetParts({ 1: Object.fromEntries(Array.from({ length: 700 }, (_, i) => [`A${i + 1}`, `γ${i}`])) }).parts[0];
check("a tall one shows its first rows and how many more there are", tall.rows.length === R.MOST_SHEET_ROWS && tall.more === 200);
check("what cannot be read has no page", V.sheetParts(null) === null && V.sheetParts({ 1: {} }) === null && V.sheetParts("x") === null);

console.log("\n== 4. whoever has the address ==");
check("the three are only seen, and the other four still take a word", JSON.stringify(R.CLIENT_KINDS.filter(R.isViewOnly)) === '["chat","dashboard","sheet"]' && R.CLIENT_KINDS.length === 7);
check("nothing is written there, whatever is sent", /if \(isViewOnly\(found\.link\.kind\)\) return no\("not_found", 404\);/.test(open) && open.indexOf("isViewOnly(found") < open.indexOf('body.what === "approve"') && !/<form|<button|<input|fetch\(/.test(view));
check("the page of each is its own", /isViewOnly\(link\.kind\) \? <SharedView item=\{item\} kind=\{link\.kind\} \/> : <ClientPageView/.test(page));
check("an answer is drawn as Chat draws it, and never as raw HTML", /<SharedAnswer content=\{part\.text\} \/>/.test(view) && /^"use client";[\s\S]*<MessageContent content=\{content\} \/>/.test(code("src/components/client-link/shared-answer.tsx").trim()) && !/dangerouslySetInnerHTML/.test(view));
check("a picture's address answers only for a result that has pictures", /if \(link\.kind !== "image"\) return null;/.test(store));
check("the switch of each kind is asked before anything is made", owner.indexOf("await linkIsOpen(kind, user)") > 0 && owner.indexOf("await linkIsOpen(kind, user)") < owner.indexOf("export async function GET"));
check("before the migration it says that a step is missing", /error\?\.code === "23514"\) return NextResponse\.json\(\{ ok: false, code: "not_ready" \}, \{ status: 503 \}\)/.test(owner) && /d\?\.code === "not_ready"\) missing\.current = true/.test(menu));
const where = { "src/app/dashboard/chat/page.tsx": /link=\{await isFeatureOn\("view-link", user\)\}/, "src/app/dashboard/dashboards/page.tsx": /link=\{await isFeatureOn\("view-link", user\)\}/, "src/app/dashboard/sheets/page.tsx": /link=\{await isFeatureOn\("view-link", user\)\}/, "src/components/chat/chat-workspace.tsx": /link && activeConversation && <div className="shrink-0"><ClientLinkMenu kind="chat"/, "src/components/dashboards/dashboards-shell.tsx": /link && savedId \? <ClientLinkMenu kind="dashboard" id=\{savedId\} before=\{saveNow\}/, "src/components/sheets/sheets-stage.tsx": /link && book\.id && full && <ClientLinkMenu kind="sheet" id=\{book\.id\} before=\{book\.save\}/ };
const missing = Object.entries(where).filter(([p, re]) => !re.test(code(p))).map(([p]) => p);
check("the button is in the three tools, behind the switch, and what is open is stored first", Object.keys(where).length === 6 && missing.length === 0, missing);
process.exit(end() > 0 ? 1 : 0);
