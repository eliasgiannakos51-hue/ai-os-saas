import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFeatureOn } from "@/lib/flags/flags";
import { isPaused } from "@/lib/billing/problems";
import { htmlToBlocks, isImagePath, type PdfBlock } from "@/lib/pdf/blocks";
import { blocksToHtml, sectionsOf } from "@/lib/documents/writer";
import { parseStoredDeck, type Deck } from "@/lib/presentations/deck";
import { PLATFORMS, isPostPlatform, parseStoredPostSet, postClipboardText } from "@/lib/posts/platforms";
import { cutForPlatform, loadPostSource } from "@/lib/posts/post-image-server";
import { readPicture } from "@/lib/images/image-access";
import { logoPath } from "@/lib/images/brand-kit";
import { CREATE_ATTACHMENT_BUCKET } from "@/lib/create-attachment-image";
import { readVariants } from "@/lib/images/image-studio";
import { cleanProfile } from "@/lib/business/profile";
import { smallLogo } from "@/lib/business/card";
import type { Layer } from "@/lib/images/layers";
import type { ViewPart } from "@/lib/client-link/view";
import { LINK_TOKEN, MOST_MESSAGES, isViewOnly, type ClientKind, type Comment } from "@/lib/client-link/rules";
import { dashboardParts, sheetParts, talkParts } from "@/lib/client-link/view";
import { readContent } from "@/lib/canvases/saved";

/**
 * THE CUSTOMER'S PAGE, READ BY ITS ADDRESS (src/app/c/[token]/page.tsx). There is no session here:
 * the token is looked up first, and what it names is read only together with its owner's own number
 * (`user_id`), so a link can never reach another account's work. It answers only while the switch
 * "client-link" is open to that owner, asked on every request.
 *
 * NOTHING ABOUT THE ACCOUNT IS IN WHAT COMES BACK: no email, no number, no signed address (one would
 * carry the account's number). Pictures come through the page's own address (./picture).
 */
type Admin = ReturnType<typeof createAdminClient>;
export type LinkRow = { id: string; user_id: string; kind: ClientKind; item_id: string; token: string; approved_at: string | null; approved_by: string; approved_mark: string; created_at: string };
export const LINK_COLUMNS = "id, user_id, kind, item_id, token, approved_at, approved_by, approved_mark, created_at";

/** Before the migration has been run there is no table, and so no link and no button. */
export const notThere = (error: { code?: string } | null): boolean => error?.code === "42P01" || error?.code === "PGRST205";
export const newToken = (): string => randomBytes(24).toString("base64url");

export type SharedPart = { key: string; name: string } & (
  | { is: "words"; html: string }
  | { is: "slide"; index: number }
  | { is: "post"; text: string; at: string | null; picture: string | null }
  | { is: "picture"; src: string; layers: Layer[] }
  | ViewPart
);
export type SharedItem = { title: string; parts: SharedPart[]; deck: Deck | null; /** There was more than one page shows. */ cut?: boolean };
export type Approval = { by: string; at: string } | null;
export type ClientPage = { link: LinkRow; item: SharedItem; comments: Comment[]; approved: Approval; brand: { name: string; logo: string | null; colours: string[] }; paused: boolean };

const COMMENT_COLUMNS = "id, part, part_name, author, body, done_at, created_at";
export const toComment = (r: Record<string, unknown>): Comment => ({ id: String(r.id), part: String(r.part ?? ""), partName: String(r.part_name ?? ""), author: String(r.author ?? ""), body: String(r.body ?? ""), done: Boolean(r.done_at), at: String(r.created_at) });
export async function commentsFor(client: Pick<Admin, "from">, linkId: string, userId: string): Promise<Comment[]> {
  const { data, error } = await client.from("client_comments").select(COMMENT_COLUMNS).eq("link_id", linkId).eq("user_id", userId).order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []).map(toComment);
}

const TABLE: Record<ClientKind, string> = { document: "user_documents", slides: "ai_presentations", posts: "generated_posts", image: "generated_images", chat: "chat_conversations", dashboard: "user_canvases", sheet: "user_sheets" };
const COLUMNS: Record<ClientKind, string> = { document: "title, content", slides: "slides", posts: "posts", image: "variants", chat: "title", dashboard: "title, kind, content", sheet: "title, books" };

