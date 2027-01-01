#!/usr/bin/env node
/*
 * WHITEBOARD AND DASHBOARDS, THE TWO TILES OF 2026-12-23 (owner specs 50
 * and 49, the two tools that had no square at all).
 *
 * The whiteboard's promise is that the model only names ideas and links:
 * code places them, an edit leaves what the person arranged where they put
 * it, and an arrow never points at nothing. The dashboards' promise is
 * stronger: the model never sees the rows and never writes a figure; every
 * number on the page is computed from every row by computeTile. Both are
 * run here on real inputs; the routes are held to the pipeline every paid
 * maker keeps, and the saved copies to the person's own rows.
 *
 * Run: node scripts/tests/whiteboard-dashboards.test.mjs
 */
import { readFileSync } from "node:fs";
import { loadTs, loadTsLinked } from "./load-ts.mjs";

let passed = 0;
let failed = 0;
function check(name, ok, detail = "") {
  if (ok) {
    passed++;
    console.log(`  PASS  ${name}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ""}`);
  }
}
const read = (p) => readFileSync(p, "utf8");
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const B = await loadTs("src/lib/whiteboard/board.ts");
const D = await loadTs("src/lib/dashboards/spec.ts");
const S = await loadTs("src/lib/canvases/saved.ts");

const boxes = (board) => board.items.filter((i) => i.kind !== "arrow");
const overlaps = (list) => {
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) return `${a.id} × ${b.id}`;
    }
  return "";
};

console.log("== 1. Whiteboard: the model names ideas, code places them ==");
const flowPlan = B.readPlan({
  title: "Παραγγελία",
  layout: "flow",
  nodes: [
    { id: "a", label: "Ο πελάτης παραγγέλνει", shape: "ellipse" },
    { id: "b", label: "Υπάρχει απόθεμα;", shape: "diamond" },
    { id: "c", label: "Αποστολή" },
    { id: "d", label: "Email για καθυστέρηση" },
    { id: "e", label: "Τέλος", shape: "ellipse" },
  ],
  links: [{ from: "a", to: "b" }, { from: "b", to: "c", label: "ναι" }, { from: "b", to: "d", label: "όχι" }, { from: "c", to: "e" }, { from: "d", to: "e" }, { from: "a", to: "ghost" }],
});
const flow = B.layoutBoard(flowPlan);
check("a flow keeps every idea", boxes(flow).length === 5);
check("no two pieces of a laid-out flow overlap", overlaps(boxes(flow)) === "", overlaps(boxes(flow)));
const yOf = (id) => flow.items.find((i) => i.id === id).y;
check("a flow reads downwards: each step below the one before it", yOf("a") < yOf("b") && yOf("b") < yOf("c") && yOf("c") < yOf("e"));
check("a link to an idea that does not exist is not drawn", flow.items.filter((i) => i.kind === "arrow").length === 5);
check("the words on a link are kept", flow.items.some((i) => i.kind === "arrow" && i.text === "όχι"));

const ideas = B.readPlan({ title: "Νέοι πελάτες", layout: "brainstorm", nodes: [["Reels", "Online"], ["Google", "Online"], ["Δείγματα", "Κατάστημα"], ["Κάρτα", "Κατάστημα"], ["Καφέ", "Συνεργασίες"]].map(([label, group], i) => ({ id: `n${i}`, label, group })) });
const storm = B.layoutBoard(ideas);
check("a brainstorm keeps every idea and titles each group", boxes(storm).filter((i) => i.kind !== "text").length === 5 && storm.items.filter((i) => i.kind === "text").length === 3);
check("no two pieces of a brainstorm overlap", overlaps(boxes(storm)) === "", overlaps(boxes(storm)));
const mind = B.layoutBoard(B.readPlan({ title: "x", layout: "mind", nodes: [{ id: "c", label: "Κέντρο" }, ...[1, 2, 3, 4, 5, 6].map((i) => ({ id: `m${i}`, label: `Κλαδί ${i}` }))], links: [1, 2, 3, 4, 5, 6].map((i) => ({ from: "c", to: `m${i}` })) }));
check("no two pieces of a mind map overlap", overlaps(boxes(mind)) === "", overlaps(boxes(mind)));
check("a plan with no ideas is no plan", B.readPlan({ title: "x", nodes: [] }) === null);

