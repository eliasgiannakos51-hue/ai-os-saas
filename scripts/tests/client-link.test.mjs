/*
 * A LINK FOR THE CUSTOMER (docs/MASTER.md, Part 18 §5.9; the switch "client-link").
 *
 * Run: node scripts/tests/client-link.test.mjs
 *
 * The page itself, its comments and its approval are walked in scripts/tests/client-link.prodtest.mjs,
 * and who may read and write the two tables in scripts/tests/client-link.dbtest.mjs. Here: what a
 * stranger may write, what a stranger may see, and that a comment does nothing by itself.
 */
import { existsSync, readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const R = await loadTs("src/lib/client-link/rules.ts");
const code = (p) => stripComments(readFileSync(p, "utf8"));
const sql = readFileSync("supabase/migrations/20270110000000_client_links.sql", "utf8"), later = readFileSync("supabase/migrations/20270114000000_view_links.sql", "utf8");

console.log("\n== 1. what a stranger may write ==");
const said = (o, parts = ["0", "4"]) => R.readComment({ author: "Ελένη", body: "Πιο φθηνό", part: "", ...o }, parts);
check("a name and words", JSON.stringify(said({})) === '{"ok":true,"author":"Ελένη","body":"Πιο φθηνό","part":""}');
check("no name, no words, each said by its own", said({ author: "  " }).code === "no_name" && said({ body: "\n\n" }).code === "no_words" && said({ author: 5 }).code === "no_name");
check("only on a part that is there", said({ part: "4" }).ok && said({ part: "5" }).code === "bad_part" && said({ part: "../x" }).code === "bad_part");
check("what would not be seen is taken out, what is seen stays", R.plain("Γειά\u202e σου\u200b\u0007!\u{e0041}", 50) === "Γειά σου!" && R.plain("α\r\nβ\n\n\n\nγ", 50) === "α\nβ\n\nγ" && R.plain("<b>x</b> & «ψ»", 50) === "<b>x</b> & «ψ»");
check("a name is one line", said({ author: "Ελένη\nΔιαχειριστής" }).author === "Ελένη Διαχειριστής");
check("it has an end", said({ body: "α".repeat(5000) }).body.length === R.MOST_COMMENT && said({ author: "β".repeat(500) }).author.length === R.MOST_NAME);
check("the ends are the database's too", sql.includes(`length(body) between 1 and ${R.MOST_COMMENT})`) && sql.includes(`length(author) between 1 and ${R.MOST_NAME})`) && sql.includes(`length(approved_by) <= ${R.MOST_NAME})`));
check("the kinds are the database's", R.CLIENT_KINDS.every((k) => later.includes(`'${k}'`)) && /\n {2}check \(kind in \(([^)]*)\)/.exec(later)[1].split(",").length === R.CLIENT_KINDS.length);
check("a picture's place is never a path", ["0", "12", "linkedin", "logo"].every((p) => R.PART_KEY.test(p)) && ["../a", "a/b", "a.png", "%2e", "A"].every((p) => !R.PART_KEY.test(p)));
const C = (id, part, done) => ({ id, part, partName: "", author: "a", body: "b", done, at: "" });
check("each under its part, and only what is open waits", R.commentsOf([C("1", "0", false), C("2", "", true)], "0").map((c) => c.id).join() === "1" && R.openOnes([C("1", "0", false), C("2", "", true)]) === 1);

console.log("\n== 2. the address ==");
const store = code("src/lib/client-link/store.ts"), open = code("src/app/api/client-links/public/route.ts"), page = code("src/app/c/[token]/page.tsx"), picture = code("src/app/c/[token]/picture/route.ts"), owner = code("src/app/api/client-links/route.ts"), marks = code("src/app/api/client-links/comments/route.ts");
check("thirty-two characters by chance, as the database asks", /randomBytes\(24\)\.toString\("base64url"\)/.test(store) && sql.includes("token ~ '^[A-Za-z0-9_-]{32}$'") && R.LINK_TOKEN.test(Buffer.alloc(24, 250).toString("base64url")) && !R.LINK_TOKEN.test("short"));
check("the switch of its owner is asked every time, and what was taken back answers like what never was", /isFeatureOn\(isViewOnly\(kind\) \? "view-link" : "client-link", user\)/.test(store) && /return owner\?\.user && \(await linkIsOpen\(data\.kind as ClientKind, owner\.user\)\) \? \{ link: data as LinkRow, owner: owner\.user \} : null;/.test(store) && /if \(!data\) return null;/.test(store));
check("everything a link names is read with its owner's own number", /from\(TABLE\[link\.kind\]\)\.select\(COLUMNS\[link\.kind\]\)\.eq\("id", link\.item_id\)\.eq\("user_id", link\.user_id\)/.test(store) && (store.match(/await rowOf\(admin, link\)/g) ?? []).length === 2);
check("no search engine keeps it, and no other site is told where from", /robots: \{ index: false, follow: false \}/.test(page) && /referrer: "no-referrer"/.test(page) && /"X-Robots-Tag": "noindex"/.test(picture));

console.log("\n== 3. what is only its owner's ==");
check("no notes, no words a picture was asked with, no other column", /notes: "", imageQuery: null/.test(store) && /document: "title, content", slides: "slides", posts: "posts", image: "variants"/.test(store));
check("a picture's own path is never in the page", /replace\(\/<img data-file="\[\^"\]\*" src="\[\^"\]\*"\/g/.test(store) && /= \(part\) => pictureAt\(link\.token, part\)\): Promise<SharedItem/.test(store) && /path: at\(String\(i\)\)/.test(store) && /src: at\(String\(v\.index\)\)/.test(store) && !/createSignedUrl/.test(store));
check("the page is given no row and no number of the account", !/user_id|owner/.test(page) && /kind=\{link\.kind\}/.test(page) && !/link=\{/.test(page));
check("a picture comes only from its owner's folder", /if \(!path\.startsWith\(`\$\{link\.user_id\}\/`\) \|\| path\.includes\("\.\."\)\) return null;/.test(store) && /!set\.image\.path\.startsWith\(`\$\{link\.user_id\}\/`\)\) return null;/.test(store));

console.log("\n== 4. a comment does nothing by itself ==");
check("no model and no charge where a stranger writes", ![open, picture, page].some((c) => /runCompletion|chargedStep|reserveCredits|anthropic/i.test(c)));
check("its limits: a place, a link, a link for good", /scope: "client_comment_ip"/.test(open) && /scope: "client_comment_link", identifier: link\.id/.test(open) && /\.length >= MOST_COMMENTS\) return no\("full", 409\)/.test(open) && /content-length"\) \?\? 0\) > 8_000/.test(open));
check("an approval is of what was on the screen", /const mark = markOf\(item\);\s*if \(body\.mark !== mark\) return no\("changed", 409\);/.test(open) && /link\.approved_mark === markOf\(item\)/.test(store));
check("nobody writes the tables but the server", /revoke all on public\.client_links from anon, authenticated;/.test(sql) && /revoke all on public\.client_comments from anon, authenticated;/.test(sql) && !/for (insert|update|delete|all)/i.test(sql));
check("the owner ticks and removes their own, and rewrites nobody's words", /\.eq\("id", id\)\.eq\("user_id", user\.id\)/.test(marks) && !/body:|author:/.test(marks.replace(/body\?\./g, "")) && /delete\(\)\.eq\("user_id", a\.userId\)\.eq\("kind", a\.kind\)\.eq\("item_id", a\.id\)/.test(owner));
const menu = code("src/components/client-link/client-link-menu.tsx");
check("a change starts from a press, with the words whole in front of who presses and its price on it", /onClick=\{\(\) => void use\(c\)\}/.test(menu) && /whitespace-pre-line break-words \$\{c\.done/.test(menu) && !/line-clamp|truncate/.test(menu) && /tEstimate\("approx", \{ count: credits \}\)/.test(menu) && (menu.match(/onUse\?\.\(/g) ?? []).length === 1);
check("it is ticked only when the change was made", /if \(await onUse\?\.\(c\)\) await ask\("\/api\/client-links\/comments", "PATCH"/.test(menu));

const homes = [...code("src/lib/client-link/rules.ts").matchAll(/(document|slides|posts|image|chat|dashboard|sheet): "\/dashboard\/([a-z-]+)\?(?:record|c)="/g)];
check("the bell opens the tool it is about, and each is a page that exists", /const t = .*url = `\$\{CLIENT_HOME\[link\.kind\]\}\$\{link\.item_id\}`/.test(open) && homes.length >= 4 && homes.length === R.CLIENT_KINDS.length && homes.every((m) => existsSync(`src/app/dashboard/${m[2]}/page.tsx`)), homes.map((m) => m[2]));

console.log("\n== 5. in the four tools ==");
for (const [file, kind, at] of [["src/components/documents/documents-shell.tsx", "document", "sectionsOf(open.blocks)"], ["src/components/presentations/presentations-shell.tsx", "slides", "Number(c.part)"], ["src/components/posts/posts-shell.tsx", "posts", "p.platform === c.part"], ["src/components/images/image-stage.tsx", "image", "String(v.index) === c.part"]]) {
  const c = code(file), line = c.split("\n").find((l) => l.includes("<ClientLinkMenu")) ?? "";
  check(`${kind}: behind the switch, and the change goes to the part the comment is about`, line.includes(`kind="${kind}"`) && /^\s*\{client && /.test(line) && line.includes(at) && /onUse=\{\(c\) => change\(/.test(line), line.trim().slice(0, 300));
  check(`${kind}: what is typed is saved before a customer opens it`, kind === "image" || /before=\{(stage \? saveNow : undefined|saveNow)\}/.test(line));
}
for (const p of ["documents", "presentations", "posts", "images"]) check(`${p}: the page asks the switch`, /client=\{await isFeatureOn\("client-link", user\)\}/.test(code(`src/app/dashboard/${p}/page.tsx`)));
process.exit(end() > 0 ? 1 : 0);
