/*
 * WHAT CAN BE MADE CAN BE DELETED (2027-01-02), and the page that a gate reads is one that somebody opens.
 *
 * Run: node scripts/tests/stuff-remove.test.mjs
 *
 * Until this day a site could be made and never deleted, a whiteboard, a sheet and an analysis the same, and a site that the
 * safety review held said so and offered nothing: the screens that had those presses had been replaced, and the gates went on
 * reading the old files, which no page opens any more. So: every kind of My Stuff has a road and the road answers, every
 * tool's list deletes, and a component that no page reaches is on a list of its own that only gets shorter.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const code = (p) => stripComments(readFileSync(p, "utf8"));
const walk = (dir) => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(n) && !/\.d\.ts$/.test(n) ? [p] : []; });

console.log("\n== 1. every kind, by its own road ==");
const { ROADS } = await loadTs("src/lib/my-stuff/remove.ts");
const union = `${code("src/lib/my-stuff/sources.ts").match(/export type MyStuffKind =([\s\S]*?);/)[1]} ${code("src/lib/library/sources.ts").match(/export type LibraryKind =([\s\S]*?);/)?.[1] ?? ""}`, kinds = [...new Set([...union.matchAll(/"([a-z]+)"/g)].map((m) => m[1]))];
check(`every kind has a road (${kinds.length})`, kinds.length >= 24 && kinds.every((k) => k in ROADS), kinds.filter((k) => !(k in ROADS)));
const ID = "00000000-0000-4000-8000-000000000001", routes = Object.entries(ROADS).flatMap(([kind, road]) => (road.route ? [[kind, `src/app${road.route(ID).replace(ID, "[id]")}/route.ts`]] : []));
check("every route on it is there and answers DELETE", routes.length >= 15 && routes.every(([, p]) => existsSync(p) && /export async function DELETE/.test(code(p))), routes.filter(([, p]) => !existsSync(p) || !/export async function DELETE/.test(code(p))));
const sql = readdirSync("supabase/migrations").map((f) => readFileSync(join("supabase/migrations", f), "utf8")).join("\n"), tables = Object.values(ROADS).flatMap((r) => (r.table ? [r.table] : []));
// Written for one table, or for a list of them in one loop (the first schema's `unnest(array[...])`).
const loops = [...sql.matchAll(/unnest\(array\[([\s\S]*?)\]\)[\s\S]*?\$\$;/g)].filter((m) => /for delete/i.test(m[0])).map((m) => m[1]);
const mayDelete = (t) => new RegExp(`create policy "?[a-z_]+"?\\s+on public\\.${t}\\s+for delete`, "i").test(sql) || loops.some((l) => l.includes(`'${t}'`));
check("every table on it lets its owner delete a row, and no migration took that back", tables.length >= 6 && tables.every((t) => mayDelete(t) && !new RegExp(`revoke[^;]*delete[^;]* on public\\.${t} from[^;]*authenticated`, "i").test(sql)), tables.filter((t) => !mayDelete(t)));
const press = code("src/components/my-stuff/stuff-delete.tsx"), details = code("src/components/my-stuff/my-stuff-details.tsx"), stage = code("src/components/my-stuff/stuff-stage.tsx");
check("asked once more before it, and out of the list only when it is gone", /if \(!asking\) return <button/.test(press) && /t\("sure", \{ title \}\)/.test(press) && /if \(gone\) \{ setAsking\(false\); onDeleted\(\); \} else setFailed\(true\);/.test(press) && /\.select\("id"\)/.test(press));
check("on My Stuff as everybody has it, and on the approved one", /<StuffDelete /.test(details) && /<StuffDelete /.test(stage));
const doc = code("src/app/api/documents/[id]/route.ts"), gone = doc.slice(doc.indexOf("export async function DELETE"));
check("with a document go its versions and its own pictures", /from\("work_versions"\)\.delete\(\)/.test(gone) && /b\.path\.startsWith\(`\$\{user\.id\}\/`\)/.test(gone) && /storage\.from\(CREATE_ATTACHMENT_BUCKET\)\.remove\(pictures\)/.test(gone));

console.log("\n== 2. every tool's own list ==");
const components = walk("src/components"), lists = components.flatMap((p) => [...code(p).matchAll(/<ShellHistoryColumn\b[\s\S]*?\/>/g)].map((m) => [p, m[0]])).filter(([p]) => !p.endsWith("shell-history-column.tsx"));
// My Stuff's are its own conversations, which carry no work: what is deleted there is the thing, above.
const without = lists.filter(([p, use]) => !/onDelete=/.test(use) && !p.startsWith("src/components/my-stuff/"));
check(`deletes what it lists (${lists.length})`, lists.length >= 20 && without.length === 0, without.map(([p]) => p));
check("and for everybody, not behind a new screen's switch", lists.every(([, use]) => !/onDelete=\{\s*\w+ \?/.test(use)), lists.filter(([, use]) => /onDelete=\{\s*\w+ \?/.test(use)).map(([p]) => p));
const column = code("src/components/shell/shell-history-column.tsx"), trash = column.slice(column.indexOf('data-testid="shell-history-delete"'), column.indexOf("<Trash2", column.indexOf('data-testid="shell-history-delete"')));
check("a finger has no hover: on a phone the button is seen, and is as big as one", /\bh-11 w-11\b/.test(trash) && /\[@media\(hover:hover\)\]:opacity-0/.test(trash) && !/(?<![:\]])\bopacity-0/.test(trash.replace(/\[@media\(hover:hover\)\]:opacity-0/g, "")), trash.slice(0, 300));
const site = code("src/components/website-builder/website-shell.tsx"), held = code("src/components/website-builder/flagged-site.tsx");
check("before a site goes, what goes with it is said", /deleteQuestion=\{\(title\) => tShell\("site\.deleteQuestion", \{ title \}\)\}/.test(site) && /deleteQuestion\?\.\(title\) \?\? t\("deleteConfirm"/.test(column));
check("a site that the review held can be made again from where it is opened", /current\.status === "flagged" \? <FlaggedSite /.test(site) && /\/regenerate`, \{ method: "POST" \}/.test(held) && /onStarted\(\);/.test(held));

console.log("\n== 3. a component that no page opens ==");
/** Reached by nothing since the screen that had it was replaced. A gate that reads one of these holds a page that nobody sees. NOTHING IS ADDED HERE: delete the file, or mount it. */
const LEFT_BEHIND = {
  "src/components/website-builder/website-builder-workspace.tsx": "the Site page before the shared shell (components/website-builder/website-shell.tsx)",
  "src/components/files/files-workspace.tsx": "Files before it became a half of Analyze (components/analyze/analyze-shell.tsx)",
  "src/components/flows/flow-shell.tsx": "a flow before it was written inside a project (components/projects/project-flow-field.tsx)",
  "src/components/overview/quick-start-modal.tsx": "the first home's own form",
  "src/components/ui/file-picker.tsx": "used only by the first of these",
};
const all = walk("src"), set = new Set(all), ends = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];
const to = (spec, file) => { const base = spec.startsWith("@/") ? join("src", spec.slice(2)) : spec.startsWith(".") ? normalize(join(dirname(file), spec)) : null; return base && ends.map((e) => base + e).find((p) => set.has(p)); };
const uses = new Map(all.map((p) => [p, [...code(p).matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map((m) => to(m[1], p)).filter(Boolean)]));
const seen = new Set(all.filter((p) => p.startsWith("src/app/") || /^src\/(?:proxy|middleware|instrumentation[^/]*)\.ts$/.test(p))), next = [...seen];
while (next.length) for (const p of uses.get(next.pop())) if (!seen.has(p)) { seen.add(p); next.push(p); }
const unseen = components.filter((p) => !seen.has(p));
check(`none but the ones that are written here (${unseen.length} of ${components.length})`, components.length > 300 && unseen.every((p) => p in LEFT_BEHIND), unseen.filter((p) => !(p in LEFT_BEHIND)));
check("and each of those is still there, and still opened by nothing", Object.keys(LEFT_BEHIND).every((p) => unseen.includes(p)), Object.keys(LEFT_BEHIND).filter((p) => !unseen.includes(p)));
process.exit(end() > 0 ? 1 : 0);
