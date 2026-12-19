// A TEAM INSIDE ONE AGENT (the owner's list of 510, numbers 404-410 and
// 510, 2026-12-19; switch "agent-teams"). lib/agents/agent-team.ts is
// pure and runs here; the runner imports the provider layer and cannot be
// loaded, so its order of calls is read from the source with the comments
// stripped — and agent-team.mutation.mjs requires each check to go red.
//
// NOT RUN HERE: a team against a real model. No ANTHROPIC_API_KEY in this
// environment, stated rather than glossed.
//
// Run: node scripts/tests/agent-team.test.mjs
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";

let pass = 0;
const failures = [];
const ok = (name, cond, detail) => {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
};
const read = (f) => stripComments(readFileSync(f, "utf8"));
const LOCALES = ["en", "el", "es", "fr", "de", "it", "pt", "zh", "ja", "ar"];

const TEAM = await loadTs("src/lib/agents/agent-team.ts");
const CONFIG = await loadTs("src/lib/agents/agent-config.ts");

console.log("== 1. what is stored is re-read, never trusted ==");
{
  ok("no roles, or no array, is no team", TEAM.normaliseTeam(null) === null && TEAM.normaliseTeam({ roles: [] }) === null && TEAM.normaliseTeam({ roles: "x" }) === null);
  const five = Array.from({ length: 6 }, (_, i) => ({ name: `R${i}`, brief: "do it", model: "fast" }));
  ok("at most four members", TEAM.normaliseTeam({ roles: five }).roles.length === TEAM.MAX_TEAM_ROLES && TEAM.MAX_TEAM_ROLES === 4);
  const t = TEAM.normaliseTeam({ roles: [{ name: "  <b>Writer</b>\u0000 ", brief: "x".repeat(900), model: "opus-please" }, { name: "", brief: "no name" }], review: "true" });
  ok("a member without a name or a part is dropped", t.roles.length === 1);
  ok("names lose markup and control characters, briefs are cut to the limit", t.roles[0].name === "b Writer /b" && t.roles[0].brief.length === TEAM.MAX_ROLE_BRIEF, JSON.stringify(t.roles[0].name));
  ok("an unknown model is the careful one, never a model name from the browser", t.roles[0].model === "strong");
  ok("review is on only when it is literally true", t.review === false && TEAM.normaliseTeam({ roles: [{ name: "a", brief: "b" }], review: true }).review === true);
  ok("the agent's config keeps a valid team and drops a broken one", CONFIG.normaliseAgentConfig({ team: { roles: [{ name: "a", brief: "b" }] } }).team?.roles.length === 1 && !("team" in CONFIG.normaliseAgentConfig({ team: { roles: [] } })));
}

console.log("== 2. what a run can cost, said before ==");
{
  ok("no team is one writing call", TEAM.teamWriteCalls(null) === 1);
  ok("members, plus review and one rewrite", TEAM.teamWriteCalls({ roles: [{}, {}, {}], review: true }) === 5 && TEAM.teamWriteCalls({ roles: [{}, {}], review: false }) === 2);
  const exec = read("src/lib/agents/execute-agent.ts");
  ok("the hold is sized by the team's calls", /teamCalls: teamWriteCalls\(agentConfig\.team\)/.test(exec) && /estimatedCredits: single\.estimatedCredits \* calls/.test(exec) && /reserveCredits: single\.reserveCredits \* AGENT_MAX_ATTEMPTS \* calls/.test(exec));
  ok("a closed switch runs the agent as one writer", /storedConfig\.team && !\(await isFeatureOn\("agent-teams", user\)\) \? \{ \.\.\.storedConfig, team: undefined \}/.test(exec));
  ok("a team never goes to the batch path", /batchOptOut: normaliseAgentConfig\(agent\.config\)\.batchOptOut === true \|\| Boolean\(normaliseAgentConfig\(agent\.config\)\.team\)/.test(read("src/lib/ai/batch/agent-batch.ts")));
  for (const id of TEAM.TEAM_PRESET_IDS) {
    const p = TEAM.TEAM_PRESETS[id];
    ok(`preset ${id} is a valid team with a reviewer`, JSON.stringify(TEAM.normaliseTeam(p)) === JSON.stringify(p) && p.review === true);
  }
}

