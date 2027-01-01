import "server-only";
import { createHash } from "node:crypto";
import type { User } from "@supabase/supabase-js";
import { chargedStep } from "@/lib/billing/charged-step";
import { blockText, blocksToHtml, docEditEstimateInputChars, keepAroundSection, sectionsOf } from "@/lib/documents/writer";
import { DOCUMENT_MODEL } from "@/lib/documents/writer-prompt";
import { rewriteSection } from "@/lib/documents/write-call";
import { emailLocaleFor, emailTranslator } from "@/lib/email/email-locale";
import { createNotification } from "@/lib/notifications/store";
import { htmlToBlocks, type PdfBlock } from "@/lib/pdf/blocks";
import type { createAdminClient } from "@/lib/supabase/admin";
import { settle } from "@/lib/team/comments-store";
import { placeOf } from "@/lib/team/comments";
import { asksIonexa, instructionFrom, mayLeave, mayUse, readKept, wishOf, type Proposal } from "@/lib/team/proposal";
import { nameFor, type Named } from "@/lib/team/space-store";
import { resolveLanguage } from "@/lib/text/resolve-language";
import { keepVersion } from "@/lib/work/versions";

/** A proposal for one section of a common document, made and put in (lib/team/proposal.ts). Read and written by the server alone, after the route has asked who the person is in the team. */
type Admin = ReturnType<typeof createAdminClient>;
type Said = { id: string; part: string; part_name: string; reply_to: string | null; user_id: string; author: string; body: string; proposal: unknown; proposal_state: string | null; created_at: string };
const COLUMNS = "id, part, part_name, reply_to, user_id, author, body, proposal, proposal_state, created_at";
const markOf = (blocks: readonly PdfBlock[]): string => createHash("sha256").update(blocksToHtml(blocks)).digest("hex");

async function documentOf(admin: Admin, item: Named) {
  const { data, error } = await admin.from("user_documents").select("title, content, updated_at").eq("id", item.item_id).eq("user_id", item.shared_by).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const content = (data.content ?? {}) as { html?: unknown; locale?: unknown }, blocks = htmlToBlocks(typeof content.html === "string" ? content.html : "");
  return { title: String(data.title ?? ""), content, blocks, updatedAt: String(data.updated_at) };
}
/** Where the comment's section is now: a section is known by its name, because places move (lib/team/comments.ts placeOf). */
function sectionFor(said: Said, blocks: readonly PdfBlock[]) {
  const all = sectionsOf(blocks), at = said.part === "" ? "" : placeOf({ part: said.part, partName: said.part_name }, all.map((s) => ({ key: String(s.from), name: s.name })));
  return at === "" ? null : (all.find((s) => String(s.from) === at) ?? null);
}
async function saidIn(admin: Admin, item: Named, id: string): Promise<Said | null> {
  const { data, error } = await admin.from("team_comments").select(COLUMNS).eq("id", id).eq("item", item.id).eq("owner_id", item.owner_id).maybeSingle();
  if (error) throw error;
  return data as Said | null;
}
async function ring(to: string, key: "proposed" | "used", item: Named, who: string, body: string) {
  const t = emailTranslator(await emailLocaleFor(to));
  await createNotification({ userId: to, source: "team_comment", title: t(`teamTalk.bell.${key}`, { who, what: item.title }), body: body.slice(0, 300), url: `/dashboard/team?item=${item.id}` });
}

/** Written once for a comment, by whoever wrote that comment and on their own credits. Nothing of anybody's own memory goes in: what is written is for all of them to read. */
export async function propose(admin: Admin, user: User, item: Named, id: string, signal: AbortSignal): Promise<{ ok: true; proposal: Proposal; creditsCharged: number } | { ok: false; code: string; status: number } | { ok: false; response: Response }> {
  const no = (code: string, status: number) => ({ ok: false as const, code, status });
  const said = item.kind === "document" ? await saidIn(admin, item, id) : null;
  if (!said || said.user_id !== user.id) return no("not_found", 404);
  const wish = wishOf(said.body);
  if (!asksIonexa(said.body) || wish.length < 4) return no("nothing_asked", 400);
  if (said.proposal_state) return no("already", 409);
  const doc = await documentOf(admin, item), section = doc && sectionFor(said, doc.blocks);
  if (!doc || !section) return no("changed", 409);
  const first = said.reply_to ?? said.id, { data, error } = await admin.from("team_comments").select(COLUMNS).eq("owner_id", item.owner_id).eq("item", item.id).order("created_at", { ascending: true }).limit(300);
  if (error) throw error;
  const before = ((data ?? []) as Said[]).filter((c) => c.id !== said.id && (c.id === first || c.reply_to === first) && c.created_at <= said.created_at);
  const earlier = before.filter((c) => c.proposal_state && c.proposal_state !== "used").map((c) => readKept(c.proposal)).filter((p) => p !== null).at(-1);
  const instruction = instructionFrom(wish, before, earlier ? htmlToBlocks(earlier.html).map(blockText).join(" ") : "");
  const locale = typeof doc.content.locale === "string" && doc.content.locale ? doc.content.locale : resolveLanguage(doc.blocks.map(blockText).join(" "), "en");
  const step = await chargedStep({
    user, action: "documentEdit", feature: "document_edit", model: DOCUMENT_MODEL, route: "/api/team/comments/proposal",
    inputChars: docEditEstimateInputChars(doc.blocks, instruction.length), fingerprint: JSON.stringify([said.id, instruction]), metadata: { teamItem: item.id, comment: said.id },
    run: (costs) => rewriteSection({ title: doc.title, blocks: doc.blocks, from: section.from, to: section.to, instruction, locale, costs, userId: user.id, signal }),
  });
  if (!step.ok) return step;
  const html = blocksToHtml(step.value), { data: kept, error: wrong } = await admin.from("team_comments").update({ proposal: { html, was: markOf(doc.blocks.slice(section.from, section.to + 1)) }, proposal_state: "open" }).eq("id", said.id).eq("owner_id", item.owner_id).is("proposal_state", null).select("id");
  if (wrong) throw wrong;
  if (!kept?.length) return no("already", 409);
  if (item.shared_by !== user.id) await ring(item.shared_by, "proposed", item, said.author, wish);
  return { ok: true, proposal: { html: drawnHtml(html, doc.blocks, item.id), state: "open" }, creditsCharged: step.creditsCharged };
}

