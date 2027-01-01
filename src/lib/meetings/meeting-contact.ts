import type { LeadStage } from "@/lib/sales/stages";

/**
 * A MEETING TELLS THE CONTACT (docs/MASTER.md, Part 18 §4.3: «…και ενημέρωση της επαφής στο Sales»; the switch
 * "meeting-contact"). Who it was with, what goes into their card, and where they stand after it.
 *
 * NOTHING IS WRITTEN BY ITSELF. The words are the meeting's own summary and actions, put in front of the
 * person, who changes them and presses. What the card said before stays under them. No model and no charge.
 *
 * Pure: scripts/tests/meeting-contact.test.mjs runs it.
 */
export type Contact = { id: string; lead_name: string; stage: string | null };
export const MOST_CONTACTS = 300;
export const MAX_CONTACT_NAME = 120;
export const MAX_NOTE = 2_000;

const fold = (s: string): string => s.toLocaleLowerCase("el").normalize("NFD").replace(/\p{M}/gu, "").replace(/ς/g, "σ");
const words = (s: string): string[] => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** A name is bent in a sentence («ο Νίκος», «του Νίκου»): what stays is its beginning. */
const stem = (w: string): string => w.slice(0, Math.max(4, w.length - 2));

/** The contacts that are named in the meeting first, the one named with most of its words on top; then the rest as they came. */
export function contactsFor<C extends Contact>(said: string, contacts: readonly C[]): (C & { named: boolean })[] {
  // From four letters up: «ΑΕ» and «Άρη» are in every talk and name nobody.
  const heard = new Set(words(said).flatMap((w) => Array.from({ length: Math.max(0, w.length - 3) }, (_, i) => w.slice(0, i + 4))));
  const scored = contacts.map((c, i) => {
    const own = words(c.lead_name);
    return { c, i, hits: own.filter((w) => heard.has(stem(w))).length };
  });
  return scored.sort((a, b) => b.hits - a.hits || a.i - b.i).map(({ c, hits }) => ({ ...c, named: hits > 0 }));
}

/** What the card will say: the day and the title, the summary's first sentences, and what was agreed. */
export function noteFor(meeting: { title: string; day: string; summary: string | null; actions: readonly { who?: string | null; what: string; when?: string | null }[] }): string {
  const sentences = (meeting.summary ?? "").replace(/\s+/g, " ").match(/[^.!;?。！？]+[.!;?。！？]*/g) ?? [];
  const told = sentences.slice(0, 3).join("").trim();
  const agreed = meeting.actions.slice(0, 6).map((a) => `- ${a.who ? `${a.who}: ` : ""}${a.what}${a.when ? ` (${a.when})` : ""}`);
  return [`${meeting.day} · ${meeting.title}`, told, agreed.join("\n")].filter(Boolean).join("\n").slice(0, MAX_NOTE).trim();
}

/** The new words on top of what was there. The same words twice are written once. */
export function withNote(before: string | null, note: string): string {
  const was = (before ?? "").trim(), now = note.trim();
  if (!now || was === now || was.startsWith(`${now}\n`)) return was;
  return was ? `${now}\n\n${was}` : now;
}

/** After a meeting somebody new or only written to is «met». Whoever is further on, or closed, stays where they are. */
export const stageAfter = (stage: string | null): LeadStage | null => (stage === null || stage === "new" || stage === "contacted" ? "meeting" : null);
