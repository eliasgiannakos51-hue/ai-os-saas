// THE OWNER'S CUSTOMER LIST, ON THE PAGE (/dashboard/admin, «Χρήστες»).
//
// 2026-12-29, the owner: the customers query, inside IONEXA. The Users tab
// already showed email, plan and credits; src/app/api/admin/users/route.ts
// now also answers what scripts/db/customers.mjs answers, and its search
// looks at every account rather than the 25 on the page it was asked for.
//
// Read with comments stripped, so a sentence cannot pass for the code.
//
// Run: node scripts/tests/admin-users.test.mjs
import { readFileSync } from "node:fs";

const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
const route = strip(readFileSync("src/app/api/admin/users/route.ts", "utf8"));
const tab = strip(readFileSync("src/components/admin/users-tab.tsx", "utf8"));
const el = JSON.parse(readFileSync("messages/el.json", "utf8")).adminDashboard.users;

let pass = 0;
const failures = [];
function check(name, cond) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}`); }
}

check("a search reads page after page of accounts until a short page",
  /for \(let p = 1; p <= SEARCH_MAX_PAGES; p\+\+\)[\s\S]{0,300}listUsers\(\{ page: p, perPage: SEARCH_PAGE_SIZE \}\)[\s\S]{0,200}< SEARCH_PAGE_SIZE\) break;/.test(route));
check("...then pages the matches, and counts the matches as the total",
  /total = matched\.length;\s*filtered = matched\.slice\(\(page - 1\) \* perPage, page \* perPage\);/.test(route));
check("pages opened and the last one, from nav_events", /from\("nav_events"\)[\s\S]{0,120}count: "exact"[\s\S]{0,200}ascending: false/.test(route) && /pages: visits\.get\(u\.id\)\?\.pages \?\? null/.test(route));
check("credits spent (negative rows) and bought (purchases)", /if \(amount < 0\) entry\.spent -= amount;\s*else if \(row\.action_type === "purchase"\) entry\.bought \+= amount;/.test(route));
check("months and euros billed, only months with mrr > 0", /from\("subscriber_months"\)/.test(route) && /if \(entry && eur > 0\) \{\s*entry\.months \+= 1;\s*entry\.eur \+= eur;/.test(route));
check("a failed read stays null, not zero", /if \(!txError\)/.test(route) && /if \(!monthError\)/.test(route) && /if \(!error\) visits\.set/.test(route));
check("the table draws the five columns", ["signedUp", "lastPage", "pages", "spentBought", "billed"].every((k) => tab.includes(`t("${k}")`)));
check("...and «—» for a read that failed", /u\.pages \?\? "—"/.test(tab) && /u\.creditsSpent === null \? "—"/.test(tab));
check("in Greek", el.signedUp === "Εγγραφή" && el.lastPage === "Τελευταία σελίδα" && el.billed === "Πληρωμές");

console.log(failures.length ? `\nFAILURES: ${failures.length}\n${failures.join("\n")}` : `\nALL PASS: ${pass} passed, 0 failed`);
process.exit(failures.length ? 1 : 0);