console.log("\n== 2. Whiteboard: an edit leaves what the person arranged ==");
const moved = { ...flow, items: flow.items.map((i) => (i.id === "c" ? { ...i, x: -400, y: 900 } : i)) };
const edited = B.mergeEdit(moved, B.readPlan({ title: "", layout: "flow", nodes: [...flowPlan.nodes, { id: "q", label: "Έλεγχος ποιότητας" }], links: [...flowPlan.links, { from: "c", to: "q" }] }));
const c2 = edited.items.find((i) => i.id === "c");
check("a piece the person moved stays where they moved it", c2.x === -400 && c2.y === 900);
const q = edited.items.find((i) => i.id === "q");
check("a new idea goes to the right of everything, touching nothing", q && q.x >= Math.max(...boxes(moved).map((i) => i.x + i.w)) && overlaps(boxes(edited)) === "", overlaps(boxes(edited)));
check("an edit keeps the title when the model gives none", edited.title === "Παραγγελία");
const storm2 = B.mergeEdit(storm, B.readPlan({ title: "", layout: "brainstorm", nodes: ideas.nodes.slice(0, 4), links: [] }));
check("the group titles of a brainstorm survive an edit", storm2.items.filter((i) => i.kind === "text").length === 3);
check("the selected pieces are marked for the model", B.boardForEdit(flow, ["b"]).includes("* b [diamond]"));

console.log("\n== 3. Whiteboard: what is read back is checked ==");
const dirty = B.readItems([
  { id: "x", kind: "note", x: 0, y: 0, w: 100, h: 60, text: "a", tone: 9 },
  { id: "y", kind: "rect", x: 200, y: 0, w: 100, h: 60, text: "b", tone: 1 },
  { id: "k1", kind: "arrow", from: "x", to: "y" },
  { id: "k2", kind: "arrow", from: "x", to: "gone" },
  { id: "k3", kind: "arrow", from: "x", to: "k1" },
  { id: "k4", kind: "arrow", from: "x", to: "x" },
  { id: "z", kind: "script", x: 0, y: 0, w: 10, h: 10, text: "<script>" },
]);
check("an arrow to a piece that is gone is dropped", !dirty.some((i) => i.id === "k2"));
check("an arrow to an arrow, or from a piece to itself, is dropped", !dirty.some((i) => i.id === "k3" || i.id === "k4"));
check("an arrow between two real pieces is kept", dirty.some((i) => i.id === "k1"));
check("a kind of piece the board does not draw becomes a plain note", dirty.find((i) => i.id === "z")?.kind === "note");
check("a shade past the five is brought back into range", dirty.find((i) => i.id === "x").tone < B.TONES);
const crowd = B.readItems(Array.from({ length: 300 }, (_, i) => ({ id: `p${i}`, kind: "note", x: i, y: 0, w: 10, h: 10, text: "x".repeat(500) })));
check(`a board holds at most ${B.MAX_ITEMS} pieces, each at most ${B.MAX_TEXT} characters`, crowd.length === B.MAX_ITEMS && crowd.every((i) => i.text.length <= B.MAX_TEXT));

console.log("\n== 4. Whiteboard: a piece added by hand finds empty space ==");
const spot = B.freeSpot(boxes(flow), boxes(flow)[1].x, boxes(flow)[1].y, 180, 110);
check("a note added over the drawing moves to where it touches nothing", overlaps([...boxes(flow), { id: "new", x: spot.x, y: spot.y, w: 180, h: 110 }]) === "");
check("on an empty board it goes exactly where it was asked", JSON.stringify(B.freeSpot([], 10, 20, 100, 100)) === JSON.stringify({ x: 10, y: 20 }));
const ends = B.arrowEnds({ x: 0, y: 0, w: 100, h: 50 }, { x: 300, y: 0, w: 100, h: 50 });
check("an arrow starts and ends on the edges of its boxes, not their middles", ends.x1 === 100 && ends.x2 === 300 && ends.y1 === 25);

