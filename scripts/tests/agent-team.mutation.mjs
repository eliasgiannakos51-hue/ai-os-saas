#!/usr/bin/env node
/*
 * CAN agent-team.test.mjs SEE A TEAM THAT TRUSTS THE BROWSER, LOOPS ON
 * ITS REVIEWER, FORGETS A COST, OR RUNS WITH ITS SWITCH CLOSED?
 *
 * Run: node scripts/tests/agent-team.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const GATE = "scripts/tests/agent-team.test.mjs";
const TEAM = "src/lib/agents/agent-team.ts";
const RUNNER = "src/lib/agents/agent-runner.ts";
const EXEC = "src/lib/agents/execute-agent.ts";
const ROUTE = "src/app/api/agents/[id]/route.ts";
const BATCH = "src/lib/ai/batch/agent-batch.ts";

const MUTANTS = [
  {
    name: "more than four members are kept",
    file: TEAM,
    from: "    if (roles.length === MAX_TEAM_ROLES) break;\n",
    to: "",
    expect: "at most four members",
  },
  {
    name: "a model name from the browser is kept",
    file: TEAM,
    from: 'model: role.model === "fast" ? "fast" : "strong"',
    to: 'model: (role.model as RoleModel) ?? "strong"',
    expect: "an unknown model is the careful one",
  },
  {
    name: "an unreadable review blocks the result",
    file: TEAM,
    from: "  if (!match) return { approved: true, notes: [] };",
    to: "  if (!match) return { approved: false, notes: [\"unreadable\"] };",
    expect: "unreadable counts as approved",
  },
  {
    name: "the review and rewrite are not counted in the price",
    file: TEAM,
    from: "  return team.roles.length + (team.review ? 2 : 0);",
    to: "  return team.roles.length;",
    expect: "members, plus review and one rewrite",
  },
  {
    name: "a member does not see the work before it",
    file: RUNNER,
    from: '    const written = await write(i, `${params.userContent}${before}`);',
    to: "    const written = await write(i, params.userContent);",
    expect: "each member is handed the work of the members before it",
  },
  {
    name: "a member's call is not charged",
    file: RUNNER,
    from: '      logApiError("agents:team", new Error(outcome.detail), { member: i, kind: outcome.kind });\n      return null;\n    }\n    costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);',
    to: '      logApiError("agents:team", new Error(outcome.detail), { member: i, kind: outcome.kind });\n      return null;\n    }',
    expect: "every call made is recorded",
  },
  {
    name: "a failed review throws the result away",
    file: RUNNER,
    from: "  if (!review.ok) return { ok: true, ...last };",
    to: "  if (!review.ok) return unreachable;",
    expect: "a failed review keeps the written result",
  },
  {
    name: "a team skips the refusal check",
    file: RUNNER,
    from: "    return finishRun(teamRun.text, teamRun.truncated, searchCount);",
    to: "    return { ok: true, output: teamRun.text, searchCount, truncated: teamRun.truncated };",
    expect: "a team's text goes through the same refusal and shape checks",
  },
  {
    name: "a closed switch still runs the team",
    file: EXEC,
    from: 'storedConfig.team && !(await isFeatureOn("agent-teams", user)) ? { ...storedConfig, team: undefined } : storedConfig;',
    to: "storedConfig;",
    expect: "a closed switch runs the agent as one writer",
  },
  {
    name: "the hold ignores the team",
    file: EXEC,
    from: "    teamCalls: teamWriteCalls(agentConfig.team),\n    depth: runDepth,",
    to: "    depth: runDepth,",
    expect: "the hold is sized by the team's calls",
  },
  {
    name: "the route saves a team without the switch",
    file: ROUTE,
    from: '      if (!(await isFeatureOn("agent-teams", user))) {\n        return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 });\n      }\n',
    to: "",
    expect: "the route saves a team only behind its switch",
  },
  {
    name: "a team goes to the batch path",
    file: BATCH,
    from: " || Boolean(normaliseAgentConfig(agent.config).team),",
    to: ",",
    expect: "a team never goes to the batch path",
  },
];

runMutations({ name: "agent-team", gate: GATE, targets: [TEAM, RUNNER, EXEC, ROUTE, BATCH], mutants: MUTANTS });
