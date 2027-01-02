/*
 * Mutation tests for board-out.test.mjs.
 *
 * Run: node scripts/tests/board-out.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const OUT = "src/lib/whiteboard/out.ts", ROUTE = "src/app/api/whiteboard/slides/route.ts", SHELL = "src/components/whiteboard/whiteboard-shell.tsx", PAGE = "src/app/dashboard/whiteboard/page.tsx";
const MUTANTS = [
  { name: "the steps in the order of the page", file: OUT, from: "if (inRow || asks) slides.push(...spread(name, all.map(", to: "if (inRow || asks) slides.push(...spread(name, [...all].sort((a, b) => b.y - a.y).map(", expect: "boxes in a row are numbered steps" },
  { name: "the answers are not said", file: OUT, from: "`${n.said ? `${n.said}: ` : \"\"}${n.to.text}`", to: "n.to.text", expect: "a question among the steps" },
  { name: "a tree is a row", file: OUT, from: "if (inRow || asks)", to: "if (true)", expect: "a box with boxes under it" },
  { name: "what stands alone is lost", file: OUT, from: "  slides.push(...spread(title, loose.map((b) => b.text)));\n", to: "", expect: "what is joined to nothing is a list" },
  { name: "round and round", file: OUT, from: "for (const root of [...joined.filter((b) => !into.has(b.id)), ...joined])", to: "for (const root of joined.filter((b) => !into.has(b.id)))", expect: "boxes that go round end" },
  { name: "an empty line", file: OUT, from: 'i.kind !== "arrow" && i.text.trim() !== ""', to: 'i.kind !== "arrow"', expect: "an empty one is not a line" },
  { name: "what does not fit is not said", file: OUT, from: "left: Math.max(0, whole.length - MAX_SLIDES)", to: "left: 0", expect: "what does not fit is counted" },
  { name: "always lying down", file: OUT, from: "width >= height ? [841.89, 595.28] : [595.28, 841.89]", to: "[841.89, 595.28]", expect: "lying or standing" },
  { name: "the title in Latin letters only", file: OUT, from: 'c.charCodeAt(i).toString(16).padStart(4, "0")', to: '(c.charCodeAt(i) & 255).toString(16).padStart(4, "0")', expect: "its title is the board's" },
  { name: "stretched over the page", file: OUT, from: "h = height * scale, n =", to: "h = ph - margin * 2, n =", expect: "not stretched" },
  { name: "the parts are elsewhere", file: OUT, from: "at[no] = size; put(", to: "at[no] = size + 1; put(", expect: "every part is where the file says" },
  { name: "printed as the screen is", file: SHELL, from: "const c = await picture(true), jpeg", to: "const c = await picture(false), jpeg", expect: "dark on white" },
  { name: "anybody's board", file: ROUTE, from: '.eq("id", body.id).eq("user_id", user.id)', to: '.eq("id", body.id)', expect: "the person's own board" },
  { name: "the last change is left behind", file: SHELL, from: "const id = await saveNow();\n    const d = id", to: "const id = savedIdRef.current;\n    const d = id", expect: "stored before it is sent" },
  { name: "a step back of the words is a step to nowhere", file: SHELL, from: "    writing.current ??= board;\n", to: "", expect: "the words typed on a thing are one step back" },
  { name: "a press alone is a step", file: SHELL, from: 'd?.kind === "move" && d.moved && board && d.from', to: 'd?.kind === "move" && board && d.from', expect: "one that was only pressed is none" },
  { name: "a pinch moves a box", file: SHELL, from: "{ setBoard(team ? team.now() : drag.current.from); }", to: "{ }", expect: "leave no box moved" },
  { name: "opened at the list", file: PAGE, from: "openId={readRequestedId((await props.searchParams).record)} ", to: "", expect: "opens at its own address" },
  { name: "for everybody", file: PAGE, from: 'out={await isFeatureOn("board-out", user)}', to: "out", expect: "behind its switch" },
];

runMutations({ name: "board-out", gate: "scripts/tests/board-out.test.mjs", targets: [OUT, ROUTE, SHELL, PAGE], mutants: MUTANTS });
