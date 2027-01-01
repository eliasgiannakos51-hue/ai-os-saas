/*
 * WHAT WAITS FOR A YES (docs/MASTER.md, Part 18 §4.4; the switch "waiting-list").
 *
 * Run: node scripts/tests/waiting.test.mjs
 *
 * The page and the number are walked in scripts/tests/waiting.prodtest.mjs. Here: the order, that
 * each answer goes to the route its own tool already has, and that nothing is decided in a new way.
 */
import { existsSync, readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const W = await loadTs("src/lib/waiting/list.ts");
const code = (p) => stripComments(readFileSync(p, "utf8"));
const load = code("src/lib/waiting/load.ts"), route = code("src/app/api/waiting/route.ts"), list = code("src/components/waiting/waiting-list.tsx"), number = code("src/components/waiting/waiting-number.tsx"), page = code("src/app/dashboard/waiting/page.tsx");
const item = (id, kind, at, made, more) => ({ id, kind, title: "x", words: "y", then: [], at, href: "/x", made, ...more });

console.log("\n== 1. in what order ==");
const ordered = W.inOrder([item("c1", "comment", null, "2027-01-01T08:00Z"), item("p", "post", "2027-01-03T09:00:00+02:00"), item("c2", "comment", null, "2027-01-02T08:00Z"), item("r", "run", "2027-01-02T09:00:00Z")]);
check("what ends first is first, and then the newest word of a customer", ordered.map((i) => i.id).join() === "r,p,c2,c1", ordered.map((i) => i.id));
check("when it was written stays here", ordered.every((i) => !("made" in i)));

console.log("\n== 2. where each answer goes ==");
const run = item("11111111-1111-4111-8111-111111111111", "run"), post = item("s:x", "post", null, null, { set: "22222222-2222-4222-8222-222222222222", platform: "x" }), comment = item("33333333-3333-4333-8333-333333333333", "comment");
check("an automation: its own approve and its own cancel", W.answerTo(run, true).url === `/api/automations/runs/${run.id}/approve` && W.answerTo(run, false).url === `/api/automations/runs/${run.id}/cancel` && W.answerTo(run, true).method === "POST");
const ask = W.answerTo(post, true);
check("a post: approved alone, with none of its words sent back", ask.url === `/api/posts/${post.set}` && ask.method === "PUT" && JSON.stringify(ask.body) === '{"posts":[],"approve":["x"]}', ask);
check("a customer's word: marked as done", JSON.stringify(W.answerTo(comment, true)) === `{"url":"/api/client-links/comments","method":"PATCH","body":{"id":"${comment.id}","done":true}}`);
check("a post and a comment have no «no»: they wait, and their tool is where they change", W.answerTo(post, false) === null && W.answerTo(comment, false) === null && /\{canRefuse\(item\.kind\) && <button type="button" data-testid="waiting-no"/.test(list) && W.canRefuse("run") && W.canRefuse("booking") && !W.canRefuse("post") && !W.canRefuse("comment"));
const routes = ["src/app/api/automations/runs/[runId]/approve/route.ts", "src/app/api/automations/runs/[runId]/cancel/route.ts", "src/app/api/posts/[id]/route.ts", "src/app/api/client-links/comments/route.ts"];
check("each of them is a route that exists, with that method", routes.length === 4 && routes.every((p) => existsSync(p)) && /export async function POST/.test(code(routes[0])) && /export async function POST/.test(code(routes[1])) && /export async function PUT/.test(code(routes[2])) && /export async function PATCH/.test(code(routes[3])));
check("this list decides nothing itself: it only reads", !/\.(insert|update|delete|upsert|rpc)\(/.test(load + route + page) && /export async function GET\(/.test(route) && !/export async function (POST|PUT|PATCH|DELETE)/.test(route));

console.log("\n== 3. whose, and what of it ==");
const reads = [...load.matchAll(/db\.from\("([a-z_]+)"\)((?:(?!db\.from\()[\s\S])*)/g)];
check("every read names the account", reads.length === 6 && reads.every((m) => m[2].includes('.eq("user_id", userId)')), reads.map((m) => m[1]));
check("an automation whose time has passed is not asked about", /\.eq\("status", "waiting_approval"\)\.gt\("approval_expires_at", now\.toISOString\(\)\)/.test(load));
check("nor one that was deleted, or a post that was approved or whose hour has gone", /return flow \? \[\{/.test(load) && /p\.at && !p\.approvedAt && Date\.parse\(p\.at\) > now\.getTime\(\)/.test(load) && /\.is\("done_at", null\)/.test(load));
check("what is shown of a post is what is copied and posted", /words: postClipboardText\(p\)/.test(load));
check("what an automation does next is what its boxes after the question do", /boxes\.slice\(from\)\.flatMap\(\(b\) => \(b\.kind === "action" \? \[b\.do as string\] : \[\]\)\)/.test(load) && /from = resumeFrom\(row\.state, row\.steps\)\?\.at/.test(load));
check("one kind that does not answer leaves the others", [...load.matchAll(/^ {4}safe\("/gm)].length === 4 && /return \[\];\s*\}\s*\};/.test(load));

console.log("\n== 4. the page and the number ==");
check("the same switch on the page, the route, the rail and Settings", /if \(!\(await isFeatureOn\("waiting-list", user\)\)\) notFound\(\);/.test(page) && /isFeatureOn\("waiting-list", user\)/.test(route) && /waiting=\{await isFeatureOn\("waiting-list", user\)\}/.test(code("src/app/dashboard/layout.tsx")) && /\(await isFeatureOn\("waiting-list", user\)\) && <WaitingNumber words \/>/.test(code("src/app/dashboard/settings/page.tsx")));
check("a number beside Settings and no row of its own; none when nothing waits", /waiting \? <WaitingNumber/.test(code("src/components/dashboard/sidebar.tsx")) && /if \(!count\) return null;/.test(number) && /href: "\/dashboard\/waiting"[^}]*hidden: true/.test(code("src/lib/sidebar-nav.ts")));
check("it is not asked on every page, and is asked after an answer", /Date\.now\(\) - asked\.current > AGAIN_MS/.test(number) && /addEventListener\(WAITING_CHANGED, ask\)/.test(number) && /dispatchEvent\(new Event\(WAITING_CHANGED\)\)/.test(list));
check("after every answer the list is read again, and one that left meanwhile is not a failure", /const again = await fetch\("\/api\/waiting"\)/.test(list) && /left \? t\("gone"\) : t\("failed"\)/.test(list));
check("an automation that stopped after the yes is not said to be done", /d\.status === "failed"\) addToast\(t\("said\.runFailed"\), "error"\)/.test(list));
check("one answer at a time", /if \(!ask \|\| busy\) return;/.test(list));
process.exit(end() > 0 ? 1 : 0);
