// Mutation test for stuff-remove.test.mjs: each mutant leaves somebody with work of theirs that they cannot delete, or deletes less than it says.
//
// Run: node scripts/tests/stuff-remove.mutation.mjs
import { runMutations } from "./lib/mutation-runner.mjs";

const ROADS = "src/lib/my-stuff/remove.ts", PRESS = "src/components/my-stuff/stuff-delete.tsx", DETAILS = "src/components/my-stuff/my-stuff-details.tsx", DOC = "src/app/api/documents/[id]/route.ts", SITE = "src/components/website-builder/website-shell.tsx", HELD = "src/components/website-builder/flagged-site.tsx", COLUMN = "src/components/shell/shell-history-column.tsx", LIST = "src/components/documents/documents-shell.tsx";
const MUTANTS = [
  { name: "a board goes to a road that is not there", file: ROADS, from: 'whiteboard: at("canvases")', to: 'whiteboard: at("boards")', expect: "every route on it is there" },
  { name: "a kind with no road", file: ROADS, from: '  games: at("games"),\n', to: "", expect: "every kind has a road" },
  { name: "a table that nobody may delete from", file: ROADS, from: 'analysis: { table: "data_analyses" }', to: 'analysis: { table: "credit_ledger" }', expect: "every table on it lets its owner" },
  { name: "deleted at the first press", file: PRESS, from: "if (!asking) return <button", to: "if (!asking && false) return <button", expect: "asked once more before it" },
  { name: "out of the list whatever came of it", file: PRESS, from: "if (gone) { setAsking(false); onDeleted(); } else setFailed(true);", to: "setAsking(false); onDeleted();", expect: "out of the list only when it is gone" },
  { name: "only on the approved screen", file: DETAILS, from: '        <StuffDelete key={item.key} item={item} title={item.title || t("browse.untitled")} onDeleted={onDeleted} />\n', to: "", expect: "on My Stuff as everybody has it" },
  { name: "the versions stay", file: DOC, from: 'await supabase.from("work_versions").delete()', to: 'await supabase.from("work_versions").select("id")', expect: "with a document go its versions" },
  { name: "anybody's picture by its name", file: DOC, from: 'b.kind === "image" && b.path.startsWith(`${user.id}/`)', to: 'b.kind === "image"', expect: "with a document go its versions and its own" },
  { name: "sites stay for ever", file: SITE, from: "            onDelete={removeSite}\n", to: "", expect: "deletes what it lists" },
  { name: "documents only behind a switch", file: LIST, from: "onDelete={removeDocument}", to: "onDelete={stage ? removeDocument : undefined}", expect: "for everybody, not behind" },
  { name: "nobody sees the button on a phone", file: COLUMN, from: "disabled:opacity-40 [@media(hover:hover)]:h-9 [@media(hover:hover)]:w-9 [@media(hover:hover)]:opacity-0", to: "disabled:opacity-40 opacity-0", expect: "a finger has no hover" },
  { name: "the public address goes unsaid", file: SITE, from: '            deleteQuestion={(title) => tShell("site.deleteQuestion", { title })}\n', to: "", expect: "what goes with it is said" },
  { name: "a held site has no way on", file: HELD, from: "      onStarted();\n", to: "", expect: "can be made again from where it is opened" },
];

runMutations({ name: "stuff-remove", gate: "scripts/tests/stuff-remove.test.mjs", targets: [ROADS, PRESS, DETAILS, DOC, SITE, HELD, COLUMN, LIST], mutants: MUTANTS });
