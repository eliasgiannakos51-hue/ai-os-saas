/*
 * Mutation tests for team-space.test.mjs.
 *
 * Run: node scripts/tests/team-space.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const PROJECT = "src/lib/team/project.ts", DETAIL = "src/lib/projects/load-project-detail.ts";
const BUSINESS = "src/lib/team/business.ts", RULES = "src/lib/team/space.ts", STORE = "src/lib/team/space-store.ts", SPACE = "src/app/api/team/space/route.ts", JOIN = "src/app/api/team/join/route.ts", COPY = "src/app/api/team/copy/route.ts", PICTURE = "src/app/api/team/picture/route.ts", REMOVE = "src/app/api/team/remove/route.ts", ACCEPT = "src/lib/team/accept-pending-invite.ts", PAGE = "src/app/dashboard/team/page.tsx";
const MUTANTS = [
  { name: "whoever looks may copy", file: RULES, from: 'viewer: ["see"]', to: 'viewer: ["see", "copy"]', expect: "viewer: 1 of 11" },
  { name: "a member takes back what is somebody else's", file: RULES, from: 'member: ["see", "copy", "comment", "write", "share", "take_back_own",', to: 'member: ["see", "copy", "comment", "write", "share", "take_back_own", "take_back_any",', expect: "member: 7 of 11" },
  { name: "an admin makes admins", file: RULES, from: 'mayInviteAs = (who: Standing | null, as: Access): boolean => who === "owner" || (who === "admin" && as !== "admin")', to: 'mayInviteAs = (who: Standing | null, as: Access): boolean => who === "owner" || (who === "admin" && Boolean(as))', expect: "asks nobody in above themselves" },
  { name: "an admin takes off another", file: RULES, from: '(who === "admin" && whom !== "admin")', to: '(who === "admin" && Boolean(whom))', expect: "an admin takes off members" },
  { name: "a word that is no role", file: RULES, from: "Object.hasOwn(MAY, who as string) && MAY[who as Standing].includes(act)", to: "(MAY[who as Standing] ?? ACTS).includes(act)", expect: "a word that is no role" },
  { name: "the owner's own pictures go along", file: RULES, from: 's.image?.kind === "own" ? { ...s, image: null } : s', to: "s", expect: "a presentation the same" },
  { name: "a picture nobody can open", file: RULES, from: 'html.replace(/<img\\b[^>]*\\bdata-file="[^"]*"[^>]*>/gi, "")', to: "html", expect: "a document goes without the pictures" },
  { name: "a dashboard reads the finances of whoever copied it", file: RULES, from: 'return { kind: "dashboard", title, content };', to: 'return { kind: "dashboard", title, content: row.content };', expect: "a dashboard that reads the finances" },
  { name: "a link that was used asks again", file: RULES, from: "link.used_at === null && ", to: "", expect: "until its last second, and once" },
  { name: "a link that never ends", file: RULES, from: " && Date.parse(link.expires_at) > now", to: "", expect: "until its last second, and once" },
  { name: "the link itself in the table", file: STORE, from: "token_hash: hash(token)", to: "token_hash: token", expect: "the table keeps the hash" },
  { name: "two people with one link", file: JOIN, from: '.eq("id", link.id).is("used_at", null)', to: '.eq("id", link.id)', expect: "taken in one statement" },
  { name: "an admin who was taken off left a door", file: JOIN, from: "still?.ownerId !== link.owner_id || !mayInviteAs(still.standing, link.access)", to: "!still", expect: "whoever made it must still be" },
  { name: "any team that asked", file: JOIN, from: "(user.id, email, link.owner_id)", to: "(user.id, email)", expect: "the seat and the plan are asked" },
  { name: "an invitation by email is lost with the link", file: JOIN, from: "if (!waiting) await admin", to: "await admin", expect: "an invitation that was waiting still waits" },
  { name: "the admin's own people never come in", file: ACCEPT, from: 'isAdminEmail(ownerData?.user?.email) ? "enterprise" : ', to: "", expect: "the account of the owner of Ionexa" },
  { name: "somebody who was taken off is still in", file: STORE, from: '.eq("member_user_id", user.id).eq("status", "active")', to: '.eq("member_user_id", user.id)', expect: "on every request, and only while they are in it" },
  { name: "anybody changes what somebody may do", file: SPACE, from: 'if (!may(a.team.standing, "set_access")) return no("not_allowed", 403);\n', to: "", expect: "space: `may`" },
  { name: "anybody copies", file: COPY, from: 'if (!may(team.standing, "copy")) return no("not_allowed", 403);\n', to: "", expect: "copy: `may`" },
  { name: "a picture for anybody", file: PICTURE, from: 'team && may(team.standing, "see") ? await itemIn', to: "team ? await itemIn", expect: "picture: `may`" },
  { name: "anybody takes back anything", file: SPACE, from: 'item.shared_by === a.user.id ? "take_back_own" : "take_back_any")) return no("not_allowed", 403);\n    const { error }', to: '"take_back_own")) return no("not_allowed", 403);\n    const { error }', expect: "taking back asks whose it is" },
  { name: "somebody puts in what is not theirs", file: STORE, from: "await ownRow(admin, kind, id, user.id)", to: "await ownRow(admin, kind, id, team.ownerId)", expect: "a thing is put in by the one it belongs to" },
  { name: "another team's thing", file: STORE, from: '.select("*").eq("id", id).eq("owner_id", ownerId).maybeSingle();', to: '.select("*").eq("id", id).maybeSingle();', expect: "nothing of a team is read without the number of that team" },
  { name: "everybody's addresses", file: STORE, from: 'email: team.standing === "viewer" ? "" : String(p.member_email)', to: "email: String(p.member_email)", expect: "whoever only looks is given no addresses" },
  { name: "for every team", file: STORE, from: 'hasTeamPlan(owner) && (await isFeatureOn("team-space", owner))', to: "hasTeamPlan(owner)", expect: "the switch is asked of the team's owner" },
  { name: "the page opens it for anybody", file: PAGE, from: 'if (asked && team && may(team.standing, "see"))', to: "if (asked && team)", expect: "the page opens something only" },
  { name: "what they had put in is lost", file: REMOVE, from: "if (leaving.member_user_id) await keepFor(createAdminClient(), ownerId, leaving.member_user_id, keepProject);", to: "", expect: "is kept before they are taken off" },
  { name: "an admin of another team", file: REMOVE, from: '.eq("id", memberId).eq("owner_id", team.ownerId)', to: '.eq("id", memberId)', expect: "only in the team they are an admin of" },
  { name: "done and not written down", file: COPY, from: '    await note(admin, team.ownerId, user, "copied", item.title);\n', to: "", expect: "each thing that is done leaves a line" },
  { name: "somebody who left still has the team's business", file: BUSINESS, from: '.eq("member_user_id", userId).eq("status", "active")', to: '.eq("member_user_id", userId)', expect: "a member has the owner's business" },
  { name: "a business that nobody shared", file: BUSINESS, from: "theirs?.shared && !isBlank(theirs.profile)", to: "theirs && !isBlank(theirs.profile)", expect: "only when whoever has the team said so" },
  { name: "it goes on with the switch closed", file: BUSINESS, from: ' && (await isFeatureOn("team-space", (await admin.auth.admin.getUserById(String(ownerId))).data.user))', to: "", expect: "with the switch closed nothing of it goes on" },
  { name: "an empty business is shared", file: BUSINESS, from: "theirs?.shared && !isBlank(theirs.profile)", to: "theirs?.shared", expect: "...and an empty one is no business" },
  { name: "any member says it for all", file: SPACE, from: '    if (a.team.standing !== "owner") return no("not_allowed", 403);\n', to: "", expect: "the owner alone says it" },
  { name: "anything opens by its number", file: PROJECT, from: "m = detail?.members.find((x) => x.id === asked![2] && kindOf(x) === asked![1]);", to: "m = detail?.members[0];", expect: "what is not in it" },
  { name: "somebody else's project", file: PROJECT, from: '.eq("id", item.item_id).eq("user_id", item.shared_by).maybeSingle();', to: '.eq("id", item.item_id).maybeSingle();', expect: "a project of somebody else's" },
  { name: "written in from inside a project", file: PROJECT, from: 'title: m.headline, lets: "see" }', to: "title: m.headline }", expect: "only to be seen" },
  { name: "a project stays, and empty", file: PROJECT, from: "    if (!copy) continue;", to: "    continue;", expect: "the project stays, with a copy" },
  { name: "a board of a project is a name without a kind", file: DETAIL, from: 'new Set(["footage_projects", "user_canvases"])', to: 'new Set(["footage_projects"])', expect: "a whiteboard and a dashboard can be put in a project" },
];
runMutations({ name: "team-space", gate: "scripts/tests/team-space.test.mjs", targets: [BUSINESS, RULES, STORE, SPACE, JOIN, COPY, PICTURE, REMOVE, ACCEPT, PAGE, PROJECT, DETAIL], mutants: MUTANTS });
