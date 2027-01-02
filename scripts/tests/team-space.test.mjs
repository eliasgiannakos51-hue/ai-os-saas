/*
 * A TEAM'S SPACE (docs/QUEUE.md TM46; the switch "team-space"): who may do what, what goes along with a copy, and when
 * a link still asks somebody in.
 *
 * Run: node scripts/tests/team-space.test.mjs
 *
 * Every role with every act, against a table that is written here by hand. The same roles against the built routes:
 * scripts/tests/team-space.prodtest.mjs. The tables and who reaches them: scripts/tests/team-space.dbtest.mjs.
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { runWith, smallTables } from "./lib/run-with.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const T = await loadTs("src/lib/team/space.ts"), code = (p) => stripComments(readFileSync(p, "utf8"));
const store = code("src/lib/team/space-store.ts"), space = code("src/app/api/team/space/route.ts"), join = code("src/app/api/team/join/route.ts"), copy = code("src/app/api/team/copy/route.ts"), picture = code("src/app/api/team/picture/route.ts"), remove = code("src/app/api/team/remove/route.ts"), accept = code("src/lib/team/accept-pending-invite.ts"), page = code("src/app/dashboard/team/page.tsx"), ui = code("src/components/team/team-space.tsx");

console.log("\n== 1. every role, every act ==");
const YES = {
  owner: ["see", "copy", "comment", "write", "share", "take_back_own", "take_back_any", "see_log", "invite", "remove", "set_access"],
  admin: ["see", "copy", "comment", "write", "share", "take_back_own", "take_back_any", "see_log", "invite", "remove"],
  member: ["see", "copy", "comment", "write", "share", "take_back_own", "see_log"],
  viewer: ["see"],
};
check("the acts are the ones written here, so that a new one is argued for", JSON.stringify([...T.ACTS].sort()) === JSON.stringify([...YES.owner].sort()), T.ACTS);
for (const [who, acts] of Object.entries(YES)) check(`${who}: ${acts.length} of ${T.ACTS.length}, and no other`, T.ACTS.every((act) => T.may(who, act) === acts.includes(act)), T.ACTS.filter((act) => T.may(who, act) !== acts.includes(act)));
check("nobody, a word that is no role, and an act that does not exist: no", [null, undefined, "", "superuser", "constructor", "__proto__"].every((w) => T.ACTS.every((a) => T.may(w, a) === false)) && T.may("owner", "delete_everything") === false);
const pairs = (f) => ["owner", "admin", "member", "viewer"].map((w) => T.ACCESS.filter((a) => f(w, a)).join("+")).join(" | ");
check("an admin takes off members and those who only look; another admin, the owner does", pairs(T.mayRemove) === "admin+member+viewer | member+viewer |  | ", pairs(T.mayRemove));
check("and asks nobody in above themselves", pairs(T.mayInviteAs) === "admin+member+viewer | member+viewer |  | " && T.mayInviteAs(null, "viewer") === false, pairs(T.mayInviteAs));
const el = JSON.parse(readFileSync("messages/el.json", "utf8")).teamSpace;
check("what each may do is on the screen, for the role that is chosen", /\{why\[as\]\}/.test(ui) && T.ACCESS.every((a) => el.accessWhy[a]?.length > 20));

console.log("\n== 2. a copy takes itself and nothing of the other account ==");
const doc = T.copyOf("document", { title: "Προσφορά", content: { html: '<p>Καλημέρα</p><img src="blob:x" data-file="u1/private.png" alt="α"><p>Τέλος</p><img src="https://images.example/a.png">', theme: "plain" } }, "Προσφορά");
check("a document goes without the pictures that are in its owner's own folder, and with the rest", doc.title === "Προσφορά" && doc.content.html === '<p>Καλημέρα</p><p>Τέλος</p><img src="https://images.example/a.png">' && doc.content.theme === "plain" && !("user_id" in doc), doc);
const deck = { slides: { theme: "t", slides: [{ title: "α", image: { kind: "own", path: "u1/a.png" } }, { title: "β", image: { kind: "web", url: "https://x/b.jpg" } }, { title: "γ" }] }, locale: "el" }, decked = T.copyOf("slides", deck, "Πλάνο");
check("a presentation the same, and it was paid for once", decked.slides.slides[0].image === null && decked.slides.slides[1].image.url === "https://x/b.jpg" && decked.slide_count === 3 && decked.credits_charged === 0 && decked.locale === "el" && deck.slides.slides[0].image.kind === "own", decked);
const dash = T.copyOf("dashboard", { kind: "dashboard", content: { tiles: [{ id: "t1" }], from: "finance" } }, "Έσοδα");
check("a dashboard that reads the finances of whoever opens it goes with its numbers and without that", JSON.stringify(dash) === JSON.stringify({ kind: "dashboard", title: "Έσοδα", content: { tiles: [{ id: "t1" }] } }), dash);
check("a sheet with its pages", JSON.stringify(T.copyOf("sheet", { books: [{ n: 1 }], user_id: "u1", id: "x" }, "Λίστα")) === JSON.stringify({ title: "Λίστα", books: [{ n: 1 }] }));
check("and the copy is the asker's: the account is the server's word", /insert\(\{ user_id: toUser, \.\.\.copyOf\(/.test(store) && !/user_id/.test(code("src/lib/team/space.ts")) && /copyTo\(admin, item, user\.id\)/.test(copy));

console.log("\n== 3. a link asks in one person, for seven days ==");
const now = Date.parse("2027-01-10T12:00:00Z"), link = (over = {}) => ({ expires_at: "2027-01-10T12:00:01Z", used_at: null, ...over });
check("until its last second, and once", T.linkOpen(link(), now) && !T.linkOpen(link({ expires_at: "2027-01-10T12:00:00Z" }), now) && !T.linkOpen(link({ used_at: "2027-01-05T00:00:00Z" }), now) && !T.linkOpen(link({ expires_at: "soon" }), now));
check("seven days from when it was made, and the screen says so", T.LINK_DAYS === 7 && /Date\.now\(\) \+ LINK_DAYS \* 86_400_000/.test(store) && /t\("linkWhy", \{ days: 7 \}\)/.test(ui));
check("the table keeps the hash of 32 random bytes, and the address is shown once", /randomBytes\(32\)\.toString\("base64url"\)/.test(store) && /token_hash: hash\(token\)/.test(store) && !/[{,] token[,:}]/.test(store.match(/team_invite_links"\)\.insert\(\{[^}]*\}/)?.[0] ?? " token:") && T.JOIN_TOKEN.test("a".repeat(43)) && !T.JOIN_TOKEN.test("a".repeat(42)) && !T.JOIN_TOKEN.test(`${"a".repeat(42)}/`));
check("taken in one statement, so that two people do not come in with one", /update\(\{ used_by: user\.id, used_at: new Date\(\)\.toISOString\(\) \}\)\.eq\("id", link\.id\)\.is\("used_at", null\)\.select\("id"\)[\s\S]{0,140}if \(!taken\?\.length\) return no\("gone", 404\)/.test(join));
check("whoever made it must still be somebody who asks people in", /still\?\.ownerId !== link\.owner_id \|\| !mayInviteAs\(still\.standing, link\.access\)\) return no\("gone", 404\)/.test(join));
check("the seat and the plan are asked where every invitation asks them, and for this team", /acceptPendingTeamInvite\(user\.id, email, link\.owner_id\)/.test(join) && /ownerId \? waiting\.eq\("owner_id", ownerId\) : waiting/.test(accept));
check("with no seat the link is given back, and an invitation that was waiting still waits", /if \(!waiting\) await admin\.from\("team_members"\)\.delete\(\)/.test(join) && /update\(\{ used_by: null, used_at: null \}\)/.test(join));
check("the account of the owner of Ionexa has a team as well: who it asks in, comes in", /isAdminEmail\(ownerData\?\.user\?\.email\) \? "enterprise"/.test(accept));

console.log("\n== 4. the routes ask, every time ==");
check("who the person is in the team is read from the database on every request, and only while they are in it", /\.eq\("owner_id", ownerId\)\.eq\("member_user_id", userId\)\.eq\("status", "active"\)/.test(store) && /\.eq\("member_user_id", user\.id\)\.eq\("status", "active"\)/.test(store) && !/team_owner_id/.test(store));
for (const [name, src, acts] of [["space", space, ["share", "set_access"]], ["copy", copy, ["copy"]], ["picture", picture, ["see"]]]) check(`${name}: \`may\` for ${acts.join(" and ")}`, acts.every((a) => src.includes(`may(a.team.standing, "${a}")`) || src.includes(`may(team.standing, "${a}")`)) && /await teamOf\(admin, user, hasTeamPlan\(user\)\)/.test(src));
check("taking back asks whose it is", /may\(a\.team\.standing, item\.shared_by === a\.user\.id \? "take_back_own" : "take_back_any"\)/.test(space.slice(space.indexOf("export async function DELETE"), space.indexOf("export async function PATCH"))));
check("a thing is put in by the one it belongs to, and read as theirs: never by its number alone", /\.eq\("id", id\)\.eq\("user_id", userId\)/.test(store) && /ownRow\(admin, kind, id, user\.id\)/.test(store) && /ownRow\(admin, i\.kind, i\.item_id, i\.shared_by\)/.test(store) && /user_id: i\.shared_by/.test(store));
check("and nothing of a team is read without the number of that team", /from\("team_items"\)\.select\("\*"\)\.eq\("id", id\)\.eq\("owner_id", ownerId\)/.test(store) && [...`${store}${space}`.matchAll(/from\("team_(?:items|members|log)"\)\.(?:update|delete)\([^;]*/g)].every((m) => /\.eq\("owner_id"/.test(m[0])));
check("whoever only looks is given no addresses and no list of what happened", /email: team\.standing === "viewer" \? "" : /.test(store) && /team\.standing === "viewer" \? Promise\.resolve\(\{ data: \[\], error: null \}\)/.test(store));
check("the switch is asked of the team's owner, and the plan too", /hasTeamPlan\(owner\) && \(await isFeatureOn\("team-space", owner\)\) \? team : null/.test(store));
check("the page opens something only for who may see it", /if \(asked && team && may\(team\.standing, "see"\)\)/.test(page));

