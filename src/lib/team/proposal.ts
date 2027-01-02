import { MAX_DOC_INSTRUCTION_CHARS } from "@/lib/documents/writer";
import { namedIn, type TeamComment } from "@/lib/team/comments";

/**
 * «@Ionexa» IN A COMMENT (docs/QUEUE.md CO51.3; the switch "team-space"): one section of a common document is written again, and
 * what is written is a PROPOSAL. It changes nothing until whoever has the document puts it in, and they can put in only
 * what they were shown, over the same words it was written for.
 *
 * Pure: scripts/tests/team-proposal.test.mjs.
 */
export const IONEXA = "Ionexa";
export type ProposalState = "open" | "used" | "left";
export type Proposal = { html: string; state: ProposalState };
/** What is kept: the section as it was written, and the mark of the one it was written for. */
export type KeptProposal = { html: string; was: string };

export const asksIonexa = (body: string): boolean => namedIn(body, [{ id: IONEXA, name: IONEXA }]).length === 1;
/** What is asked, without the name it is asked of. */
export const wishOf = (body: string): string => body.replace(/@ionexa(?![\p{L}\p{N}])[:,·]?/giu, " ").replace(/[^\S\n]+/g, " ").trim();

export function readKept(raw: unknown): KeptProposal | null {
  const o = raw as { html?: unknown; was?: unknown } | null;
  return o && typeof o.html === "string" && o.html && typeof o.was === "string" && /^[0-9a-f]{64}$/.test(o.was) ? { html: o.html, was: o.was } : null;
}

/** The thread as the one who writes reads it: what is asked first and whole, then what was said before it, newest first, for as long as there is room. «Do what Maria says» is a common thing to ask. */
export function instructionFrom(wish: string, before: readonly Pick<TeamComment, "author" | "body">[], earlier = ""): string {
  let out = wish.slice(0, MAX_DOC_INSTRUCTION_CHARS);
  const add = (line: string) => { if (out.length + line.length + 1 <= MAX_DOC_INSTRUCTION_CHARS) out += `\n${line}`; };
  if (before.length) add("Said before it in the same thread, for what it refers to:");
  for (const c of [...before].reverse()) add(`- ${c.author || "?"}: ${wishOf(c.body).replace(/\s+/g, " ").slice(0, 300)}`);
  if (earlier) add(`An earlier proposal, that was not put in: ${earlier.replace(/\s+/g, " ").slice(0, 400)}`);
  return out;
}

/** Who may do what with a proposal: only whoever has the document puts it in; whoever asked for it, and whoever may take a comment out, may leave it. */
export const mayUse = (userId: string, sharedBy: string): boolean => userId === sharedBy;
export const mayLeave = (userId: string, o: { sharedBy: string; asked: string; takesAny: boolean }): boolean => o.takesAny || userId === o.sharedBy || userId === o.asked;
