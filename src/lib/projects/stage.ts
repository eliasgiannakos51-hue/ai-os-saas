import type { MyStuffKind } from "@/lib/my-stuff/sources";
import { MAX_NOTES_CHARS, type ProjectMemberView } from "@/lib/projects/project";

/**
 * A PROJECT ON THE SCREEN THE OWNER APPROVED (docs/design/approved/24-Projects.png), behind
 * the switch "projects-stage": what is in it as cards, what Ionexa knows about it as lines
 * that are changed one by one, and what was made lately.
 *
 * Pure and safe in a browser: scripts/tests/stuff-stage.test.mjs runs it.
 */
export const CARDS = ["site", "posts", "images", "video", "documents", "data", "audio", "meetings", "other"] as const;
export type Card = (typeof CARDS)[number];
/** The five of the picture stand there from the first day; the rest when there is something in them. */
export const ALWAYS: readonly Card[] = ["site", "posts", "images", "video", "documents"];
const CARD_OF: Partial<Record<MyStuffKind, Card>> = {
  site: "site", posts: "posts", images: "images", video: "video", films: "video", avatars: "video",
  document: "documents", research: "documents", slides: "documents", file: "documents", translation: "documents",
  analysis: "data", sheets: "data", finance: "data", sales: "data", trading: "data", audio: "audio", meetings: "meetings",
};
export const cardOf = (m: Pick<ProjectMemberView, "kind">): Card => CARD_OF[m.kind as MyStuffKind] ?? "other";
export function cardsOf(members: readonly ProjectMemberView[]): { card: Card; members: ProjectMemberView[] }[] {
  return CARDS.map((card) => ({ card, members: members.filter((m) => cardOf(m) === card) })).filter((c) => c.members.length > 0 || ALWAYS.includes(c.card));
}

/** What is known, a line each. They are kept as the one text they have always been (projects.notes), which is what every prompt reads. */
export const factsOf = (notes: string | null): string[] => (notes ?? "").split(/\n+/).map((l) => l.replace(/^\s*[-*•]\s+/, "").trim()).filter(Boolean);
/** The text again, without the line that was emptied; null when it would be longer than is kept. */
export function notesWith(facts: readonly string[], at: number, text: string): string | null {
  const clean = text.replace(/\s+/g, " ").trim(), next = at < facts.length ? facts.map((f, i) => (i === at ? clean : f)) : [...facts, clean];
  const notes = next.filter(Boolean).join("\n");
  return notes.length > MAX_NOTES_CHARS ? null : notes;
}

/** A question is answered in the project's own Chat; anything else is something to make. */
export const isQuestion = (text: string): boolean => /[?？؟;\u037e]\s*$/.test(text);