console.log("\n== 5. somebody leaves ==");
const keep = remove.indexOf("keepFor(createAdminClient(), ownerId, leaving.member_user_id, keepProject)"), gone = remove.indexOf('.eq("owner_id", ownerId);');
check("what they had put in the space is kept before they are taken off", keep > 0 && gone > keep);
check("as the owner's copy, in the same place of the space; what is no longer there goes", /const copy = i\.kind === "project" \? await keepProject\(admin, i, ownerId\) : await copyTo\(admin, i, ownerId\)/.test(store) && /copy \? await admin\.from\("team_items"\)\.update\(\{ shared_by: ownerId, item_id: copy \}\)/.test(store));
check("an admin may take somebody off, and only in the team they are an admin of", /team\?\.standing !== "admin"\) return null/.test(remove) && /\.eq\("id", memberId\)\.eq\("owner_id", team\.ownerId\)/.test(remove) && /mayRemove\(team\.standing, data\.access as Access\)/.test(remove));
check("each thing that is done leaves a line", ["invited", "joined", "access", "removed", "shared", "unshared", "copied"].every((w) => new RegExp(`note\\([^;]*"${w}"`).test(`${store}${space}${join}${copy}${remove}`)));
check("before its migration there is no space, and the page is as it was", (store.match(/if \(notReady\(error\)\) return (null|0);/g) ?? []).length === 4 && /\{team && <TeamSpace \/>\}/.test(page) && /\{!team && <TeamMembersList/.test(page));

console.log("\n== 6. one business for the team ==");
const P = await loadTs("src/lib/business/profile.ts"), tables = { business_profiles: [], team_members: [] }, clean = (o) => P.cleanProfile(o);
const fresh = () => runWith("src/lib/team/business.ts", { "@/lib/business/profile": P, "@/lib/flags/flags": { isFeatureOn: async (key, user) => key === "team-space" && user?.id === "owner" && openTo }, "@/lib/supabase/admin": { createAdminClient: () => ({ ...smallTables(tables), auth: { admin: { getUserById: async (id) => ({ data: { user: { id } } }) } } }) } });
let openTo = true;
const set = (owner, members) => { tables.business_profiles.splice(0, 9, ...(owner ? [{ user_id: "owner", profile: { name: "Φούρνος", colours: ["#b5622b"] }, ...owner }] : [])); tables.team_members.splice(0, 9, ...members.map(([id, status]) => ({ owner_id: "owner", member_user_id: id, status }))); };
set({ team_shared: true }, [["maria", "active"], ["left", "removed"]]);
let B = await fresh();
check("a member has the owner's business, and somebody who left or was never in it has none", (await B.teamBusiness("maria"))?.name === "Φούρνος" && (await B.teamBusiness("left")) === null && (await B.teamBusiness("stranger")) === null);
openTo = false; B = await fresh();
check("with the switch closed nothing of it goes on", (await B.teamBusiness("maria")) === null);
openTo = true;
set({ team_shared: false }, [["maria", "active"]]); B = await fresh();
check("only when whoever has the team said so", (await B.teamBusiness("maria")) === null && (await B.shareBusiness(smallTables(tables), "owner", true)) === "Φούρνος" && tables.business_profiles[0].team_shared === true);
set(null, [["maria", "active"]]); B = await fresh();
check("nothing written is nothing to share", (await B.shareBusiness(smallTables(tables), "owner", true)) === null && (await B.teamBusiness("maria")) === null);
set({ team_shared: true, profile: {} }, [["maria", "active"]]); B = await fresh();
check("...and an empty one is no business", (await B.teamBusiness("maria")) === null && P.isBlank(clean({})));
const readers = code("src/lib/business/store.ts"), one = space.slice(space.indexOf("async function oneBusiness"));
check("what one has written is before the team's", readers.indexOf("if (!isBlank(profile)) return") > 0 && readers.indexOf("if (!isBlank(profile)) return") < readers.indexOf("teamBusiness(userId)"));
check("the owner alone says it, and it is asked of the server", /a\.team\.standing !== "owner"\) return no\("not_allowed", 403\)/.test(one) && /shareBusiness\(a\.admin, a\.team\.ownerId, on\)/.test(one));
check("no memory goes with it", !/chat_memory|memoryPrompt/.test(code("src/lib/team/business.ts")));