console.log("\n== 5. Dashboards: numbers as people type them ==");
check("1.234,56 (Greek) is 1234.56", D.parseNumber("1.234,56") === 1234.56);
check("1,234.56 (English) is 1234.56", D.parseNumber("1,234.56") === 1234.56);
check("12,5 is twelve and a half", D.parseNumber("12,5") === 12.5);
check("€ 450 and 15% are numbers", D.parseNumber("€ 450") === 450 && D.parseNumber("15%") === 15);
check("1.234.567 is a million and more", D.parseNumber("1.234.567") === 1234567);
const total = (...cells) => D.computeTile({ id: "t", kind: "number", title: "", measure: "Π", agg: "sum", by: null, period: null, filter: null, limit: 5 }, { headers: ["Π"], rows: cells.map((c) => [c]) }).value;
check("1.250 is a thousand and more where its column writes decimals with a comma, or has no others", total("1.250", "12,50") === 1262.5 && total("€ 1.250", "900", "2.100") === 4250 && total("1.250", "1.234.567") === 1235817);
check("and one and a quarter where one cell says that the dot is for decimals", total("1.250", "0.5") === 1.75 && total("1.250", "12.75") === 14 && total("12.5", "3") === 15.5);
const From = await loadTsLinked("src/lib/dashboards/sources.ts");
check("a number that a program wrote is never taken for thousands", total(...["1.125", "3.375"].map(From.asWritten)) === 4.5 && From.asWritten("1.5") === "1.5" && From.asWritten("Άλφα") === "Άλφα" && /\.xlsx\$\/i\.test\(file\.name\) \? dataset\.rows\.map\(\(r\) => r\.map\(asWritten\)\)/.test(read("src/app/api/dashboards/read/route.ts")) && From.sheetToTable({ A1: "Ισοτιμία", A2: "1.125", A3: "3.375" }).rows.join() === "1.1250,3.3750");
check("a word is not a number", D.parseNumber("Άλφα") === null && D.parseNumber("") === null);
check("31/12/2026 is a day, written day first", D.parseDate("31/12/2026") === "2026-12-31");
check("a 13th month is no day", D.parseDate("05/13/2026") === null);

const table = {
  headers: ["Ημερομηνία", "Πελάτης", "Ποσό", "Κατάσταση"],
  rows: [
    ["05/01/2026", "Άλφα", "1.200,50", "Πληρωμένο"],
    ["2026-01-20", "Βήτα", "300", "Ανοιχτό"],
    ["03/02/2026", "Άλφα", "€ 450", "Πληρωμένο"],
    ["15/02/2026", "Γάμμα", "99,9", "Ανοιχτό"],
  ],
};
const profile = D.profileTable(table);
const kindOf = (n) => profile.find((p) => p.name === n)?.kind;
check("the columns are told apart: dates, text, numbers", kindOf("Ημερομηνία") === "date" && kindOf("Πελάτης") === "text" && kindOf("Ποσό") === "number");
check("the profile carries a few samples, never every row", profile.every((p) => p.samples.length <= 5));

console.log("\n== 6. Dashboards: the model chooses, the code counts ==");
const dash = D.readDashboard(
  {
    title: "Πωλήσεις",
    tiles: [
      { kind: "number", title: "Σύνολο", measure: "Ποσό", agg: "sum" },
      { kind: "line", title: "Ανά μήνα", measure: "Ποσό", agg: "sum", by: "Ημερομηνία" },
      { kind: "bar", title: "Ανά πελάτη", measure: "Ποσό", agg: "sum", by: "Πελάτης" },
      { kind: "number", title: "Ανοιχτά", agg: "count", filter: { column: "Κατάσταση", equals: "Ανοιχτό" } },
      { kind: "number", title: "Άθροισμα κειμένου", measure: "Πελάτης", agg: "sum" },
      { kind: "number", title: "Στήλη που δεν υπάρχει", measure: "Κέρδος", agg: "sum" },
      { kind: "line", title: "Γραμμή χωρίς άξονα", measure: "Ποσό", agg: "sum" },
    ],
  },
  profile,
);
const tile = (title) => dash.tiles.find((t) => t.title === title);
const value = (title) => D.computeTile(tile(title), table);
check("the total is every row added up (2050.4)", Math.abs(value("Σύνολο").value - 2050.4) < 1e-9 && value("Σύνολο").rows === 4);
const months = value("Ανά μήνα").points;
check("by month: January 1500.5, February 549.9, in time order", months.length === 2 && months[0].label === "2026-01" && Math.abs(months[0].value - 1500.5) < 1e-9 && Math.abs(months[1].value - 549.9) < 1e-9);
const byCustomer = value("Ανά πελάτη").points;
check("by customer: the largest first", byCustomer[0].label === "Άλφα" && Math.abs(byCustomer[0].value - 1650.5) < 1e-9 && byCustomer.at(-1).label === "Γάμμα");
check("a filter counts only its rows, and says how many", value("Ανοιχτά").value === 2 && value("Ανοιχτά").rows === 2);
check("a sum asked of a text column becomes a count, never a sum of text", tile("Άθροισμα κειμένου").agg === "count" && tile("Άθροισμα κειμένου").measure === null);
check("a column that does not exist is never measured", tile("Στήλη που δεν υπάρχει").measure === null);
check("a chart with no axis is dropped", !tile("Γραμμή χωρίς άξονα"));
const many = { headers: ["Κατηγορία", "Ποσό"], rows: Array.from({ length: 30 }, (_, i) => [`κ${i}`, String(i + 1)]) };
const top = D.computeTile(D.readDashboard({ tiles: [{ kind: "bar", title: "t", measure: "Ποσό", agg: "sum", by: "Κατηγορία", limit: 5 }] }, D.profileTable(many)).tiles[0], many);
check("a bar chart past its limit says how many it left out", top.points.length === 5 && top.cut === 25 && top.points[0].value === 30);
check(`a dashboard holds at most ${D.MAX_TILES} tiles`, D.readDashboard({ tiles: Array.from({ length: 40 }, () => ({ kind: "number", agg: "count" })) }, profile).tiles.length === D.MAX_TILES);
check("the instructions forbid the model to write a number", /Never write a figure, an estimate or a trend: you cannot see the rows/.test(D.dashSystemPrompt("el")));