/** The row a link names, and only as its owner's. Null when it is gone. */
async function rowOf(admin: Admin, link: Pick<LinkRow, "kind" | "item_id" | "user_id">): Promise<Record<string, unknown> | null> {
  const { data, error } = await admin.from(TABLE[link.kind]).select(COLUMNS[link.kind]).eq("id", link.item_id).eq("user_id", link.user_id).maybeSingle();
  if (error) throw error;
  return data as Record<string, unknown> | null;
}

const blocksOf = (row: Record<string, unknown>): PdfBlock[] => {
  const html = (row.content as { html?: unknown } | null)?.html;
  return htmlToBlocks(typeof html === "string" ? html : "");
};
const pictureAt = (token: string, part: string) => `/c/${token}/picture?part=${part}`;
/** A section's words, every character escaped (lib/documents/writer.ts). A picture's own path starts with the account's number, so here it is known by its place. */
function sectionHtml(blocks: readonly PdfBlock[], from: number, to: number, at: (part: string) => string): string {
  const section = blocks.slice(from, to + 1), places = section.flatMap((b, i) => (b.kind === "image" && isImagePath(b.path) ? [from + i] : []));
  let n = 0;
  return blocksToHtml(section).replace(/<img data-file="[^"]*" src="[^"]*"/g, () => `<img src="${at(String(places[n++]))}"`);
}

/** What was said in a talk until its link was made, and never after: what is written next is not for whoever has the address. */
async function saidIn(admin: Admin, link: LinkRow): Promise<{ role: string; content: string }[]> {
  const { data, error } = await admin.from("chat_messages").select("role, content").eq("conversation_id", link.item_id).eq("user_id", link.user_id).lte("created_at", link.created_at).order("created_at", { ascending: true }).limit(MOST_MESSAGES + 1);
  if (error) throw error;
  return (data ?? []) as { role: string; content: string }[];
}

/** The result, in the parts a customer can speak about. What was written for its owner alone (a slide's notes, the words a picture was asked with) is not in it. */
export async function itemOf(admin: Admin, link: LinkRow, at: (part: string) => string = (part) => pictureAt(link.token, part)): Promise<SharedItem | null> {
  const row = await rowOf(admin, link);
  if (!row) return null;
  if (link.kind === "chat") {
    const said = await saidIn(admin, link);
    return said.length === 0 ? null : { title: String(row.title ?? ""), deck: null, parts: talkParts(said), cut: said.length > MOST_MESSAGES };
  }
  if (link.kind === "dashboard") {
    // Worked out here, from the whole table: the numbers leave, and the rows behind them never do.
    const parts = row.kind === "dashboard" ? dashboardParts(readContent("dashboard", row.content)) : null;
    return parts && { title: String(row.title ?? ""), deck: null, parts };
  }
  if (link.kind === "sheet") {
    const book = sheetParts(row.books);
    return book && { title: book.title || String(row.title ?? ""), deck: null, parts: book.parts };
  }
  if (link.kind === "document") {
    const blocks = blocksOf(row);
    return { title: String(row.title ?? ""), deck: null, parts: sectionsOf(blocks).map((s): SharedPart => ({ key: String(s.from), name: s.name, is: "words", html: sectionHtml(blocks, s.from, s.to, at) })) };
  }
  if (link.kind === "slides") {
    const deck = parseStoredDeck(row.slides);
    if (!deck) return null;
    const slides = deck.slides.map((s, i) => ({ ...s, notes: "", imageQuery: null, image: s.image?.kind === "own" ? { ...s.image, path: at(String(i)) } : s.image }));
    return { title: deck.title, deck: { ...deck, slides }, parts: slides.map((s, i): SharedPart => ({ key: String(i), name: s.title, is: "slide", index: i })) };
  }
  if (link.kind === "posts") {
    const set = parseStoredPostSet(row.posts);
    return set && { title: "", deck: null, parts: set.posts.map((p): SharedPart => ({ key: p.platform, name: PLATFORMS[p.platform].label, is: "post", text: postClipboardText(p), at: p.at ?? null, picture: set.image ? at(p.platform) : null })) };
  }
  return { title: "", deck: null, parts: readVariants(row.variants, link.user_id).map((v): SharedPart => ({ key: String(v.index), name: "", is: "picture", src: at(String(v.index)), layers: v.layers ?? [] })) };
}

