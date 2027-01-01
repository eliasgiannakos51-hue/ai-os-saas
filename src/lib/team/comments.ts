import { normalizeForSearch } from "@/lib/text/search-match";

/**
 * WHAT IS WRITTEN BESIDE SOMETHING COMMON (docs/QUEUE.md CO51.2; the switch "team-space"): on one section, one slide or the
 * whole, with answers under it, people named with @, and «it is settled». Everybody who may write may settle; each
 * takes back their own words, and whoever may take anything out of the space takes out a comment too (lib/team/space.ts).
 *
 * Pure: scripts/tests/team-comments.test.mjs.
 */
export const MOST_TEXT = 1_500, MOST_ON_ITEM = 300;
export type TeamComment = { id: string; part: string; partName: string; replyTo: string | null; author: string; mine: boolean; body: string; at: string; doneBy: string | null; doneAt: string | null };
export type Person = { id: string; name: string };

const clean = (v: unknown, most: number): string => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").trim().slice(0, most) : "");
/** What was sent, held beside the parts that the thing has now and the comments that are there. An answer stands where what it answers stands. */
export function readComment(raw: { part?: unknown; body?: unknown; replyTo?: unknown }, parts: readonly { key: string; name: string }[], there: readonly Pick<TeamComment, "id" | "part" | "partName" | "replyTo">[]): { part: string; partName: string; replyTo: string | null; body: string } | null {
  const body = clean(raw.body, MOST_TEXT);
  if (!body) return null;
  if (raw.replyTo !== undefined && raw.replyTo !== null) {
    const on = there.find((c) => c.id === raw.replyTo);
    // An answer to an answer is one more answer to the first: two steps in, nobody finds anything on a phone.
    return on ? { part: on.part, partName: on.partName, replyTo: on.replyTo ?? on.id, body } : null;
  }
  const part = typeof raw.part === "string" ? raw.part : "", known = parts.find((p) => p.key === part);
  return part === "" || known ? { part, partName: clean(known?.name ?? "", 120), replyTo: null, body } : null;
}

/** Whom the words name: «@Μαρία», with or without its accents, and the longest name that fits, so that «@Άννα Μαρία» is not Άννα. */
export function namedIn(body: string, people: readonly Person[]): string[] {
  let rest = ` ${normalizeForSearch(body)} `;
  const out: string[] = [];
  for (const p of [...people].filter((x) => x.name.trim()).sort((a, b) => b.name.length - a.name.length)) {
    const at = `@${normalizeForSearch(p.name)}`, i = rest.indexOf(at), next = rest[i + at.length] ?? " ";
    // «@Ανναμπέλα» is not Άννα, and «info@nikos.gr» is nobody.
    if (i < 0 || /[\p{L}\p{N}]/u.test(next) || /[\p{L}\p{N}._-]/u.test(rest[i - 1] ?? " ")) continue;
    out.push(p.id);
    rest = rest.slice(0, i) + " " + rest.slice(i + at.length);
  }
  return out;
}

export type Thread = { first: TeamComment; answers: TeamComment[] };
/**
 * Where a comment stands now. A section is known by its place in the document, and places move: one that went up because the one
 * above it was taken out is not the one that was spoken of. The same place under the same name, or else the one
 * place of that name; and when there is none, the whole ("").
 */
export function placeOf(c: Pick<TeamComment, "part" | "partName">, parts: readonly { key: string; name: string }[]): string {
  if (c.part === "") return "";
  const same = parts.filter((p) => p.name.trim().slice(0, 120) === c.partName);
  return same.find((p) => p.key === c.part)?.key ?? (c.partName && same.length === 1 ? same[0].key : "");
}
/** The threads of a part, oldest first; the ones that are settled go last. What was said of a part that is gone stands with the whole (part ""). */
export function threadsOf(all: readonly TeamComment[], part: string, parts: readonly { key: string; name: string }[]): Thread[] {
  const here = (c: TeamComment) => placeOf(c, parts) === part, by = (a: TeamComment, b: TeamComment) => a.at.localeCompare(b.at);
  return all.filter((c) => c.replyTo === null && here(c)).sort((a, b) => Number(Boolean(a.doneAt)) - Number(Boolean(b.doneAt)) || by(a, b)).map((first) => ({ first, answers: all.filter((c) => c.replyTo === first.id).sort(by) }));
}

/** Who hears of it: whoever put the thing there, whoever is in the thread, and whoever is named; never the one who wrote, and nobody twice. */
export function whoHears(o: { author: string; sharedBy: string; inThread: readonly string[]; named: readonly string[]; people: readonly string[] }): { id: string; named: boolean }[] {
  const ids = [...new Set([...o.named, o.sharedBy, ...o.inThread])].filter((id) => id !== o.author && o.people.includes(id));
  return ids.map((id) => ({ id, named: o.named.includes(id) }));
}
