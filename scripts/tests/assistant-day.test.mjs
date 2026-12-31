/*
 * WHAT THE ASSISTANT'S PANELS SHOW — src/lib/assistant/day.ts, the checks
 * (diagnostics.ts), and the weather with its map (weather.ts, zone-coords.ts).
 * 2026-12-31.
 *
 * Run: node scripts/tests/assistant-day.test.mjs
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
}

const D = await loadTs("src/lib/assistant/day.ts");
const G = await loadTs("src/lib/assistant/diagnostics.ts");
const W = await loadTs("src/lib/assistant/weather.ts");
const Z = await loadTs("src/lib/assistant/zone-coords.ts");
const now = new Date(2026, 11, 31, 15, 0);
const at = (h, m = 0, d = 31) => new Date(2026, 11, d, h, m).toISOString();
const state = { events: { connected: true, list: [{ title: "Λογιστής", start: at(17), allDay: false, place: null, link: null }, { title: "Πέρασε", start: at(9), allDay: false, place: null, link: null }, { title: "Γιορτή", start: "2026-12-31", allDay: true, place: null, link: null }] }, actions: [{ id: "a", what: "Στείλε προσφορά", due: "2027-01-02", meeting: "m" }, { id: "b", what: "Χωρίς μέρα", due: null, meeting: "m" }], agents: [{ id: "g", name: "Πρωινός", status: "active", nextRunAt: at(7, 0, 32) }, { id: "p", name: "Σταματημένος", status: "paused", nextRunAt: at(16) }] };
const tasks = [{ id: "t", title: "Γιώργος", dueAt: at(17, 10), timed: true, done: false, createdAt: at(1) }, { id: "d", title: "Έγινε", dueAt: at(18), timed: true, done: true, createdAt: at(1) }];

console.log("== what is ahead ==");
const next = D.nextThings(state, tasks, now, 10);
check("soonest first; what passed, what is done and what is paused are not ahead", next.map((x) => x.title).join() === "Γιορτή,Λογιστής,Γιώργος,Πρωινός,Στείλε προσφορά", next.map((x) => x.title).join());
check("two things ten minutes apart are a clash; an agent's run is not", D.conflicts(next).map((p) => p.map((x) => x.title).join("/")).join() === "Λογιστής/Γιώργος");
check("nothing read is nothing ahead", D.nextThings(null, [], now, 5).length === 0);
check("Google's own words come back as an event", JSON.stringify(D.readEvent({ title: "A", date: "2026-12-31T17:00:00+02:00 → 2026-12-31T18:00:00+02:00", snippet: "at: Αθήνα", link: "https://x" })) === JSON.stringify({ title: "A", start: "2026-12-31T17:00:00+02:00", allDay: false, place: "Αθήνα", link: "https://x" }) && D.readEvent({ title: "A", date: "soon" }) === null && D.readEvent({ title: "A", date: "2026-12-31" }).allDay === true);
check("a mission's progress is its finished steps", JSON.stringify(D.missionProgress({ steps: [{ status: "completed" }, { status: "pending" }], team: true })) === '{"done":1,"total":2,"team":true}' && D.missionProgress(null).total === 0);

console.log("\n== the checks say which part, and why ==");
const good = { server: true, chatFailed: null, credits: 10, unlimited: false, mic: "ok", ears: true, earsBroken: false, recorder: false, voice: true, studio: false, camera: "off", computer: "none" };
const read = (f) => Object.fromEntries(G.diagnose({ ...good, ...f }).map((c) => [c.key, `${c.level}:${c.say}`]));
check("all well", G.canTalk(G.diagnose(good)) && Object.values(read({})).every((v) => !v.startsWith("bad")));
for (const [facts, key, want] of [[{ server: false }, "brain", "bad:brainOffline"], [{ credits: 0 }, "brain", "bad:brainCredits"], [{ credits: 0, unlimited: true }, "brain", "ok:brainOk"], [{ mic: "denied" }, "mic", "bad:micDenied"], [{ mic: "none" }, "mic", "bad:micNone"], [{ ears: false }, "ears", "bad:earsNone"], [{ earsBroken: true }, "ears", "bad:earsBroken"], [{ ears: false, recorder: true }, "ears", "ok:earsServer"], [{ voice: false }, "voice", "warn:voiceMissing"], [{ voice: false, studio: true }, "voice", "ok:voiceStudio"], [{ camera: "tracker" }, "camera", "bad:cameraTracker"], [{ computer: "ok" }, "computer", "ok:computerOk"]]) check(`${JSON.stringify(facts)} → ${want}`, read(facts)[key] === want, read(facts)[key]);
const words = JSON.parse(readFileSync("messages/el.json", "utf8")).dashboard.assistant.check;
const code = readFileSync("src/lib/assistant/diagnostics.ts", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const said = [...new Set([...code.matchAll(/"((?:brain|mic|ears|voice|camera|computer)[A-Z]\w*)"/g)].map((m) => m[1]))];
check(`every one of its ${said.length} sentences exists`, said.length >= 20 && said.every((k) => typeof words[k] === "string"), said.filter((k) => !words[k]).join());

console.log("\n== the weather ==");
const met = (symbol, t = 11.6) => ({ properties: { timeseries: [{ data: { instant: { details: { air_temperature: t } }, next_1_hours: { summary: { symbol_code: symbol } } } }] } });
check("the service's answer, read", JSON.stringify(W.readWeather(met("partlycloudy_night"))) === '{"temp":12,"sky":"partly","night":true}', JSON.stringify(W.readWeather(met("partlycloudy_night"))));
for (const [s, want] of [["clearsky_day", "clear"], ["fair_day", "clear"], ["cloudy", "cloudy"], ["lightrainshowers_day", "rain"], ["heavysnow", "snow"], ["rainandthunder", "storm"], ["fog", "fog"], ["lightsleet", "snow"]]) check(`${s} is ${want}`, W.skyOf(s) === want);
check("anything else is no weather, never a made-up one", [null, {}, { properties: {} }, met(5), met("fog", "12")].every((x) => W.readWeather(x) === null));
const athens = Z.zoneCity("Europe/Athens");
check("a time zone's own city", athens.city === "Athens" && Math.abs(athens.lat - 37.97) < 0.05 && Math.abs(athens.lon - 23.72) < 0.05 && W.cityName("Athens", "el") === "Αθήνα" && W.cityName("Athens", "en") === "Athens", JSON.stringify(athens));
check("west and south keep their signs", Z.zoneCity("America/New_York").lon < -70 && Z.zoneCity("Australia/Sydney").lat < -30 && Z.zoneCity("America/New_York").city === "New York");
check("a zone with no city, or an address in its place, is nowhere", Z.zoneCity("UTC") === null && Z.zoneCity("") === null && Z.zoneCity("https://x") === null && Z.zoneCity("Europe") === null);

console.log(failures.length === 0 ? `\nALL PASS: ${pass} passed, 0 failed` : `\nFAILURES: ${failures.length}\n${failures.join("\n")}`);
process.exit(failures.length === 0 ? 0 : 1);