/** Put in, or left. Put in over the same words alone: what was changed since is not written over, and what the document was is kept as a version. */
export async function decide(admin: Admin, user: User, item: Named, id: string, use: boolean, takesAny: boolean): Promise<{ ok: true } | { ok: false; code: string; status: number }> {
  const no = (code: string, status: number) => ({ ok: false as const, code, status });
  const said = await saidIn(admin, item, id), kept = said && readKept(said.proposal);
  if (!said || !kept) return no("not_found", 404);
  if (use ? !mayUse(user.id, item.shared_by) : !mayLeave(user.id, { sharedBy: item.shared_by, asked: said.user_id, takesAny })) return no("not_allowed", 403);
  /** Once, whoever presses first: a second tab and a double press find it closed. */
  const turn = async (from: string, to: string) => {
    const { data, error } = await admin.from("team_comments").update({ proposal_state: to }).eq("id", said.id).eq("owner_id", item.owner_id).eq("proposal_state", from).select("id");
    if (error) throw error;
    return Boolean(data?.length);
  };
  if (!use) return (await turn("open", "left")) ? { ok: true } : no("already", 409);
  const doc = await documentOf(admin, item), section = doc && sectionFor(said, doc.blocks);
  if (!doc || !section || markOf(doc.blocks.slice(section.from, section.to + 1)) !== kept.was) return no("changed", 409);
  const next = keepAroundSection(doc.blocks, section.from, section.to, htmlToBlocks(kept.html));
  if (!next) return no("changed", 409);
  if (!(await turn("open", "used"))) return no("already", 409);
  await keepVersion(admin, { userId: item.shared_by, tool: "document", itemId: item.item_id, title: doc.title, content: doc.content, note: wishOf(said.body).slice(0, 200) });
  // Written only if nobody wrote in between: the one who is typing in it right now loses nothing.
  const { data, error } = await admin.from("user_documents").update({ content: { ...doc.content, html: blocksToHtml(next) }, updated_at: new Date().toISOString() }).eq("id", item.item_id).eq("user_id", item.shared_by).eq("updated_at", doc.updatedAt).select("id");
  if (error || !data?.length) { await turn("used", "open"); if (error) throw error; return no("changed", 409); }
  await settle(admin, item.owner_id, user, said.reply_to ?? said.id, true);
  if (said.user_id !== user.id) await ring(said.user_id, "used", item, await nameFor(admin, user.id), wishOf(said.body));
  return { ok: true };
}

/** A proposal as a person is shown it: every character escaped, as the document itself is, and a picture only when it is one of this document's, known by its place and never by its path. */
export function drawnHtml(html: string, blocks: readonly PdfBlock[], itemId: string): string {
  const places = new Map(blocks.flatMap((b, i) => (b.kind === "image" ? [[b.path, i] as const] : [])));
  const shown = htmlToBlocks(html).filter((b) => b.kind !== "image" || places.has(b.path)), pictures = shown.flatMap((b) => (b.kind === "image" ? [places.get(b.path)!] : []));
  let n = 0;
  return blocksToHtml(shown).replace(/<img data-file="[^"]*" src="[^"]*"/g, () => `<img src="/api/team/picture?item=${itemId}&part=${pictures[n++]}"`);
}
/** The proposals on a common document, by the number of the comment that asked for each, and how long the document is, for the price of one more. */
export async function proposalsOn(admin: Admin, item: Named): Promise<{ by: Record<string, Proposal>; chars: number }> {
  if (item.kind !== "document") return { by: {}, chars: 0 };
  const [doc, { data, error }] = await Promise.all([documentOf(admin, item), admin.from("team_comments").select(COLUMNS).eq("owner_id", item.owner_id).eq("item", item.id).limit(300)]);
  if (error || !doc) return { by: {}, chars: 0 };
  const by: Record<string, Proposal> = {};
  for (const c of (data ?? []) as Said[]) { const p = readKept(c.proposal); if (p && c.proposal_state) by[c.id] = { html: drawnHtml(p.html, doc.blocks, item.id), state: c.proposal_state as Proposal["state"] }; }
  return { by, chars: docEditEstimateInputChars(doc.blocks, 0) };
}
