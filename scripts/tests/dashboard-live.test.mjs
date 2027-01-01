/*
 * A DASHBOARD THAT IS READ AGAIN, AND A NUMBER THAT IS WATCHED (docs/QUEUE.md DB49.2 and DB49.4; the switch
 * "dashboard-live").
 *
 * Run: node scripts/tests/dashboard-live.test.mjs
 *
 * What «this month» counts, when a number is news, and whose data is read. On the screen, with the run that
 * tells: scripts/tests/dashboard-live.prodtest.mjs.
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const S = await loadTs("src/lib/dashboards/spec.ts"), F = await loadTs("src/lib/dashboards/source.ts");
const code = (p) => stripComments(readFileSync(p, "utf8"));
const live = code("src/lib/dashboards/live.ts"), watched = code("src/lib/dashboards/watched.ts"), cron = code("src/app/api/cron/dashboard-alerts/route.ts"), alerts = code("src/app/api/dashboards/alerts/route.ts"), route = code("src/app/api/dashboards/live/route.ts"), made = code("src/app/api/dashboards/route.ts"), shell = code("src/components/dashboards/dashboards-shell.tsx"), page = code("src/app/dashboard/dashboards/page.tsx"), saved = code("src/lib/canvases/saved.ts"), sql = readFileSync("supabase/migrations/20270117000000_dashboard_alerts.sql", "utf8");

console.log("\n== 1. «this month» ==");
const table = { headers: ["Ημέρα", "Είδος", "Ποσό"], rows: [["2027-01-02", "Έξοδο", "600"], ["2027-01-31", "Έξοδο", "50.5"], ["2026-12-31", "Έξοδο", "900"], ["2026-01-15", "Έξοδο", "7"], ["2027-01-05", "Έσοδο", "1000"], ["", "Έξοδο", "3"]] };
const profile = S.profileTable(table), tile = (within, over = {}) => S.readDashboard({ tiles: [{ kind: "number", title: "x", measure: "Ποσό", agg: "sum", filter: { column: "Είδος", equals: "Έξοδο" }, within, ...over }] }, profile).tiles[0];
const sum = (within, today) => S.computeTile(tile(within), table, today).value;
check("only the rows of this month, this year, today, as the day is where the person is", sum({ column: "Ημέρα", period: "month" }, "2027-01-20") === 650.5 && sum({ column: "Ημέρα", period: "year" }, "2027-01-20") === 650.5 && sum({ column: "Ημέρα", period: "day" }, "2026-12-31") === 900 && sum({ column: "Ημέρα", period: "month" }, "2027-02-01") === 0);
check("the week is the one of the calendar, over New Year too", sum({ column: "Ημέρα", period: "week" }, "2027-01-01") === 1500);
check("without it every row counts, as before", sum(undefined, "2027-01-20") === 1560.5 && !("within" in tile(undefined)));
check("only by a column of days, and only a period there is", !("within" in tile({ column: "Είδος", period: "month" })) && !("within" in tile({ column: "Ημέρα", period: "decade" })) && !("within" in tile("month")));
check("a chart follows it too", S.computeTile(tile({ column: "Ημέρα", period: "month" }, { kind: "bar", by: "Είδος", filter: null }), table, "2027-01-20").points.map((p) => p.value).join() === "1000,650.5");
const live_tile = S.LIVE_DASH_TOOL.inputSchema.properties.tiles.items.properties, plain = S.DASH_TOOL.inputSchema.properties.tiles.items.properties;
check("the model is offered it only where the data is read again", "within" in live_tile && !("within" in plain) && Object.keys(plain).every((k) => k in live_tile) && S.LIVE_DASH_TOOL.name === S.DASH_TOOL.name && /tools: \[live \? LIVE_DASH_TOOL : DASH_TOOL\]/.test(made) && /const live = body\.live === true && \(await isFeatureOn\("dashboard-live", user\)\)/.test(made));
check("and the tile says so on the screen", ["withinDay", "withinWeek", "withinMonth", "withinYear"].every((k) => shell.includes(`tLive("${k}")`)));

console.log("\n== 2. where it is read from ==");
const ID = "a0000000-0000-4000-8000-000000000001";
check("a sheet by its number, Finances and Sales, and nothing else", F.readSource({ kind: "sheet", id: ID, locale: "el" })?.id === ID && F.readSource({ kind: "sheet", id: "x" }) === null && F.readSource({ kind: "users" }) === null && F.readSource(null) === null && F.readSource({ kind: "finance", id: ID, locale: "xx" })?.id === null && F.readSource({ kind: "finance", locale: "xx" }).locale === "en");
check("kept with the dashboard, and its columns keep the names they had", /const from = readSource\(o\.from\)/.test(saved) && /\.\.\.\(from \? \{ from \} : \{\}\)/.test(saved) && /emailTranslator\(from\.locale\)/.test(live));
check("only the person's own rows, through whichever client", (live.match(/db\.from\(/g) ?? []).length === 3 && (live.match(/\.eq\("user_id", userId\)/g) ?? []).length === 3 && /from\("user_canvases"\)[^;]*\.eq\("user_id", userId\)/.test(watched));
check("read again when it opens, and what was read is stored with it", /if \(live && c\.from\) await again\(c\.from\)/.test(shell) && /\}, \[dash, table\]\);/.test(shell));
check("when it cannot be read again, what it had is shown and said to be old", /if \(!d\.ok\) return say\("tool", tLive\("notRead"\)\)/.test(shell));

console.log("\n== 3. when it is news ==");
const H = 3_600_000, now = Date.parse("2027-01-10T10:00:00Z"), ago = (h) => new Date(now - h * H).toISOString();
check("past it is over it or under it, and exactly on it is not", F.isPast(1001, true, 1000) && !F.isPast(1000, true, 1000) && F.isPast(999, false, 1000) && !F.isPast(1000, false, 1000));
check("told when it goes past, and not again while it stays there", F.checkAlert({ passed: false, told_at: null }, 1200, true, 1000, now).tell === true && F.checkAlert({ passed: true, told_at: ago(30) }, 1300, true, 1000, now).tell === false);
check("back and past again is news, and a number that goes back and forth is not told twice in six hours", F.checkAlert({ passed: false, told_at: ago(7) }, 1200, true, 1000, now).tell === true && JSON.stringify(F.checkAlert({ passed: false, told_at: ago(2) }, 1200, true, 1000, now)) === JSON.stringify({ passed: true, tell: false }) && F.checkAlert({ passed: true, told_at: ago(2) }, 900, true, 1000, now).passed === false);
check("what is past it when it is set is said on the screen and not told", /const passed = isPast\(now\.value, b\.above, b\.limit\)/.test(alerts) && /alert\.passed && <p[^>]*>\{t\("already"\)\}/.test(code("src/components/dashboards/number-alert.tsx")));
check("worked out from data read now, never from what was stored with the dashboard", /if \(!c\.from \|\| tile\?\.kind !== "number"\) return null/.test(watched) && /await liveTable\(db, userId, c\.from, timezone\)/.test(watched) && !/c\.table/.test(watched));
check("marked before it is told, and only by one of two runs", cron.indexOf('.eq("passed", a.passed)') > 0 && cron.indexOf('.eq("passed", a.passed)') < cron.indexOf("await createNotification(") && /if \(!tell \|\| !mine\) continue;/.test(cron));
check("the run is the server's own, a suspended account gets none, and neither does one the switch is closed to", /const auth = checkCronAuth\(request\);\s*if \(!auth\.ok\)/.test(cron) && /\.not\("user_id", "in", suspendedIn\(suspended\)\)/.test(cron) && /isFeatureOn\("dashboard-live", who!\.user/.test(cron) && /may\.get\(a\.user_id\) \? await numberNow/.test(cron));
check("one person's fault does not stop the others", /\} catch \(err\) \{\s*logApiError\("\/api\/cron\/dashboard-alerts", err, \{ userId: a\.user_id \}\);\s*\}\s*\}/.test(cron));
check("every quarter of an hour, as the screen says", JSON.parse(readFileSync("vercel.json", "utf8")).crons.some((c) => c.path === "/api/cron/dashboard-alerts" && c.schedule === "*/15 * * * *"));