console.log("\n== 7. the saved copy is checked on the way in ==");
const saved = S.readContent("dashboard", { dashboard: { tiles: [{ kind: "number", measure: "Πελάτης", agg: "sum", title: "x" }] }, table });
check("a saved dashboard is re-read against its own table", saved.dashboard.tiles[0].agg === "count" && saved.table.rows.length === 4);
const big = S.readTable({ headers: ["a"], rows: Array.from({ length: S.MAX_SAVED_ROWS + 5 }, (_, i) => [String(i)]) });
check(`a saved table stops at ${S.MAX_SAVED_ROWS} rows and says it was cut`, big.table.rows.length === S.MAX_SAVED_ROWS && big.cut === true);
check("a kind the table does not hold is refused", S.isCanvasKind("whiteboard") && S.isCanvasKind("dashboard") && !S.isCanvasKind("sheet"));

console.log("\n== 8. the routes keep the pipeline ==");
for (const [file, flag, feature, est, reader] of [
  ["src/app/api/whiteboard/route.ts", "whiteboard-tool", "whiteboard", "whiteboard", "readPlan("],
  ["src/app/api/dashboards/route.ts", "dashboards-tool", "dashboards", "dashboards", "readDashboard("],
]) {
  const src = code(read(file));
  const at = (s) => src.indexOf(s);
  check(`${file}: behind ${flag}`, at(`isFeatureOn("${flag}", user)`) > 0 && at(`isFeatureOn("${flag}", user)`) < at("runCompletion("));
  check(`${file}: priced on ${est}`, new RegExp(`estimateForAction\\(\\s*"${est}"`).test(src));
  check(`${file}: the hold before the model, the charge after`, at(`reserveCredits(user.id, estimate.reserveCredits, "${feature}"`) > 0 && at("reserveCredits(") < at("runCompletion(") && at("runCompletion(") < at("settleReservation("));
  check(`${file}: settled as ${feature}`, src.includes(`feature: "${feature}"`));
  check(`${file}: the answer is read before it is sent`, src.lastIndexOf(reader) > at("runCompletion(") && src.lastIndexOf(reader) < at("settleReservation("));
}
const wb = code(read("src/app/api/whiteboard/route.ts"));
check("an edit goes through mergeEdit, a new board through layoutBoard", /const board = editing \? mergeEdit\(current, drawn\) : layoutBoard\(drawn\);/.test(wb));
const dr = code(read("src/app/api/dashboards/route.ts"));
check("the dashboards route takes a row COUNT, never the rows", /const rows = Math\.max\(0, Math\.round\(Number\(body\.rows\) \|\| 0\)\);/.test(dr) && !/body\.table|body\.data\b|table\.rows/.test(dr));
check("what the model is sent is the profile and the ask", /const message = `\$\{profileText\(profile, rows\)\}/.test(dr));
check("the model's tiles are re-read against the profile before they leave", /const dashboard = readDashboard\(outcome\.toolCalls\.find\(\(c\) => c\.name === DASH_TOOL\.name\)\?\.input, profile\);/.test(dr));
const dread = code(read("src/app/api/dashboards/read/route.ts"));
check("reading a file is behind the switch and calls no model", /isFeatureOn\("dashboards-tool", user\)/.test(dread) && !/runCompletion|reserveCredits/.test(dread));
check("reading a file stores nothing", !/supabase\.from\(|createAdminClient|storage\./.test(dread));

console.log("\n== 9. saved boards and dashboards are the person's own ==");
const list = code(read("src/app/api/canvases/route.ts"));
const one = code(read("src/app/api/canvases/[id]/route.ts"));
check("listing and saving are each behind the kind's own switch", (list.match(/isFeatureOn\(SWITCH_OF\[kind\], user\)/g) ?? []).length === 2);
check("each kind maps to its own switch", /whiteboard: "whiteboard-tool", dashboard: "dashboards-tool"/.test(list) && /whiteboard: "whiteboard-tool", dashboard: "dashboards-tool"/.test(one));
check("a new copy is written for the signed-in person", /insert\(\{ user_id: user\.id, kind, title, content \}\)/.test(list));
check("what is saved is re-read first", /const content = readContent\(kind, body\?\.content\);/.test(list));
check("opening one names its owner", /\.eq\("id", id\)\.eq\("user_id", user\.id\)\.maybeSingle\(\)/.test(one));
check("opening one checks the switch of the row's own kind", /isFeatureOn\(SWITCH\[data\.kind\], user\)/.test(one));
check("saving one names its owner", /\.update\(\{ title, content, updated_at: [^}]+\}\)[\s\S]{0,80}\.eq\("user_id", o\.user\.id\)/.test(one));
check("deleting one names its owner", /\.delete\(\)\.eq\("id", o\.row\.id\)\.eq\("user_id", o\.user\.id\)/.test(one));
const mig = read("supabase/migrations/20261225000000_user_canvases.sql");
check("the table says how to undo it", /^-- How to undo: drop table if exists public\.user_canvases;/m.test(mig));
check("the table is row-level secured, all four ways, on auth.uid()", /alter table public\.user_canvases enable row level security;/.test(mig) && ["select using", "insert with check", "update using", "delete using"].every((w) => mig.includes(`for ${w} (auth.uid() = user_id)`)));
check("the STOP-GATE holds: the migration opens neither switch to everyone", !/'(?:whiteboard|dashboards)-tool', 'everyone'/.test(mig));
check("the table holds only the two kinds", /check \(kind in \('whiteboard', 'dashboard'\)\)/.test(mig));

console.log("\n== 10. the tiles and the pages ==");
const tiles = read("src/lib/nav/all-tools.ts");
check("Dashboards sits with Ask, behind its switch", /\{ name: "dashboards", group: "ask", href: "\/dashboard\/dashboards", ready: true, switch: "dashboards-tool" \}/.test(tiles));
check("the Whiteboard sits with Organise, behind its switch", /\{ name: "whiteboard", group: "organise", href: "\/dashboard\/whiteboard", ready: true, switch: "whiteboard-tool" \}/.test(tiles));
for (const [page, flag] of [["src/app/dashboard/whiteboard/page.tsx", "whiteboard-tool"], ["src/app/dashboard/dashboards/page.tsx", "dashboards-tool"]]) {
  const src = code(read(page));
  check(`${page}: the tool only behind ${flag}, «soon» otherwise`, src.includes(`isFeatureOn("${flag}"`) && /ComingSoonShell/.test(src));
}
const dshell = code(read("src/components/dashboards/dashboards-shell.tsx"));
check("every number on the dashboard page comes from computeTile", /const c = computeTile\(tile, table\);/.test(dshell));
check("every tile says how many rows it counted", /t\("counted", \{ rows: [^}]+\}\)/.test(dshell));
check("chart labels stay left to right in an Arabic interface", /style=\{\{ direction: "ltr" \}\}/.test(read("src/components/dashboards/charts.tsx")) && /import \{ BarChart, LineChart \} from "@\/components\/dashboards\/charts"/.test(dshell));
const wshell = code(read("src/components/whiteboard/whiteboard-shell.tsx"));
check("a piece added by hand goes through freeSpot", /const at = freeSpot\(base\.items,/.test(wshell));
check("the exported picture leaves out the selection marks", /\[data-selection\]/.test(wshell));

console.log(`\n${failed ? "FAILURES" : "ALL PASS"}: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
