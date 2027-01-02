/*
 * SIGNED OUT, AND BACK TO THE SAME ADDRESS (src/lib/nav/after-sign-in.ts): IOWork's connect link and a team's
 * invitation, and no other address whatever it looks like.
 *
 * Run: node scripts/tests/after-sign-in.test.mjs
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const { backTo, signInSearch } = await loadTs("src/lib/nav/after-sign-in.ts"), code = (p) => stripComments(readFileSync(p, "utf8"));
const token = "Ab_-".repeat(10) + "xyz", team = `/dashboard/team?join=${token}`, pair = "/dashboard/iowork?pair=AB12-CD34", search = (path) => signInSearch(new URL(path, "https://ionexa.test"));

check("the two addresses come back whole", backTo(team) === team && backTo(pair) === pair && decodeURIComponent(search(team).slice(6)) === team && decodeURIComponent(search(pair).slice(6)) === pair, [search(team), search(pair)]);
const wrong = ["https://evil.example/dashboard/team?join=" + token, "//evil.example", `/dashboard/team?join=${token}&x=1`, `/dashboard/team?join=${token.slice(1)}`, `/dashboard/team?pair=AB12-CD34`, `/dashboard/iowork?join=${token}`, "/dashboard/settings", `/dashboard/team?join=${token}\n`, "/dashboard/iowork?pair=<script>", "", null, undefined];
check("and nothing else does", wrong.every((w) => backTo(w) === undefined), wrong.filter((w) => backTo(w) !== undefined));
check("an address with nothing to come back to has no next, and what else it carried is not carried", search("/dashboard/team") === "" && search(`/dashboard/team?join=short`) === "" && search(`/dashboard/chat?join=${token}`) === "" && !search(`${team}&setup=success`).includes("setup"));
const proxy = code("src/proxy.ts"), login = code("src/app/login/login-form.tsx"), signup = code("src/app/signup/signup-flow.tsx");
check("the sign-in is sent there by proxy.ts, and follows only these", /if \(!user && isDashboardRoute\) \{\s*const url = request\.nextUrl\.clone\(\);\s*url\.search = signInSearch\(request\.nextUrl\);/.test(proxy) && /setNextPath\(backTo\(params\.get\("next"\)\)\)/.test(login) && /router\.push\(nextPath \?\? "\/dashboard\/overview"\)/.test(login));
check("somebody with no account keeps it through the sign-up: the way there, the confirmation email, Google, and the way back", /href=\{nextPath \? `\/signup\?next=/.test(login) && /setNextPath\(backTo\(params\.get\("next"\)\)\)/.test(signup) && /"\/pricing" : \(nextPath \?\? "\/dashboard\/overview"\)/.test(signup) && /<SocialAuthButtons next=\{nextPath\} \/>/.test(signup) && /href=\{nextPath \? `\/login\?next=/.test(signup));

process.exit(end() > 0 ? 1 : 0);