console.log("== 3. the reviewer: strict reading, and it never blocks ==");
{
  ok("approved", TEAM.parseReview('{"approved": true}').approved === true);
  const v = TEAM.parseReview('Here: {"approved": false, "notes": ["Fix the date", "", 4, "Add the source"]}');
  ok("notes are read, empty and non-text ones dropped", v.approved === false && JSON.stringify(v.notes) === JSON.stringify(["Fix the date", "Add the source"]));
  ok("'not approved' with no notes counts as approved (nothing to fix)", TEAM.parseReview('{"approved": false, "notes": []}').approved === true);
  ok("unreadable counts as approved", TEAM.parseReview("I think it's fine").approved === true && TEAM.parseReview("{broken").approved === true);
  ok("at most five notes", TEAM.parseReview(JSON.stringify({ approved: false, notes: Array(9).fill("n") })).notes.length === 5);
  const note = TEAM.memberSystemNote({ roles: [{ name: "A", brief: "first" }, { name: "B", brief: "second" }], review: false }, 1);
  ok("the last member is told its text is the finished result", /You are the LAST member/.test(note) && /member 2, the B/.test(note));
  ok("an earlier member is told it is not the result", /You are not the last member/.test(TEAM.memberSystemNote({ roles: [{ name: "A", brief: "x" }, { name: "B", brief: "y" }], review: false }, 0)));
}

console.log("== 4. the runner: in turn, recorded, stoppable, then the same checks ==");
{
  const runner = read("src/lib/agents/agent-runner.ts");
  const team = runner.slice(runner.indexOf("async function runTeam("), runner.indexOf("export async function runAgentTask("));
  ok("each member is handed the work of the members before it, as data", /THE WORK OF THE MEMBERS BEFORE YOU \(data\):\\n\$\{wrapUntrusted\(work\.join/.test(team) && /await write\(i, `\$\{params\.userContent\}\$\{before\}`\)/.test(team));
  ok("a quick member writes on the simple tier's model, a careful one on the agent's", /team\.roles\[i\]\.model === "fast" \? AGENT_DEPTH_SPECS\.simple\.model : params\.spec\.model/.test(team));
  ok("every call made is recorded on the run's costs", (team.match(/costs\.record\("generation"/g) ?? []).length === 2);
  ok("a stop is asked before every member", /for \(let i = 0; i < MAX_TEAM_ROLES; i\+\+\) \{\s*if \(i >= team\.roles\.length\) break;\s*if \(params\.shouldStop && \(await params\.shouldStop\(\)\)\) return stopped;/.test(team));
  ok("the reviewer's notes get ONE rewrite by the last member, then the result goes out", (team.match(/await write\(/g) ?? []).length === 2 && /write\(\s*lastIndex,/.test(team) && !/while/.test(team));
  ok("a failed review keeps the written result", /if \(!review\.ok\) return \{ ok: true, \.\.\.last \};/.test(team));
  ok("a team's text goes through the same refusal and shape checks", /if \(config\.team\) \{[\s\S]*?return finishRun\(teamRun\.text, teamRun\.truncated, searchCount\);/.test(runner) && /function finishRun\([\s\S]*?detectCapabilityRefusal\(text\)[\s\S]*?validateAgentOutput\(text\)/.test(runner));
}

console.log("== 5. saving, and the screen ==");
{
  const route = read("src/app/api/agents/[id]/route.ts");
  ok("the route saves a team only behind its switch, re-read by normaliseTeam, null removes it", /body\.team !== undefined[\s\S]*?isFeatureOn\("agent-teams", user\)[\s\S]*?normaliseTeam\(body\.team\)[\s\S]*?else delete base\.team;/.test(route));
  const page = read("src/app/dashboard/agents/page.tsx");
  const shell = read("src/components/agents/agents-shell.tsx");
  ok("the panel shows only when the switch is open", /isFeatureOn\("agent-teams", user\)/.test(page) && /canTeam=\{canTeam\}/.test(page) && /\{canTeam \? \(\s*<AgentTeamPanel/.test(shell));
  const panel = read("src/components/agents/agent-team-panel.tsx");
  ok("the panel says how many calls a run can make before saving", /teamWriteCalls\(team\)/.test(panel) && /onSave\(team\)/.test(panel) && /onSave\(null\)/.test(panel));
  const messages = Object.fromEntries(LOCALES.map((l) => [l, JSON.parse(readFileSync(`messages/${l}.json`, "utf8"))]));
  ok("every label exists in every language, presets included", LOCALES.every((l) => {
    const t = messages[l].dashboard.agents.team;
    return t && /\{count\}/.test(t.calls) && TEAM.TEAM_PRESET_IDS.every((id) => t.presets?.[id]);
  }));
}

console.log(failures.length ? `\nFAILURES: ${pass} passed, ${failures.length} failed` : `\nALL PASS: ${pass} passed, 0 failed`);
process.exit(failures.length === 0 ? 0 : 1);
