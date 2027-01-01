/**
 * A LINK FOR THE CUSTOMER (docs/MASTER.md, Part 18 §5.9: «Κάθε αποτέλεσμα μοιράζεται ως καθαρή
 * σελίδα. Ο πελάτης γράφει σχόλια χωρίς λογαριασμό. Τα σχόλια γίνονται αλλαγές με ένα πάτημα»).
 * What the screen, the routes and the tests share. Pure.
 */
export const CLIENT_KINDS = ["document", "slides", "posts", "image", "chat", "dashboard", "sheet"] as const;
export type ClientKind = (typeof CLIENT_KINDS)[number];
/**
 * ONLY TO BE SEEN (docs/QUEUE.md PAR-20 and DB49.5; the switch "view-link"): a talk, a dashboard and a
 * sheet have nobody's approval to ask for, so their page carries no form and takes no comment.
 */
export const VIEW_ONLY = ["chat", "dashboard", "sheet"] as const;
export const isViewOnly = (kind: ClientKind): kind is (typeof VIEW_ONLY)[number] => (VIEW_ONLY as readonly string[]).includes(kind);
/** What one page shows at most, and says when there is more. */
export const MOST_MESSAGES = 300, MOST_SHEET_ROWS = 500, MOST_SHEET_COLUMNS = 40;
export const isClientKind = (v: unknown): v is ClientKind => typeof v === "string" && (CLIENT_KINDS as readonly string[]).includes(v);

/** Where each opens for its owner: what the bell and the morning note lead to. */
export const CLIENT_HOME: Record<ClientKind, string> = { document: "/dashboard/documents?record=", slides: "/dashboard/presentations?record=", posts: "/dashboard/posts?record=", image: "/dashboard/images?record=", chat: "/dashboard/chat?c=", dashboard: "/dashboard/dashboards?record=", sheet: "/dashboard/sheets?record=" };

export const LINK_TOKEN = /^[A-Za-z0-9_-]{32}$/;
export const ITEM_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A part of a result: a document's section by its first block, a slide or a picture by its number, a post by its network. */
export const PART_KEY = /^[a-z0-9]{0,40}$/;

export const MOST_NAME = 60;
export const MOST_COMMENT = 1_000;
/** What one address may ever hold. A customer with more than this to say writes an email. */
export const MOST_COMMENTS = 200;

export type Comment = { id: string; part: string; partName: string; author: string; body: string; done: boolean; at: string };

/** Written by somebody nobody knows: one plain text, with nothing in it that is not seen. */
export function plain(v: unknown, most: number): string {
  if (typeof v !== "string") return "";
  const seen = v.normalize("NFC").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, "").replace(/[\u{e0000}-\u{e007f}]/gu, "");
  return seen.replace(/\n{3,}/g, "\n\n").trim().slice(0, most).trim();
}

export type Said = { ok: true; author: string; body: string; part: string } | { ok: false; code: "no_name" | "no_words" | "bad_part" };
export function readComment(raw: { author?: unknown; body?: unknown; part?: unknown }, parts: readonly string[]): Said {
  const author = plain(raw.author, MOST_NAME).replace(/\n/g, " "), body = plain(raw.body, MOST_COMMENT), part = typeof raw.part === "string" ? raw.part : "";
  if (!author) return { ok: false, code: "no_name" };
  if (!body) return { ok: false, code: "no_words" };
  if (part !== "" && !parts.includes(part)) return { ok: false, code: "bad_part" };
  return { ok: true, author, body, part };
}

/** The comments under each part, and under none the ones about the whole. A part that is not there any more keeps what was said about it. */
export const commentsOf = (all: readonly Comment[], part: string): Comment[] => all.filter((c) => c.part === part);
export const openOnes = (all: readonly Comment[]): number => all.filter((c) => !c.done).length;
