#!/usr/bin/env node
/*
 * CAN THE GATE OF MY STUFF'S AND PROJECTS' SCREENS SEE SOMEBODY ELSE'S THING, OR WORDS THAT WENT TO THE WRONG FIELD?
 *
 * Run: node scripts/tests/stuff-stage.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const LOOK = "src/lib/my-stuff/preview.ts";
const LOAD = "src/lib/my-stuff/preview-load.ts";
const LIST = "src/lib/my-stuff/sources.ts";
const SEND = "src/lib/my-stuff/send.ts";
const DAY = "src/lib/my-stuff/when.ts";
const STAGE = "src/lib/projects/stage.ts";
const DETAIL = "src/lib/projects/load-project-detail.ts";
const ROUTE = "src/app/api/my-stuff/preview/route.ts";

const MUTANTS = [
  { name: "code is never in the list", file: LIST, from: 'columns: "id, title, operation, status, created_at"', to: 'columns: "id, title, operation, created_at"', expect: "what `keep` looks at is asked for" },
  { name: "a film is a video", file: LIST, from: 'footage("films", "/dashboard/films", ["film"])', to: 'footage("films", "/dashboard/films", ["video"])', expect: "each thing in its own tool" },
  { name: "the title of a document stands twice", file: LOOK, from: "!(i === 1 && l.text === lines[0].text)", to: "true", expect: "its title once" },
  { name: "what is not words is shown as words", file: LOOK, from: '.replace(/<(script|style)\\b[\\s\\S]*?<\\/\\1\\s*>/gi, "")', to: "", expect: "a document is its first page" },
  { name: "the second page of a sheet comes first", file: LOOK, from: "Number(a) - Number(b)", to: "Number(b) - Number(a)", expect: "the corner of its first page" },
  { name: "half a letter at the end of a line", file: LOOK, from: 'truncate(asText(v).replace(/\\s+/g, " ").trim(), most)', to: 'asText(v).replace(/\\s+/g, " ").trim().slice(0, most + 1)' , expect: "never in the middle of a letter" },
  { name: "last night is today", file: DAY, from: "(midnight(today) - midnight(at)) / 86_400_000", to: "(now - at.getTime()) / 86_400_000", expect: "by the day and not by the hours" },
  { name: "the words go to whoever opens next", file: SEND, from: "    if (sent.page !== page) return null;\n", to: "", expect: "and no other" },
  { name: "they stay and come back", file: SEND, from: "    sessionStorage.removeItem(KEY);\n", to: "", expect: "once" },
  { name: "a field is given more than it takes", file: SEND, from: '{ id: "posts", page: "/dashboard/posts", most: 2_800 }', to: '{ id: "posts", page: "/dashboard/posts", most: 3_800 }', expect: "no field is given more than it takes" },
  { name: "a thing that fits no card is lost", file: STAGE, from: '?? "other"', to: "as Card", expect: "nothing of a project is in no card" },
  { name: "changing one line loses the others", file: STAGE, from: "facts.map((f, i) => (i === at ? clean : f))", to: "[clean]", expect: "and the others stay" },
  { name: "too much is cut quietly", file: STAGE, from: "notes.length > MAX_NOTES_CHARS ? null : notes", to: "notes.slice(0, MAX_NOTES_CHARS)", expect: "nothing is lost quietly" },
  { name: "a file in a project is never seen", file: DETAIL, from: 'table === "user_files" ? "uploaded_at" : "created_at"', to: '"created_at"', expect: "a file is asked for the day it has" },
  { name: "anybody's row is read", file: LOAD, from: 'supabase.from(source.table).select(PREVIEW_COLUMNS[kind]).eq("id", id).eq("user_id", userId).maybeSingle();\n  if (error) throw error;\n  if (!data) return null;\n  const row', to: 'supabase.from(source.table).select(PREVIEW_COLUMNS[kind]).eq("id", id).maybeSingle();\n  if (error) throw error;\n  if (!data) return null;\n  const row', expect: "this person's own rows" },
  { name: "an address outside their folder is signed", file: LOAD, from: " && t.path.startsWith(`${userId}/`)", to: "", expect: "outside their own folder" },
  { name: "it answers while it is off", file: ROUTE, from: 'if (!(await isFeatureOn("stuff-stage", user)) && ', to: "if (", expect: "switched on" },
];

runMutations({ name: "stuff-stage", gate: "scripts/tests/stuff-stage.test.mjs", targets: [LOOK, LOAD, LIST, SEND, DAY, STAGE, DETAIL, ROUTE], mutants: MUTANTS });
