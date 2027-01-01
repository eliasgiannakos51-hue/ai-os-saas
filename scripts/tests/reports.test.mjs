/*
 * «ΠΡΟΒΛΗΜΑ;», WHAT WAS WRONG WITH AN ANSWER, AND REPORTS OF PUBLISHED PAGES
 * (docs/QUEUE.md H41.3, H41.4, CM43.4, AD42.8; the switch "help-desk").
 *
 * Run: node scripts/tests/reports.test.mjs
 *
 * The screens are walked in scripts/tests/reports.prodtest.mjs and the table's rights in
 * scripts/tests/reports.dbtest.mjs. Here: what may be reported and by whom, what the owner may see of
 * a conversation, and that nothing of a page is kept beyond what the form says.
 */
import { existsSync, readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const R = await loadTs("src/lib/reports/rules.ts");
const code = (p) => stripComments(readFileSync(p, "utf8"));
const sql = readFileSync("supabase/migrations/20270111000000_reports.sql", "utf8");
const own = code("src/app/api/reports/route.ts"), open = code("src/app/api/reports/content/route.ts"), owner = code("src/app/api/admin/reports/route.ts"), store = code("src/lib/reports/store.ts");

console.log("\n== 1. which page ==");
check("a path of the app, without what stood after it", R.pageOf("/dashboard/chat?c=123#x") === "/dashboard/chat" && R.pageOf("//evil.example/x") === "" && R.pageOf("https://x.example") === "" && R.pageOf(7) === "");
const at = (v) => R.publishedAt(v, "https://ionexa.example", ["ionexa.site", ""]);
check("what is published here, by its address", at("https://ionexa.example/b/fournos")?.kind === "card" && at("ionexa.example/c/abc")?.kind === "client" && at("https://ionexa.example/app/menu")?.kind === "app" && at("https://ionexa.example/g/x?y=1")?.address === "https://ionexa.example/g/x" && at("https://acme.ionexa.site/")?.kind === "site");
check("nothing that is not ours, and no page of the app itself", ["https://ionexa.example/", "https://ionexa.example/dashboard/chat", "https://ionexa.example/b", "https://evil-ionexa.site/x", "https://ionexa.site.evil.example/b/x", "javascript:alert(1)", "https://u:p@ionexa.example/b/x", "", 5].every((v) => at(v) === null));
check("each address it knows is a page that exists", ["b/[slug]", "c/[token]", "app/[slug]", "g/[slug]"].every((p) => existsSync(`src/app/${p}/page.tsx`)));
for (const [p, path] of [["b/[slug]", "/b/"], ["c/[token]", "/c/"], ["app/[slug]", "/app/"], ["g/[slug]", "/g/"]]) check(`${path} says where to report it, with its own address`, code(`src/app/${p}/page.tsx`).includes(`<ReportLink path={\`${path}$`));

console.log("\n== 2. who may report, and what is asked ==");
check("anybody reports a page: no session is read", !/getUser|createClient/.test(open) && /scope: "report_content", identifier: getClientIp\(request\)/.test(open));
check("what the law asks for: the page, why, the words, an address, good faith", ["not_ours", "no_reason", "too_short", "bad_email", "good_faith"].every((c) => open.includes(`no("${c}", 400)`)) && /if \(body\.goodFaith !== true\)/.test(open));
check("harm to a child is reported without a name", /if \(email \? !isEmail\(email\) : body\.reason !== "child"\) return no\("bad_email", 400\);/.test(open));
check("the reasons have words in ten languages, and the two that cannot wait are among them", ["ar", "de", "el", "en", "es", "fr", "it", "ja", "pt", "zh"].every((l) => R.CONTENT_REASONS.every((r) => JSON.parse(readFileSync(`messages/${l}.json`, "utf8")).reports.content.reasons[r]?.length > 1)) && R.CONTENT_REASONS.slice(0, 2).join() === "child,illegal");
check("a report names no account, and its address goes when it is closed", /user_id: r\.kind === "content" \? null :/.test(store) && /\.\.\.\(close \? \{ closed_at: now, email: "", picture: "" \} : \{\}\)/.test(owner));

console.log("\n== 3. a conversation is its person's ==");
check("an answer is read only with the tick, and from their own row", /if \(kind === "answer" && body\?\.mayRead === true && typeof body\.messageId === "string"\)/.test(own) && /\.eq\("id", body\.messageId\)\.eq\("user_id", user\.id\)\.eq\("role", "assistant"\)/.test(own) && /const supabase = await createClient\(\)/.test(own));
const ask = code("src/components/reports/report-answer.tsx"), row = code("src/components/chat/answer-actions.tsx"), chat = code("src/components/chat/chat-workspace.tsx");
check("a screenshot goes when its report is closed, and when it was never kept", /if \(close && row\.picture\) await dropPicture\(row\.picture\);/.test(owner) && /if \(error && r\.picture\) await dropPicture\(r\.picture\);/.test(store));
check("the tick starts empty", /\[mayRead, setMayRead\] = useState\(false\)/.test(ask));
check("the thumb is kept first, and the question comes only after a thumb down", /if \(!res\.ok\) throw new Error\(String\(res\.status\)\);\s*onRated\?\.\(next\);/.test(row) && /setWhyFor\(askWhy && rating === -1 \? msg\.id : null\)/.test(chat));
check("the owner's mail says that there is one and nothing of what it says", /subject: what, text: t\("reports\.mail\.where"\)/.test(store) && !/text: r\.body/.test(store));
check("a screenshot is drawn again, so nothing hidden in the file is kept", /\.rotate\(\)\.resize\(\{ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true \}\)\.jpeg\(/.test(store) && !/withMetadata|keepMetadata/.test(store) && /upload\(path, drawn,/.test(store));

console.log("\n== 4. the owner's list ==");
const X = (id, kind, reason, createdAt, closedAt = null) => ({ id, kind, reason, createdAt, closedAt });
const order = R.inOrder([X("old", "problem", "", "2027-01-01"), X("shut", "content", "child", "2026-12-01", "2026-12-02"), X("new", "answer", "", "2027-01-03"), X("law", "content", "illegal", "2027-01-04"), X("child", "content", "child", "2027-01-02")]).map((r) => r.id).join();
check("what cannot wait first, then the oldest, and what is closed last", order === "child,law,old,new,shut", order);
check("the owner alone, behind both locks, before anything is read", (owner.match(/const me = await owner\(\);\s*if \(me instanceof NextResponse\) return me;/g) ?? []).length === 2 && /isAdminEmail\(user\.email\) && \(await isFeatureOn\("admin-dashboard", user\)\)/.test(owner));
check("every look and every answer is written down", /logAdminAction\(me\.email \?\? "", "view_reported_content"/.test(owner) && /logAdminAction\(me\.email \?\? "", "answer_report"/.test(owner));
check("nobody's page is taken down and no account is touched from here", !/suspend|published: false|deleteUser|\.delete\(\)/.test(owner));
check("it says which way the answer went, or that it did not", (store.match(/return \{ bell, mail: false \};/g) ?? []).length === 2 && /return \{ bell, mail: !error \};/.test(store) && /d\.mail \? t\("went"\) : d\.bell \? t\("wentBell"\) : t\("wentNowhere"\)/.test(code("src/components/admin/reports-tab.tsx")));

console.log("\n== 5. the table ==");
check("the server writes it, and who wrote reads their own", /revoke all on public\.reports from anon, authenticated;/.test(sql) && /grant select on public\.reports to authenticated;/.test(sql) && /for select using \(auth\.uid\(\) = user_id\)/.test(sql) && !/for (insert|update|delete|all)/i.test(sql));
check("the kinds and the ends are the same in both", R.REPORT_KINDS.every((k) => sql.includes(`'${k}'`)) && sql.includes(`length(body) <= ${R.MOST_WORDS})`) && sql.includes(`length(quoted) <= ${R.MOST_QUOTED})`));
check("before the migration it says so, and nothing is promised", /if \(notThere\(error\)\) return "not_ready";/.test(store) && /code: "not_ready"/.test(own) && /no\("not_ready", 503\)/.test(open));
check("kept first, told after", store.indexOf('.from("reports").insert(') > 0 && store.indexOf('.from("reports").insert(') < store.indexOf("await tellOwner(r);"));
process.exit(end() > 0 ? 1 : 0);
