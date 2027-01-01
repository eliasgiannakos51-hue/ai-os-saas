#!/usr/bin/env node
/*
 * CAN whiteboard-dashboards.test.mjs SEE AN ARROW POINTING AT NOTHING, AN
 * EDIT THAT THROWS AWAY WHAT THE PERSON ARRANGED, A SUM OF TEXT, THE ROWS
 * SENT TO THE MODEL, OR SOMEONE ELSE'S SAVED BOARD? Each mutant puts one
 * of those back.
 *
 * Run: node scripts/tests/whiteboard-dashboards.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const GATE = "scripts/tests/whiteboard-dashboards.test.mjs";
const BOARD = "src/lib/whiteboard/board.ts";
const SPEC = "src/lib/dashboards/spec.ts";
const DASH_ROUTE = "src/app/api/dashboards/route.ts";
const ONE = "src/app/api/canvases/[id]/route.ts";
const WB_SHELL = "src/components/whiteboard/whiteboard-shell.tsx";

const MUTANTS = [
  {
    name: "a Greek thousand is one and a bit",
    file: SPEC,
    from: "const thousands = mi >= 0 && dotsAreThousands(t.rows.map((r) => r[mi] ?? \"\"));",
    to: "const thousands = false;",
    expect: "1.250 is a thousand and more",
  },
  {
    name: "every 1.250 is a thousand",
    file: SPEC,
    from: " || !all.some((v) => v.includes(\".\") && !DOT_GROUP.test(v) && !/\\d\\.\\d{3}\\.\\d{3}/.test(v));",
    to: " || true;",
    expect: "one and a quarter where one cell says",
  },
  {
    name: "an arrow to a piece that is gone is kept",
    file: BOARD,
    from: "i.from !== i.to && ids.has(i.from) && ids.has(i.to) &&",
    to: "i.from !== i.to &&",
    expect: "an arrow to a piece that is gone is dropped",
  },
  {
    name: "an edit lays everything out again",
    file: BOARD,
    from: "    if (was) return { ...was, text: n.label, kind: was.kind === \"text\" ? \"text\" : n.shape };",
    to: "    if (was) return { ...was, x: 0, y: 0, text: n.label, kind: was.kind === \"text\" ? \"text\" : n.shape };",
    expect: "a piece the person moved stays where they moved it",
  },
  {
    name: "a brainstorm's group titles are lost on an edit",
    file: BOARD,
    from: "  for (const i of board.items) if (i.kind === \"text\" && !items.find((x) => x.id === i.id)) items.push(i);",
    to: "",
    expect: "the group titles of a brainstorm survive an edit",
  },
  {
    name: "a new piece lands wherever it was dropped",
    file: BOARD,
    from: "  if (clear(x, y)) return { x, y };\n  const STEP = 40;",
    to: "  return { x, y };\n  const STEP = 40;",
    expect: "a note added over the drawing moves to where it touches nothing",
  },
  {
    name: "a sum of a text column is allowed",
    file: SPEC,
    from: "    const measure = typeof t.measure === \"string\" && names.get(t.measure) === \"number\" ? t.measure : null;",
    to: "    const measure = typeof t.measure === \"string\" && names.has(t.measure) ? t.measure : null;",
    expect: "a sum asked of a text column becomes a count, never a sum of text",
  },
  {
    name: "a Greek decimal comma is read as thousands",
    file: SPEC,
    from: "  else if (lastComma > -1) s = /,\\d{1,2}$/.test(s) && (s.match(/,/g) ?? []).length === 1 ? s.replace(\",\", \".\") : s.replace(/,/g, \"\");",
    to: "  else if (lastComma > -1) s = s.replace(/,/g, \"\");",
    expect: "12,5 is twelve and a half",
  },
  {
    name: "a chart with no axis is kept",
    file: SPEC,
    from: "    if ((kind === \"line\" || kind === \"bar\") && !by) continue;",
    to: "",
    expect: "a chart with no axis is dropped",
  },
  {
    name: "the rows go to the model",
    file: DASH_ROUTE,
    from: "    const message = `${profileText(profile, rows)}",
    to: "    const message = `${JSON.stringify(body.table)}${profileText(profile, rows)}",
    expect: "the dashboards route takes a row COUNT, never the rows",
  },
  {
    name: "the model's tiles leave unchecked",
    file: DASH_ROUTE,
    from: "    const dashboard = readDashboard(outcome.toolCalls.find((c) => c.name === DASH_TOOL.name)?.input, profile);",
    to: "    const dashboard = (outcome.toolCalls.find((c) => c.name === DASH_TOOL.name)?.input ?? { title: \"\", tiles: [] }) as ReturnType<typeof readDashboard>;",
    expect: "the model's tiles are re-read against the profile before they leave",
  },
  {
    name: "a saved board opens for anyone with its id",
    file: ONE,
    from: ".eq(\"id\", id).eq(\"user_id\", user.id).maybeSingle();",
    to: ".eq(\"id\", id).maybeSingle();",
    expect: "opening one names its owner",
  },
  {
    name: "a saved board is deleted by id alone",
    file: ONE,
    from: ".delete().eq(\"id\", o.row.id).eq(\"user_id\", o.user.id);",
    to: ".delete().eq(\"id\", o.row.id);",
    expect: "deleting one names its owner",
  },
  {
    name: "the screen stops using freeSpot",
    file: WB_SHELL,
    from: "    const at = freeSpot(base.items, Math.round(cx - size.w / 2), Math.round(cy - size.h / 2), size.w, size.h);",
    to: "    const at = { x: Math.round(cx - size.w / 2), y: Math.round(cy - size.h / 2) };",
    expect: "a piece added by hand goes through freeSpot",
  },
];

runMutations({ name: "whiteboard-dashboards", gate: GATE, targets: [BOARD, SPEC, DASH_ROUTE, ONE, WB_SHELL], mutants: MUTANTS });