console.log("\n== 4. whose it is ==");
check("one for each number, on one's own dashboard only", /unique \(canvas_id, tile_id\)/.test(sql) && (sql.match(/exists \(select 1 from public\.user_canvases c where c\.id = canvas_id and c\.user_id = auth\.uid\(\)\)/g) ?? []).length === 2 && /onConflict: "canvas_id,tile_id"/.test(alerts));
check("twenty at most, and taken off by its owner alone", F.MOST_ALERTS === 20 && /if \(\(count \?\? 0\) >= MOST_ALERTS\) return no\("too_many", 409\)/.test(alerts) && /\.delete\(\)\.eq\("id", b\.id\)\.eq\("user_id", a\.userId\)/.test(alerts));
check("no model and no charge in any of it", ![live, watched, cron, alerts, route].some((c) => /runCompletion|chargedStep|reserveCredits/.test(c)));
check("behind its switch everywhere", /live=\{await isFeatureOn\("dashboard-live", user\)\}/.test(page) && /\(await isFeatureOn\("dashboard-live", user\)\) \? \{ supabase, userId: user\.id \} : no\("not_enabled", 404\)/.test(alerts) && /if \(!\(await isFeatureOn\("dashboard-live", user\)\)/.test(route));
process.exit(end() > 0 ? 1 : 0);
