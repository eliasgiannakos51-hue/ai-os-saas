/*
 * WHAT A TEAM WRITES BESIDE WHAT IT HAS IN COMMON (docs/QUEUE.md CO51.2; the switch "team-space").
 *
 * Run: node scripts/tests/team-comments.test.mjs
 *
 * Where a comment stands, whom it names, who hears of it, and who may write, settle and take back. Against the built routes and on
 * the screen: scripts/tests/team-comments.prodtest.mjs. The table: scripts/tests/team-space.dbtest.mjs.
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const C = await loadTs("src/lib/team/comments.ts"), S = await loadTs("src/lib/team/space.ts"), code = (p) => stripComments(readFileSync(p, "utf8"));
const store = code("src/lib/team/comments-store.ts"), route = code("src/app/api/team/comments/route.ts"), ui = code("src/components/team/team-comments.tsx"), page = code("src/app/dashboard/team/page.tsx"), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const c = (id, over = {}) => ({ id, part: "0", partName: "Τιμή", replyTo: null, author: "Μαρία", mine: false, body: "α", at: "2027-01-01T10:00:00Z", doneBy: null, doneAt: null, ...over }), parts = [{ key: "0", name: "Τιμή" }, { key: "3", name: "Όροι" }];

console.log("\n== 1. where it stands ==");
check("on a part that is there, or on the whole", same(C.readComment({ part: "3", body: " Καλό " }, parts, []), { part: "3", partName: "Όροι", replyTo: null, body: "Καλό" }) && C.readComment({ part: "", body: "α" }, parts, []).part === "" && C.readComment({ part: "9", body: "α" }, parts, []) === null);
check("an answer stands where the first word stands, and an answer to an answer too", same(C.readComment({ part: "3", body: "ναι", replyTo: "a" }, parts, [c("a")]), { part: "0", partName: "Τιμή", replyTo: "a", body: "ναι" }) && C.readComment({ body: "ναι", replyTo: "b" }, parts, [c("a"), c("b", { replyTo: "a" })]).replyTo === "a" && C.readComment({ body: "ναι", replyTo: "zz" }, parts, [c("a")]) === null);
check("no empty words, and never more than fifteen hundred letters", C.readComment({ part: "", body: " \n " }, parts, []) === null && C.readComment({ part: "", body: 7 }, parts, []) === null && C.readComment({ part: "", body: "α".repeat(3_000) }, parts, []).body.length === 1_500);
const all = [c("1", { at: "2027-01-02T00:00:00Z" }), c("2", { doneAt: "2027-01-03T00:00:00Z" }), c("3", { replyTo: "1", at: "2027-01-05T00:00:00Z" }), c("4", { replyTo: "1", at: "2027-01-04T00:00:00Z" }), c("5", { part: "7", partName: "Παλιό" })];
check("oldest first, what is settled last, and the answers in the order they came", same(C.threadsOf(all, "0", parts).map((t) => [t.first.id, t.answers.map((a) => a.id)]), [["1", ["4", "3"]], ["2", []]]));
check("what was said of a part that is gone is with the whole, and says what it was about", same(C.threadsOf(all, "", parts).map((t) => t.first.id), ["5"]) && C.threadsOf(all, "3", parts).length === 0 && /t\("wasOn", \{ part: c\.partName \}\)/.test(ui));

const on = { part: "0", partName: "Τιμή" };
check("a section that moved takes its comments along, and the one that took its place gets none of them", C.placeOf(on, [{ key: "0", name: "Νέο" }, { key: "4", name: "Τιμή" }]) === "4" && C.placeOf(on, [{ key: "0", name: "Όροι" }]) === "" && C.placeOf(on, [{ key: "2", name: "Τιμή" }, { key: "6", name: "Τιμή" }]) === "" && C.placeOf(on, [{ key: "0", name: "Τιμή" }, { key: "6", name: "Τιμή" }]) === "0" && C.placeOf({ part: "1", partName: "" }, [{ key: "1", name: "" }]) === "1" && C.placeOf({ part: "1", partName: "" }, [{ key: "2", name: "" }]) === "");

console.log("\n== 2. whom it names, and who hears ==");
const people = [{ id: "anna", name: "Άννα" }, { id: "am", name: "Άννα Μαρία" }, { id: "nikos", name: "Νίκος" }, { id: "none", name: " " }];
check("a name with or without its accents, in any case", same(C.namedIn("@αννα δες το, και @ΝΙΚΟΣ", people).sort(), ["anna", "nikos"]));
check("the longest name that fits, and a name that only begins the same is somebody else's", same(C.namedIn("@Άννα Μαρία, τι λες;", people), ["am"]) && C.namedIn("@Ανναμπέλα", people).length === 0 && C.namedIn("Άννα χωρίς σημάδι", people).length === 0 && C.namedIn("γράψε στο info@nikos.gr", [{ id: "x", name: "Nikos" }]).length === 0);
const hears = (o) => C.whoHears({ author: "me", sharedBy: "owner", inThread: [], named: [], people: ["me", "owner", "anna", "nikos"], ...o });
check("whoever put it there, whoever is in the thread and whoever is named; once each, and never oneself", same(hears({ inThread: ["anna", "me", "owner"], named: ["nikos", "owner"] }), [{ id: "nikos", named: true }, { id: "owner", named: true }, { id: "anna", named: false }]) && hears({ sharedBy: "me" }).length === 0);
check("somebody who has left the team hears of nothing", hears({ sharedBy: "gone", inThread: ["gone"] }).length === 0);
check("ten comments in a row ring once, and being named always rings", /if \(!to\.named && !\(await checkRateLimit\(\{ scope: "team_comment_bell"/.test(store));

console.log("\n== 3. who may ==");
check("everybody but the one who only looks", S.may("owner", "comment") && S.may("admin", "comment") && S.may("member", "comment") && !S.may("viewer", "comment") && /if \(!may\(team\.standing, "comment"\)\) return no\("not_allowed", 403\)/.test(route) && /mayWrite: named \? mayWith\(team\.standing, "comment", named\) : false/.test(page) && /if \(!mayWith\(team\.standing, "comment", item\)\) return no\("not_allowed", 403\)/.test(route));
check("one's own words are taken back by oneself, anybody's by whoever may take anything out", /takeBack\(a\.admin, a\.team\.ownerId, a\.user\.id, a\.body\.id, may\(a\.team\.standing, "take_back_any"\)\)/.test(route) && /any \? looked : looked\.eq\("user_id", userId\)/.test(store));
check("nothing is read or written without the number of the team", [...store.matchAll(/from\("team_comments"\)\.(?:select|update|delete)\([^;]*/g)].every((m) => /owner_id/.test(m[0])) && (store.match(/from\("team_comments"\)/g) ?? []).length >= 6);
check("the thing is looked up in this team, and a part is one that it has now", /itemIn\(admin, team\.ownerId, body\.item\)/.test(route) && /now\.parts\.map\(\(p\) => \(\{ key: p\.key, name: p\.name \}\)\)/.test(route));
check("who wrote it is the server's word, and not the browser's", /user_id: user\.id, author, body: said\.body/.test(store) && /const author = await nameFor\(admin, user\.id\)/.test(store));
check("an answer opens again what had been settled", /if \(said\.replyTo\) await admin\.from\("team_comments"\)\.update\(\{ done_at: null, done_by: null \}\)\.eq\("id", said\.replyTo\)/.test(store));
check("the words are drawn as words", !/dangerouslySetInnerHTML/.test(ui) && /\{c\.body\}/.test(ui));

process.exit(end() > 0 ? 1 : 0);
