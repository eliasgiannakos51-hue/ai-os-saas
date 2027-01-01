#!/usr/bin/env node
/*
 * CAN THE TRANSLATE GATES SEE A FILE THAT CAME BACK BROKEN?
 * (src/lib/translate/office.ts by translate-office.test.mjs, src/lib/translate/pdf.ts by translate-pdf.test.mjs)
 *
 * Run: node scripts/tests/translate-files.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const OFFICE = "src/lib/translate/office.ts";
const PDF = "src/lib/translate/pdf.ts";
const KEEP = "src/lib/translate/keep.ts";

const OFFICE_GATE = "scripts/tests/translate-office.test.mjs";
const PDF_GATE = "scripts/tests/translate-pdf.test.mjs";
const KEEP_GATE = "scripts/tests/translate-stage.test.mjs";

const MUTANTS = [
  { gate: OFFICE_GATE, name: "marks out of order are taken as they come", file: OFFICE, from: " || Number(m[1]) !== out.length + 1", to: "", expect: "not these: <2>a</2><1>b</1>" },
  { gate: OFFICE_GATE, name: "a price is sent to be translated", file: OFFICE, from: "if (!needsWords(all)) return;", to: "if (!all.trim()) return;", expect: "a price alone, an address alone: not sent" },
  { gate: OFFICE_GATE, name: "an & goes back into the file bare", file: OFFICE, from: "text: escapeXml(value) }", to: "text: value }", expect: "an & in the words stays one" },
  { gate: PDF_GATE, name: "the cut-down font loses letters", file: PDF, from: "const font = evenOut(await doc.embedFont(bytes, { subset: true }));", to: "const font = await doc.embedFont(bytes, { subset: true });", expect: "no letter is lost in the fonts the file carries" },
  { gate: PDF_GATE, name: "the old words stay under the new ones", file: PDF, from: "  takeText(lib, doc, scanned);\n", to: "", expect: "the new words are there and the old ones are gone" },
  { gate: PDF_GATE, name: "a stretched line is read as columns", file: PDF, from: "const column = Math.max(high * 1.1, stretched ? usual * 1.7 : 0);", to: "const column = high * 1.1;", expect: "a line stretched to both edges is one line" },
  { gate: PDF_GATE, name: "the lines of a cell are not seen", file: PDF, from: ", b.bottom - floor);", to: ");", expect: "the last row's too" },
  { gate: PDF_GATE, name: "a picture is not in the way", file: PDF, from: "...pictures.filter((o) => o.x >= b.x1 - 1 || o.x1 <= b.x + 1)", to: "", expect: "the title stops before the picture beside it" },
  { gate: KEEP_GATE, name: "an answer of another length is put beside the words", file: KEEP, from: " && list.length === count", to: "", expect: "an answer of another length" },
  { gate: KEEP_GATE, name: "an empty answer is shown as one", file: KEEP, from: 'typeof t === "string" && t.trim() ? t : null', to: 'typeof t === "string" ? t : null', expect: "an answer that came empty" },
];

runMutations({ name: "translate-files", gate: OFFICE_GATE, targets: [OFFICE, PDF, KEEP], mutants: MUTANTS });