console.log("\n== 7. a project in common ==");
const extras = readFileSync("src/lib/projects/linkable-extras.ts", "utf8"), detailOf = stripComments(readFileSync("src/lib/projects/load-project-detail.ts", "utf8"));
check("a whiteboard and a dashboard can be put in a project, and each is known for what it is", /table: "user_canvases", headlineKey: "title"/.test(extras) && /SAYS_KIND: ReadonlySet<string> = new Set\(\["footage_projects", "user_canvases"\]\)/.test(detailOf) && /SAYS_KIND\.has\(table\) \? ", kind" : ""/.test(detailOf));
const PROJECT = "a0000000-0000-4000-8000-0000000000aa", id = (n) => `a0000000-0000-4000-8000-0000000000${n}`, member = (kind, table, n, headline) => ({ table, id: id(n), slug: "", titleKey: "x", headline, createdAt: "2027-01-01", kind });
const held = { header: { name: "Γάμος", goal: "Catering", notes: "Τηλ. μετά τις 6", status: "active" }, members: [member("document", "user_documents", 11, "Προσφορά"), member("dashboards", "user_canvases", 12, "Κόστη"), member("whiteboard", "user_canvases", 13, "Ιδέες"), member("images", "generated_images", 14, "Τούρτα")] };
const kept = { projects: [{ id: PROJECT, user_id: "maria" }], entity_links: [] }, copied = [], rows = smallTables(kept);
// «insert … select … single», which the small table does not say.
const withSingle = { from: (t) => { const q = rows.from(t); return Object.assign(q, { single: async () => { const before = kept[t].length; await q; return { data: kept[t][before] ?? null, error: null }; } }); } };
const C = await runWith("src/lib/team/project.ts", {
  "@/lib/projects/load-project-detail": { loadProjectDetail: async (_, project) => (project === PROJECT ? held : null) }, "@/lib/projects/project": { IN_PROJECT: "in_project", PROJECTS_TABLE: "projects" },
  "@/lib/team/space-store": { copyTo: async (_, i, to) => (copied.push([i.kind, i.item_id, i.shared_by, to]), i.item_id === id(12) ? null : `copy-${copied.length}`) }, "@/lib/team/space": T,
});
const common = { id: id(31), owner_id: "nikos", shared_by: "maria", kind: "project", item_id: PROJECT, title: "Γάμος", lets: "write" };
const shownProject = await C.commonProject(withSingle, common);
check("what it is for, its notes, and everything in it by name", shownProject.goal === "Catering" && shownProject.notes === "Τηλ. μετά τις 6" && shownProject.things.map((x) => x.title).join() === "Προσφορά,Κόστη,Ιδέες,Τούρτα", shownProject);
check("what can be drawn here opens, and the rest is a name", shownProject.things.map((x) => x.opens).join() === "true,true,true,false");
const inside = await C.thingIn(withSingle, common, `document:${id(11)}`);
check("one thing of it is opened as its own person's, and only to be seen", inside?.kind === "document" && inside.item_id === id(11) && inside.shared_by === "maria" && inside.lets === "see", inside);
check("what is not in it, what does not open, and a made-up key: nothing", (await Promise.all([`document:${id(99)}`, `dashboard:${id(13)}`, `slides:${id(11)}`, `images:${id(14)}`, "document", "", `document:${id(11)}'--`].map((k) => C.thingIn(withSingle, common, k)))).every((x) => x === null));
check("a project of somebody else's under its number is not read, nor anything else as if it were one", (await C.commonProject(withSingle, { ...common, shared_by: "petros" })) === null && (await C.commonProject(withSingle, { ...common, kind: "document" })) === null);
const stays = await C.keepProject(withSingle, common, "nikos");
check("somebody leaves: the project stays, with a copy of each thing that can be copied, the owner's", Boolean(stays) && kept.projects.at(-1).user_id === "nikos" && kept.projects.at(-1).name === "Γάμος" && copied.length === 3 && copied.every((c) => c[2] === "maria" && c[3] === "nikos") && kept.entity_links.length === 2 && kept.entity_links[0].target_id === stays && kept.entity_links[0].user_id === "nikos" && kept.entity_links[0].source_table === "user_documents", kept);
check("the whole of one is not «made yours», and one thing of it is asked for by its key", /thingIn\(admin, named, body\.thing\)/.test(copy) && /if \(!row \|\| i\.kind === "project"\) return null;/.test(store) && /thingIn\(admin, named, thing\)/.test(picture) && /thingIn\(admin, named, searchParams\.thing\)/.test(page) && /named\?\.kind !== "project" && may\(team\.standing, "copy"\)/.test(page));
process.exit(end() > 0 ? 1 : 0);
