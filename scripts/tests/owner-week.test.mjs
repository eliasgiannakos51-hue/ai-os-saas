#!/usr/bin/env node
/*
 * THE OWNER'S WEEK SAYS WHAT HAPPENED, AND NO PERSON'S WORDS (lib/admin/week.ts, docs/QUEUE.md 13.ΣΤ, 2027-01-02).
 *
 * Run: node scripts/tests/owner-week.test.mjs
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";
import { stripComments } from "../check-mutation-markers.mjs";

const { ok, end } = tally();
const W = await loadTs("src/lib/admin/week.ts"), code = (p) => stripComments(readFileSync(p, "utf8"));
const week = { cost: 12.4, before: 10, actions: 42, active: 7, joined: 3, accounts: 90, month: 120, paying: 6, open: 2, second: { of: 8, back: 3 }, fourth: { of: 0, back: 0 } };
const said = [
  { kind: "problem", reason: "", page: "/dashboard/images?record=1b2c3d4e-0000-4000-8000-000000000001" }, { kind: "problem", reason: "", page: "/dashboard/images" }, { kind: "problem", reason: "", page: "/dashboard/images/" },
  { kind: "answer", reason: "", page: "/dashboard/chat?c=1" }, { kind: "content", reason: "copied", page: "https://x.example/s/a" }, { kind: "content", reason: "child", page: "https://x.example/s/b" },
];
const worst = W.fiveWorst(said, 4, [{ route: "/api/research/[id]", times: 9, old: true }, { route: "/api/x", times: 0 }, { route: "/api/y", times: 2 }]);

console.log("\nthe five that went wrong most");
ok("five at most, and a child in danger is read first whatever its count", worst.length === 5 && worst[0].what.includes("παιδί σε κίνδυνο") && worst[0].times === 1, JSON.stringify(worst));
ok("then by how many", worst.slice(1).every((t, i, all) => i === 0 || all[i - 1].times >= t.times) && worst[1].times === 9);
ok("the same page is one line, whoever wrote it and whatever they had open", worst.find((t) => t.where === "/dashboard/images")?.times === 3, JSON.stringify(worst));
ok("an error that is older than the week says that its count is too", worst[1].old === true && /9<\/strong> από την πρώτη φορά/.test(W.ownerWeekEmail(week, worst, "https://a").html));
ok("an id never leaves with the page", W.pageName("/dashboard/projects/1b2c3d4e-0000-4000-8000-000000000001/x?token=abc#y") === "/dashboard/projects/…/x" && W.pageName("") === "/");

console.log("\nthe email");
const mail = W.ownerWeekEmail(week, worst, "https://a");
ok("what it cost, against the week before", mail.html.includes("12,40 €") && mail.html.includes("+24% από την προηγούμενη"));
ok("nothing is compared with a week of nothing", W.against(5, 0) === "" && W.against(5, 0.4) === "" && W.against(8, 10).startsWith("−20%") && W.against(10, 10).startsWith("όσο"));
ok("a sum that would be wrong is not written", W.ownerWeekEmail({ ...week, month: null }, [], "https://a").html.includes("δεν βγαίνει"));
ok("who waits is in the subject", mail.subject.includes("2 περιμένουν εσένα") && !W.ownerWeekEmail({ ...week, open: 0 }, [], "https://a").subject.includes("περιμέν"));
ok("what came from outside is written as text", W.ownerWeekEmail(week, [{ what: "<img src=x>", where: "\"><b>", times: 1 }], "https://a").html.includes("&lt;img src=x&gt;") && !/<img|"><b>/.test(W.ownerWeekEmail(week, [{ what: "<img src=x>", where: "\"><b>", times: 1 }], "https://a").html));
ok("a week where nothing happened sends nothing", !W.worthSaying({ ...week, actions: 0, joined: 0, open: 0 }, []) && W.worthSaying({ ...week, actions: 0, joined: 0, open: 1 }, []));

console.log("\nwho came back");
{
  const now = new Date("2027-01-04T08:00:00Z"), ago = (days) => new Date(now.getTime() - days * 86_400_000).toISOString(), person = (id, days) => ({ id, created_at: ago(days) }), did = (id, days) => ({ user_id: id, created_at: ago(days) });
  const people = [person("a", 15), person("b", 20), person("c", 14), person("young", 13), person("old", 22), person("d", 29)];
  // a: in the first week and in the second; b: the first alone; c: on the last day of the second; d is in their fourth.
  const uses = [did("a", 14.5), did("a", 7.5), did("a", 7.4), did("b", 14), did("c", 1), did("young", 3), did("old", 9), did("d", 4), { user_id: null, created_at: ago(3) }];
  ok("of those whose second week is over, how many used it in it: once each, and not in their first", JSON.stringify(W.cameBack(people, uses, now, 2)) === JSON.stringify({ of: 3, back: 2 }), JSON.stringify(W.cameBack(people, uses, now, 2)));
  ok("nobody whose second week is still going, or was over before these seven days", W.cameBack([person("young", 13), person("old", 22)], uses, now, 2).of === 0);
  ok("the fourth week of whoever joined then", JSON.stringify(W.cameBack(people, uses, now, 4)) === JSON.stringify({ of: 1, back: 1 }));
  ok("said as how many of how many, a percent only for twenty or more, and nothing for nobody", mail.html.includes("3 από 8") && !/38%/.test(mail.html) && W.ownerWeekEmail({ ...week, second: { of: 40, back: 10 } }, [], "https://a").html.includes("25%") && !mail.html.includes("4η εβδομάδα"));
}

console.log("\nwhere it is read and sent");
const store = code("src/lib/admin/week-store.ts"), route = code("src/app/api/weekly-digest/route.ts");
ok("no words of a person are read for it", /from\("reports"\)\.select\("kind, reason, page"\)/.test(store) && !/select\("[^"]*\b(body|quoted|email|error_message|content)\b/.test(store));
ok("what they did is read as far back as those weeks go", /gte\("created_at", earlier\)/.test(store) && /second: cameBack\(users, spent\.data \?\? \[\], now, 2\), fourth: cameBack\(users, spent\.data \?\? \[\], now, 4\)/.test(store));
ok("to the owner's address alone, by the road the other alerts take", /sendOwnerAlert\("owner-week", ownerWeekEmail\(/.test(store) && !/emails\.send/.test(store));
ok("if it fails, everybody else's has gone already", route.indexOf("await sendOwnerWeek(users, now).catch(") > route.indexOf("await sendWeeklyDigestEmail(") && /skippedNoActivity: skipped, failed, ownerWeek/.test(route));
ok("every account is asked, not the first fifty", /listUsers\(\{ page, perPage: PER_PAGE \}\)/.test(route) && /if \(data\.users\.length < PER_PAGE\) break;/.test(route) && /users\.push\(\.\.\.data\.users\);/.test(route));

process.exit(end() > 0 ? 1 : 0);
