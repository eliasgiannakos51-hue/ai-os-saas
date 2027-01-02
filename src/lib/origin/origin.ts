import { isMyStuffKind, type MyStuffKind } from "@/lib/my-stuff/sources";

/**
 * WHERE A THING CAME FROM (MASTER 4.1, docs/QUEUE.md Β.1; the switch "made-from"): «φτιάχτηκε από» and «χρησιμοποιήθηκε σε», for every kind that
 * My Stuff knows. It is an edge of public.entity_links, which already ties any two rows of one person: the new thing is its source, what it was
 * made from its target. No table and no migration.
 *
 * The edges that a PERSON draws («Link to…») say something of their own, and the ones that the product draws must not be counted as theirs:
 * whoever counts or shows a person's links leaves these out (the gate holds each of them).
 *
 * Pure: scripts/tests/made-from.test.mjs runs it.
 */
export const MADE_FROM = "made_from";
export type Thing = { kind: MyStuffKind; id: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** «document:3f2…», as it goes in a request and in this tab's storage. */
export const thingWord = (t: Thing): string => `${t.kind}:${t.id}`;
export function readThing(raw: unknown): Thing | null {
  if (typeof raw !== "string") return null;
  const at = raw.indexOf(":"), kind = raw.slice(0, at), id = raw.slice(at + 1);
  return at > 0 && isMyStuffKind(kind) && UUID.test(id) ? { kind, id } : null;
}

/** Three pieces of what was sent. What is made is made from it only while one of them is still in the words that it is made of. */
export function marksOf(text: string): string[] {
  const clean = text.replace(/\s+/g, " ").trim(), long = 40;
  if (clean.length <= long) return clean ? [clean] : [];
  return [0, Math.floor((clean.length - long) / 2), clean.length - long].map((i) => clean.slice(i, i + long));
}
export function stillIn(marks: readonly string[], said: string): boolean {
  const clean = said.replace(/\s+/g, " ");
  return marks.length === 0 || marks.some((m) => clean.includes(m));
}

/** What changed after it was used: a minute of grace, because a tool that makes something often touches what it read. */
export function changedSince(usedAt: string, changedAt: string | null | undefined): boolean {
  const used = Date.parse(usedAt), changed = Date.parse(changedAt ?? "");
  return Number.isFinite(used) && Number.isFinite(changed) && changed - used > 60_000;
}
