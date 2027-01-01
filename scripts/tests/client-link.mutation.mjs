/*
 * Mutation tests for client-link.test.mjs.
 *
 * Run: node scripts/tests/client-link.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const RULES = "src/lib/client-link/rules.ts", STORE = "src/lib/client-link/store.ts", OPEN = "src/app/api/client-links/public/route.ts", OWNER = "src/app/api/client-links/route.ts", MARKS = "src/app/api/client-links/comments/route.ts", PAGE = "src/app/c/[token]/page.tsx", MENU = "src/components/client-link/client-link-menu.tsx", DOC = "src/components/documents/documents-shell.tsx", SLIDES = "src/components/presentations/presentations-shell.tsx", SQL = "supabase/migrations/20270110000000_client_links.sql";
const MUTANTS = [
  { name: "a comment with no name", file: RULES, from: 'if (!author) return { ok: false, code: "no_name" };', to: "", expect: "no name, no words" },
  { name: "a comment on a part that is not there", file: RULES, from: 'part !== "" && !parts.includes(part)', to: "false", expect: "only on a part that is there" },
  { name: "letters that turn the line round stay", file: RULES, from: "\\u202a-\\u202e", to: "", expect: "what would not be seen is taken out" },
  { name: "a name of two lines", file: RULES, from: 'plain(raw.author, MOST_NAME).replace(/\\n/g, " ")', to: "plain(raw.author, MOST_NAME)", expect: "a name is one line" },
  { name: "the database takes a longer comment than the page", file: RULES, from: "MOST_COMMENT = 1_000", to: "MOST_COMMENT = 2_000", expect: "the ends are the database's too" },
  { name: "a picture asked by a path", file: RULES, from: "/^[a-z0-9]{0,40}$/", to: "/^[a-z0-9./]{0,40}$/", expect: "a picture's place is never a path" },
  { name: "a done comment still waits", file: RULES, from: "all.filter((c) => !c.done).length", to: "all.length", expect: "only what is open waits" },
  { name: "a shorter address", file: STORE, from: "randomBytes(24)", to: "randomBytes(6)", expect: "thirty-two characters by chance" },
  { name: "the link outlives the switch", file: STORE, from: '(await linkIsOpen(data.kind as ClientKind, owner.user))', to: "true", expect: "the switch of its owner is asked every time" },
  { name: "a link that reads anybody's work", file: STORE, from: '.eq("id", link.item_id).eq("user_id", link.user_id)', to: '.eq("id", link.item_id)', expect: "everything a link names is read with its owner's own number" },
  { name: "the page is found by a search engine", file: PAGE, from: "index: false, follow: false", to: "index: true, follow: true", expect: "no search engine keeps it" },
  { name: "the notes of a slide are shown", file: STORE, from: 'notes: "", ', to: "", expect: "no notes" },
  { name: "what a picture was asked with is read", file: STORE, from: 'image: "variants"', to: 'image: "prompt, variants"', expect: "no notes" },
  { name: "a slide's picture by its own path", file: STORE, from: "path: pictureAt(link.token, String(i))", to: "path: s.image.path", expect: "a picture's own path is never in the page" },
  { name: "the whole row goes to the page", file: PAGE, from: "kind={link.kind}", to: "kind={link.kind} link={link}", expect: "the page is given no row" },
  { name: "a picture from another folder", file: STORE, from: 'if (!path.startsWith(`${link.user_id}/`) || path.includes("..")) return null;', to: "", expect: "a picture comes only from its owner's folder" },
  { name: "no limit for a place", file: OPEN, from: '"client_comment_ip"', to: '"x"', expect: "its limits" },
  { name: "a link that fills for ever", file: OPEN, from: ".length >= MOST_COMMENTS", to: ".length >= Infinity", expect: "its limits" },
  { name: "an approval of something else", file: OPEN, from: 'if (body.mark !== mark) return no("changed", 409);', to: "", expect: "an approval is of what was on the screen" },
  { name: "an approval that outlives a change", file: STORE, from: " && link.approved_mark === markOf(item)", to: "", expect: "an approval is of what was on the screen" },
  { name: "an account writes the comments itself", file: SQL, from: "revoke all on public.client_comments from anon, authenticated;", to: "", expect: "nobody writes the tables but the server" },
  { name: "anybody ticks a comment", file: MARKS, from: '.eq("id", id).eq("user_id", user.id)', to: '.eq("id", id)', expect: "the owner ticks and removes their own" },
  { name: "every link of the account goes", file: OWNER, from: '.delete().eq("user_id", a.userId).eq("kind", a.kind).eq("item_id", a.id)', to: '.delete().eq("user_id", a.userId)', expect: "the owner ticks and removes their own" },
  { name: "the bell opens a page that is not there", file: RULES, from: "/dashboard/images?record=", to: "/dashboard/create/image?record=", expect: "the bell opens the tool it is about" },
  { name: "a comment is cut where its owner reads it", file: MENU, from: "whitespace-pre-line break-words ${c.done", to: "line-clamp-2 break-words ${c.done", expect: "a change starts from a press" },
  { name: "ticked though nothing changed", file: MENU, from: "if (await onUse?.(c)) await ask", to: "await onUse?.(c); await ask", expect: "it is ticked only when the change was made" },
  { name: "the whole document is rewritten for one part", file: DOC, from: "sectionsOf(open.blocks).find(", to: "[].find(", expect: "document: behind the switch" },
  { name: "drawn with the switch closed", file: SLIDES, from: "{client && open.id && <ClientLinkMenu", to: "{open.id && <ClientLinkMenu", expect: "slides: behind the switch" },
];

runMutations({ name: "client-link", gate: "scripts/tests/client-link.test.mjs", targets: [RULES, STORE, OPEN, OWNER, MARKS, PAGE, MENU, DOC, SLIDES, SQL], mutants: MUTANTS });
