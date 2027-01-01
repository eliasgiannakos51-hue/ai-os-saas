/*
 * Mutation tests for dashboard-live.test.mjs.
 *
 * Run: node scripts/tests/dashboard-live.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const SPEC = "src/lib/dashboards/spec.ts", SOURCE = "src/lib/dashboards/source.ts", LIVE = "src/lib/dashboards/live.ts", WATCHED = "src/lib/dashboards/watched.ts", CRON = "src/app/api/cron/dashboard-alerts/route.ts", ALERTS = "src/app/api/dashboards/alerts/route.ts", MADE = "src/app/api/dashboards/route.ts", SHELL = "src/components/dashboards/dashboards-shell.tsx";
const MUTANTS = [
  { name: "every month is this month", file: SPEC, from: "return day !== null && bucket(day, tile.within!.period) === now;", to: "return day !== null;", expect: "only the rows of this month" },
  { name: "a row with no day counts", file: SPEC, from: "return day !== null && bucket(day, tile.within!.period) === now;", to: "return day === null || bucket(day, tile.within!.period) === now;", expect: "only the rows of this month" },
  { name: "the filter is forgotten beside it", file: SPEC, from: '(fi < 0 || (r[fi] ?? "").trim() === tile.filter!.equals) && ', to: "", expect: "only the rows of this month" },
  { name: "this month of a name", file: SPEC, from: 'names.get(w.column) === "date" && isPeriod(w.period)', to: "isPeriod(w.period)", expect: "only by a column of days" },
  { name: "the model is offered it everywhere", file: MADE, from: "live ? LIVE_DASH_TOOL : DASH_TOOL", to: "LIVE_DASH_TOOL", expect: "the model is offered it only" },
  { name: "a sheet by any word", file: SOURCE, from: 'typeof o.id === "string" && UUID.test(o.id)', to: 'typeof o.id === "string"', expect: "a sheet by its number" },
  { name: "anybody's contacts", file: LIVE, from: '.select("lead_name, stage, created_at, stage_changed_at").eq("user_id", userId)', to: '.select("lead_name, stage, created_at, stage_changed_at")', expect: "only the person's own rows" },
  { name: "anybody's dashboard", file: WATCHED, from: '.eq("id", canvasId).eq("user_id", userId)', to: '.eq("id", canvasId)', expect: "only the person's own rows" },
  { name: "the columns change language", file: LIVE, from: "emailTranslator(from.locale)", to: 'emailTranslator("en")', expect: "its columns keep the names" },
  { name: "opened as it was stored", file: SHELL, from: "    if (live && c.from) await again(c.from);\n", to: "", expect: "read again when it opens" },
  { name: "on it is past it", file: SOURCE, from: "above ? value > limit", to: "above ? value >= limit", expect: "exactly on it is not" },
  { name: "told every quarter of an hour", file: SOURCE, from: "passed && !was.passed && ", to: "passed && ", expect: "not again while it stays there" },
  { name: "back and forth, each time", file: SOURCE, from: "now - new Date(was.told_at).getTime() > 6 * 3_600_000", to: "true", expect: "not told twice in six hours" },
  { name: "a stored number is watched", file: WATCHED, from: "if (!c.from || tile?.kind", to: "if (tile?.kind", expect: "never from what was stored" },
  { name: "two runs tell twice", file: CRON, from: "if (!tell || !mine) continue;", to: "if (!tell) continue;", expect: "only by one of two runs" },
  { name: "a suspended account is told", file: CRON, from: '.not("user_id", "in", suspendedIn(suspended))', to: "", expect: "a suspended account gets none" },
  { name: "the switch does not stop it", file: CRON, from: "may.get(a.user_id) ? await numberNow", to: "true ? await numberNow", expect: "neither does one the switch is closed to" },
  { name: "as many as somebody likes", file: ALERTS, from: '    if ((count ?? 0) >= MOST_ALERTS) return no("too_many", 409);\n', to: "", expect: "twenty at most" },
  { name: "anybody's alert goes", file: ALERTS, from: '.delete().eq("id", b.id).eq("user_id", a.userId)', to: '.delete().eq("id", b.id)', expect: "taken off by its owner alone" },
];

runMutations({ name: "dashboard-live", gate: "scripts/tests/dashboard-live.test.mjs", targets: [SPEC, SOURCE, LIVE, WATCHED, CRON, ALERTS, MADE, SHELL], mutants: MUTANTS });
