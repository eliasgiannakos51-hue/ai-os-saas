#!/usr/bin/env node
/*
 * CAN THE GATE OF SHEETS SEE A FORMULA THAT DOES NOT FOLLOW ITS CELLS, A TOTAL DRAWN AS A BAR, OR A CHANGE THAT CANNOT BE TAKEN BACK?
 *
 * Run: node scripts/tests/sheets-stage.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const MOVE = "src/lib/sheets/move.ts";
const SAYS = "src/lib/sheets/explain.ts";
const EXTRAS = "src/lib/sheets/extras.ts";
const SIDE = "src/components/sheets/sheet-side.tsx";
const PAGE = "src/components/sheets/sheets-stage.tsx";
const BOOK = "src/components/sheets/use-workbook.ts";
const OPEN = "src/app/api/sheets/open/route.ts";
const ONE = "src/app/api/sheets/[id]/route.ts";
const BUILD = "src/app/api/sheets/build/route.ts";

const MUTANTS = [
  { name: "a $ does not hold the row", file: MOVE, from: "row: e.fixRow ? e.row : e.row + down", to: "row: e.row + down", expect: "...and what has a $ stays where it is" },
  { name: "words in quotes are cells", file: MOVE, from: '`"(?:[^"]|"")*"|(?<![\\p{L}\\p{N}_.$])(${SHEET})?', to: '`(?<![\\p{L}\\p{N}_.$])(${SHEET})?', expect: "words in quotes, a function with a number in its name" },
  { name: "past the edge it reads something else", file: MOVE, from: "return to.row < 1 || to.col < 1 || to.col > 16384 ? null : write(to);", to: "return write({ ...to, row: Math.max(1, to.row), col: Math.max(1, to.col) });", expect: "past the edge it is broken, as in Excel" },
  { name: "the other sheets do not follow", file: MOVE, from: "if (name ? plain(name) !== own : !home) return all;", to: "if (!home) return all;", expect: "...another sheet that reads them follows" },
  { name: "a sum loses its end", file: MOVE, from: "return a === null ? [at, b!] : [a, at - 1];", to: "return null;", expect: "the cells a chart stands on follow the same way" },
  { name: "a year has a dot taken out of it", file: MOVE, from: "if (comma && /^-?\\d{1,3}(\\.\\d{3}){2,}$/.test(s))", to: "if (comma && /^-?\\d{1,3}(\\.\\d{3})+$/.test(s))", expect: "...a date, a year, a code and a formula are kept as written" },
  { name: "every language writes commas", file: MOVE, from: ".format(1.5).includes(\",\")", to: ".format(1.5).length > 0", expect: "which languages write a comma" },
  { name: "the empty line at the end is a row", file: MOVE, from: "else rows.pop();", to: "", expect: "the line Excel leaves at the end is not a row" },
  { name: "a sorted row leaves its formula behind", file: MOVE, from: 'shiftFormula(data[refOf(from, c)] ?? "", at - from, 0);', to: 'data[refOf(from, c)] ?? "";', expect: "in the order of the names, accents and capitals aside" },
  { name: "words are added up as nothing and counted as numbers", file: MOVE, from: 'if (typeof v === "number") { numbers++; sum += v; }', to: "numbers++; sum += Number(v) || 0;", expect: "what is chosen, added up" },
  { name: "the inner formula is the whole one", file: SAYS, from: "calls.find((c) => c.depth === 0 && c.from === 0 && c.to === body.length)", to: "calls.at(-1)", expect: "one inside another: the outer one whole" },
  { name: "the heading is not looked for", file: SAYS, from: "name = words(data[refOf(r, left)]);", to: "name = null;", expect: "what it does, what it is given, and the heading of those cells" },
  { name: "the total is drawn as one of them", file: EXTRAS, from: "if (endsInTotal(top, bottom, numbers, values)) bottom--;", to: "", expect: "out of a table with headings and a total" },
  { name: "the charts are a tab", file: EXTRAS, from: ".filter((n) => n < HIDDEN_SHEET)", to: "", expect: "...and no tab is drawn for where they are kept" },
  { name: "a chart of anywhere", file: EXTRAS, from: "|| !RANGE.test(at(c.categories)) ", to: "", expect: "a chart that is not one is left out" },
  { name: "what belongs to a deleted sheet stays", file: EXTRAS, from: "extras.charts.filter((c) => books[c.sheet])", to: "extras.charts", expect: "its name, the names of its tabs and its charts come back" },
  { name: "one function is said with another's words", file: SIDE, from: 'case "MAX": return tSays("MAX"', to: 'case "MAX": return tSays("MIN"', expect: "...and the page says each with its own" },
  { name: "what is pasted does not follow", file: PAGE, from: "own ? shiftFormula(v, r - (own.row + fr), c - (own.col + fc)) : v", to: "v", expect: "what one person copies here is pasted with its formulas following" },
  { name: "the file has no charts", file: PAGE, from: ", charts: chartsForFile(extras.charts, n)", to: "", expect: "the charts go into the Excel file too" },
  { name: "a change is not a step", file: BOOK, from: "past.current = [...past.current.slice(-STEPS + 1), before];", to: "", expect: "every change is a step back" },
  { name: "two writes at once", file: BOOK, from: "while (busy.current) await busy.current;", to: "", expect: "one write at a time, and the newest last" },
  { name: "files are opened for everybody", file: OPEN, from: 'if (!(await isFeatureOn("sheets-stage", user)))', to: "if (!user)", expect: "a file is opened behind the switch" },
  { name: "what was there is not kept", file: ONE, from: "await keepVersion(o.supabase, {", to: "void ({", expect: "what was there is kept before it is written over" },
  { name: "the other tabs go whole", file: BUILD, from: 'stage ? otherSheets(body.others) : ""', to: 'stage ? JSON.stringify(body.others ?? "") : ""', expect: "only the cells that were asked about go to the model" },
];

runMutations({ name: "sheets-stage", gate: "scripts/tests/sheets-stage.test.mjs", targets: [MOVE, SAYS, EXTRAS, SIDE, PAGE, BOOK, OPEN, ONE, BUILD], mutants: MUTANTS });