/** What the result is now, as a mark. An approval is of what was seen: after a change it is asked for again. */
export const markOf = (item: SharedItem): string => createHash("sha256").update(JSON.stringify([item.title, item.parts, item.deck])).digest("hex");
export const approvalOf = (link: LinkRow, item: SharedItem | null): Approval => (link.approved_at && item && link.approved_mark === markOf(item) ? { by: link.approved_by, at: link.approved_at } : null);

/** One picture of the page, and only one that the result itself has: a part, never a path. */
export async function pictureOf(admin: Admin, link: LinkRow, part: string): Promise<{ data: Buffer; mime: string } | null> {
  const row = await rowOf(admin, link);
  if (!row) return null;
  const own = async (path: string) => {
    if (!path.startsWith(`${link.user_id}/`) || path.includes("..")) return null;
    const { data } = await admin.storage.from(CREATE_ATTACHMENT_BUCKET).download(path);
    return data && /^image\/(png|jpeg|webp|gif)$/.test(data.type) ? { data: Buffer.from(await data.arrayBuffer()), mime: data.type } : null;
  };
  if (link.kind === "document") {
    const block = blocksOf(row)[Number(part)];
    return block?.kind === "image" ? own(block.path) : null;
  }
  if (link.kind === "slides") {
    const image = parseStoredDeck(row.slides)?.slides[Number(part)]?.image;
    return image?.kind === "own" ? own(image.path) : null;
  }
  if (link.kind === "posts") {
    const set = parseStoredPostSet(row.posts);
    if (!set?.image || !isPostPlatform(part) || !set.posts.some((p) => p.platform === part)) return null;
    if (set.image.kind === "own" && !set.image.path.startsWith(`${link.user_id}/`)) return null;
    const source = await loadPostSource(admin as unknown as SupabaseClient, set.image, part);
    return source && { data: await cutForPlatform(source, part), mime: "image/jpeg" };
  }
  if (link.kind !== "image") return null;
  if (part === "logo") return readPicture(logoPath(link.user_id));
  const variant = readVariants(row.variants, link.user_id).find((v) => String(v.index) === part);
  return variant ? readPicture(variant.path) : null;
}

/** Whose page it is, as the business calls itself (/dashboard/my-business), and nothing when it has not. */
async function brandOf(admin: Admin, owner: User): Promise<ClientPage["brand"]> {
  const none = { name: "", logo: null, colours: [] };
  if (!(await isFeatureOn("business-profile", owner))) return none;
  const { data, error } = await admin.from("business_profiles").select("profile").eq("user_id", owner.id).maybeSingle();
  if (error || !data) return none;
  const { name, colours } = cleanProfile(data.profile);
  return { name, colours, logo: await smallLogo(owner.id).catch(() => null) };
}

/** Each of the two has its own switch: what a customer comments on, and what is only seen. */
export const linkIsOpen = (kind: ClientKind, user: Parameters<typeof isFeatureOn>[1]): Promise<boolean> => isFeatureOn(isViewOnly(kind) ? "view-link" : "client-link", user);

/** The link an address names, while its owner has the switch. What was taken back and what never was answer alike: null. */
export async function linkAt(admin: Admin, token: string): Promise<{ link: LinkRow; owner: User } | null> {
  if (!LINK_TOKEN.test(token)) return null;
  const { data, error } = await admin.from("client_links").select(LINK_COLUMNS).eq("token", token).maybeSingle();
  if (notThere(error)) return null;
  if (error) throw error;
  if (!data) return null;
  const { data: owner } = await admin.auth.admin.getUserById(data.user_id);
  return owner?.user && (await linkIsOpen(data.kind as ClientKind, owner.user)) ? { link: data as LinkRow, owner: owner.user } : null;
}

export async function loadClientPage(token: string): Promise<ClientPage | null> {
  const admin = createAdminClient(), found = await linkAt(admin, token);
  if (!found) return null;
  const { link, owner } = found;
  const [item, comments, brand, paused] = await Promise.all([itemOf(admin, link), commentsFor(admin, link.id, link.user_id), brandOf(admin, owner), isPaused(admin, owner.id)]);
  return item && { link, item, comments, approved: approvalOf(link, item), brand, paused };
}
