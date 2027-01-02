import { become, inPlain } from "@/lib/team/merge";

/**
 * TWO PEOPLE'S CHANGES TO ONE THING THAT IS NOT A PAGE OF WORDS, MADE ONE (docs/QUEUE.md CO51.1; the switch "team-space"): a board of
 * notes and arrows, a deck of slides, a sheet's cells (lib/team/sheet.ts turns its rows first). The same rule as for words
 * (lib/team/merge.ts): what only one of them touched is taken as it is, what one changed and the other took out stays, and words that
 * both changed are both kept.
 *
 * A list is read by the `id` of what is in it, and where there is none, by what each has become of what it was.
 *
 * Pure: scripts/tests/team-things.test.mjs runs it, with thousands of pairs of changes made by chance.
 */
export type How = {
  /** Whether two forms of a line of words are joined, or the one who comes second wins: two halves of a formula are no formula. */
  words: boolean;
};
type Fields = Record<string, unknown>;
const isFields = (v: unknown): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v);
/** The same, whatever the order its fields were written in. */
export function alike(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => alike(x, b[i]));
  if (!isFields(a) || !isFields(b)) return false;
  const x = Object.keys(a).filter((k) => a[k] !== undefined), y = Object.keys(b).filter((k) => b[k] !== undefined);
  return x.length === y.length && x.every((k) => Object.hasOwn(b, k) && alike(a[k], b[k]));
}
const idOf = (v: unknown): string | null => (isFields(v) && typeof v.id === "string" && v.id ? v.id : null);
const everyHasId = (list: readonly unknown[]): boolean => list.every((v) => idOf(v) !== null);
/** The words of a thing, for finding what it has become. */
const said = (v: unknown): string => (typeof v === "string" ? v : isFields(v) ? Object.entries(v).filter(([k]) => k !== "image").map(([, x]) => said(x)).join(" ") : Array.isArray(v) ? v.map(said).join(" ") : typeof v === "number" ? String(v) : "");

/** One thing in the place of each of three: gone from one and as it was in the other is gone; gone from one and changed in the other stays. */
const GONE = Symbol("gone");
function each(was: unknown, mine: unknown, theirs: unknown, how: How): unknown {
  if (mine === GONE) return theirs === GONE || (was !== GONE && alike(was, theirs)) ? GONE : theirs;
  if (theirs === GONE) return was !== GONE && alike(was, mine) ? GONE : mine;
  return joined(was === GONE ? undefined : was, mine, theirs, how);
}

function inOrder(was: readonly unknown[], mine: readonly unknown[], theirs: readonly unknown[], how: How): unknown[] {
  // What each of theirs and of mine was: a place in `was`, or a new one.
  const ids = everyHasId(was) && everyHasId(mine) && everyHasId(theirs);
  const placesOf = (list: readonly unknown[]): number[] => {
    if (ids) return was.map((w) => list.findIndex((x) => idOf(x) === idOf(w)));
    const exact = was.map((w, i) => (list.length > i && alike(list[i], w) ? i : -1));
    return exact.every((n) => n >= 0) ? exact : become(was.map(said), list.map(said));
  };
  const inMine = placesOf(mine), inTheirs = placesOf(theirs), out: unknown[] = [], mineDone = new Set<number>();
  const put = (v: unknown) => { if (v !== GONE) out.push(v); };
  // What I put in stands after the thing that it stood after.
  const mineNew = (after: number) => { for (let j = after + 1; j < mine.length && !inMine.includes(j); j++) if (!mineDone.has(j)) { mineDone.add(j); if (!(ids && theirs.some((t) => idOf(t) === idOf(mine[j])))) put(mine[j]); } };
  mineNew(-1);
  theirs.forEach((t, k) => {
    const o = inTheirs.indexOf(k);
    if (o >= 0) { const j = inMine[o]; put(each(was[o], j >= 0 ? mine[j] : GONE, t, how)); if (j >= 0) { mineDone.add(j); mineNew(j); } return; }
    // New in theirs: put in by both, with the same id, it is one.
    const twin = ids ? mine.findIndex((m) => idOf(m) === idOf(t)) : -1;
    put(twin >= 0 ? joined(undefined, mine[twin], t, how) : t);
    if (twin >= 0) { mineDone.add(twin); mineNew(twin); }
  });
  // Taken out by them: back, if I had changed it meanwhile; and what I put in beside it.
  was.forEach((w, o) => {
    const j = inMine[o];
    if (inTheirs[o] >= 0 || j < 0) return;
    if (!mineDone.has(j)) { mineDone.add(j); put(each(w, mine[j], GONE, how)); }
    mineNew(j);
  });
  mine.forEach((m, j) => { if (!mineDone.has(j) && !inMine.includes(j)) put(m); });
  return orderOfMine(was, mine, theirs, out, ids);
}
/** Only I changed the order, and nothing else of the list: the order is mine. */
function orderOfMine(was: readonly unknown[], mine: readonly unknown[], theirs: readonly unknown[], out: unknown[], ids: boolean): unknown[] {
  if (!ids) return out;
  const order = (l: readonly unknown[]) => l.map(idOf), kept = (l: readonly unknown[], of: readonly unknown[]) => { const have = new Set(order(of)); return order(l).filter((i) => have.has(i)); };
  if (alike(kept(was, mine), kept(mine, was)) || !alike(kept(was, theirs), kept(theirs, was))) return out;
  const at = new Map(order(mine).map((i, n) => [i, n])), slots = out.flatMap((v, n) => (at.has(idOf(v)) ? [n] : [])), sorted = slots.map((n) => out[n]).sort((a, b) => at.get(idOf(a))! - at.get(idOf(b))!);
  const next = [...out];
  slots.forEach((n, i) => { next[n] = sorted[i]; });
  return next;
}

/** `was` is what both had; `mine` comes second, over `theirs`, which is what there is. */
export function joined(was: unknown, mine: unknown, theirs: unknown, how: How): unknown {
  if (alike(mine, theirs) || alike(was, mine)) return theirs;
  if (alike(was, theirs)) return mine;
  if (Array.isArray(mine) && Array.isArray(theirs)) return inOrder(Array.isArray(was) ? was : [], mine, theirs, how);
  if (isFields(mine) && isFields(theirs)) {
    const before = isFields(was) ? was : {}, out: Fields = {};
    for (const k of [...Object.keys(theirs), ...Object.keys(mine).filter((x) => !Object.hasOwn(theirs, x))]) {
      const of = (v: Fields) => (Object.hasOwn(v, k) && v[k] !== undefined ? v[k] : GONE), v = each(of(before), of(mine), of(theirs), how);
      if (v !== GONE) out[k] = v;
    }
    return out;
  }
  if (how.words && typeof mine === "string" && typeof theirs === "string") return inPlain(typeof was === "string" ? was : "", mine, theirs);
  return mine;
}
