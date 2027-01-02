import { parseStoredDeck, type Deck, type Slide } from "@/lib/presentations/deck";
import { readExtras } from "@/lib/sheets/extras";
import { readBooks, type Books } from "@/lib/sheets/saved";
import { readBoard, type Board } from "@/lib/whiteboard/board";
import { MOST_CHANGES, MOST_CHANGE_CHARS, become, type Change } from "@/lib/team/merge";
import { cellsChanged, joinedBooks } from "@/lib/team/sheet";
import { alike, joined } from "@/lib/team/tree";

/**
 * WHAT A TEAM WRITES TOGETHER BESIDE DOCUMENTS (docs/QUEUE.md CO51.1; the switch "team-space"): a sheet, a presentation and a whiteboard. For each, how what
 * is stored is read back, how two people's changes become one, and how a change is said to whoever asks who changed what.
 * The page and the server both ask here (components/team/use-thing.ts, lib/team/things-store.ts).
 *
 * Pure: scripts/tests/team-things.test.mjs runs it.
 */
export const THING_KINDS = ["sheet", "slides", "whiteboard"] as const;
export type ThingKind = (typeof THING_KINDS)[number];
export type Bodies = { sheet: Books; slides: Deck; whiteboard: Board };
export type Body = Bodies[ThingKind];
export const isThingKind = (v: unknown): v is ThingKind => typeof v === "string" && (THING_KINDS as readonly string[]).includes(v);
/** `tab`: what a sheet with no name of its own is called on the screen, which is what a formula calls it by. */
export type Said = { tab: (n: number) => string };

export const readThing = <K extends ThingKind>(kind: K, raw: unknown): Bodies[K] | null => (kind === "sheet" ? readBooks(raw) : kind === "slides" ? parseStoredDeck(raw) : Array.isArray((raw as { items?: unknown } | null)?.items) ? readBoard(raw) : null) as Bodies[K] | null;
export const sameThing = (a: Body, b: Body): boolean => alike(a, b);

/** `base` is what both had; `mine` comes second, over `theirs`. */
export function joinThing<K extends ThingKind>(kind: K, base: Bodies[K], mine: Bodies[K], theirs: Bodies[K], said: Said): Bodies[K] {
  if (kind === "sheet") {
    const names = { ...readExtras(base as Books).names, ...readExtras(theirs as Books).names, ...readExtras(mine as Books).names };
    return joinedBooks(base as Books, mine as Books, theirs as Books, (n) => names[n] ?? said.tab(n)) as Bodies[K];
  }
  // An arrow whose end somebody took out goes with it, and there are never more things than a board holds.
  if (kind === "whiteboard") return readBoard(joined(base, mine, theirs, { words: true })) as Bodies[K];
  const both = joined(base, mine, theirs, { words: true }) as Deck;
  // Words that two people put together may be longer than a slide holds: it is read back as any other is.
  return (parseStoredDeck(both) ?? theirs) as Bodies[K];
}

const slideWords = (s: Slide | undefined): string => (s ? [s.title, ...s.bullets, s.notes].filter(Boolean).join(" · ") : "").slice(0, MOST_CHANGE_CHARS);
/** What changed between two forms of it: cell by cell, or slide by slide. */
export function thingChanges(kind: ThingKind, before: Body, after: Body, said: Said): Change[] {
  if (kind === "sheet") {
    const names = { ...readExtras(before as Books).names, ...readExtras(after as Books).names }, seen = (b: Body) => Object.fromEntries(Object.entries(b as Books).filter(([n]) => Number(n) < 1000)) as Books;
    return cellsChanged(seen(before), seen(after), (n) => names[n] ?? said.tab(n), MOST_CHANGES);
  }
  if (kind === "whiteboard") {
    // What is written on it, thing by thing; one that only moved has said nothing new.
    const named = (x: Board) => { const at = new Map(x.items.map((i) => [i.id, i])); return new Map(x.items.map((i) => [i.id, i.kind === "arrow" ? [at.get(i.from ?? "")?.text, at.get(i.to ?? "")?.text].map((w) => w || "…").join(" → ") + (i.text ? `: ${i.text}` : "") : i.text || "…"])); };
    const was = named(before as Board), now = named(after as Board);
    return [...new Set([...was.keys(), ...now.keys()])].map((id) => ({ was: (was.get(id) ?? "").slice(0, MOST_CHANGE_CHARS), now: (now.get(id) ?? "").slice(0, MOST_CHANGE_CHARS) })).filter((c) => c.was !== c.now).slice(0, MOST_CHANGES);
  }
  const a = (before as Deck).slides, b = (after as Deck).slides, to = become(a.map(slideWords), b.map(slideWords)), out: Change[] = [];
  a.forEach((s, i) => { const was = slideWords(s), now = to[i] >= 0 ? slideWords(b[to[i]]) : ""; if (was !== now) out.push({ was, now }); });
  b.forEach((s, j) => { if (!to.includes(j)) out.push({ was: "", now: slideWords(s) }); });
  return out.filter((c) => c.was !== c.now).slice(0, MOST_CHANGES);
}

/** Which slide somebody is on, after others put some in, moved them or took them out. */
export function slideNow(was: Deck, now: Deck, at: number): number {
  const key = (s: Slide) => JSON.stringify(s), same = now.slides.findIndex((s) => key(s) === key(was.slides[at]));
  if (key(now.slides[at] ?? ({} as Slide)) === key(was.slides[at])) return at;
  const to = same >= 0 ? same : (become(was.slides.map(slideWords), now.slides.map(slideWords))[at] ?? -1);
  return to >= 0 ? to : Math.max(0, Math.min(at, now.slides.length - 1));
}
/** What somebody typed on a slide that another changed while they were typing: theirs is put together with what it has become, not written over it. `began`: the deck and the slide when they started. */
export function typedOn(began: { deck: Deck; at: number } | null, now: Deck, next: Deck, at: number, said: Said): Deck {
  const s = now.slides[at], n = next.slides[at], from = began?.deck.slides[began.at];
  const onlyWords = s && n && next.slides.length === now.slides.length && next.slides.every((x, i) => i === at || x === now.slides[i]) && next.theme === now.theme && next.title === now.title;
  if (!began || !from || began.deck === now || !onlyWords) return next;
  const put = { ...from, ...(alike(s.title, n.title) ? {} : { title: n.title }), ...(alike(s.bullets, n.bullets) ? {} : { bullets: n.bullets }), ...(alike(s.notes, n.notes) ? {} : { notes: n.notes }) };
  return joinThing("slides", began.deck, { ...began.deck, slides: began.deck.slides.map((x, i) => (i === began.at ? put : x)) }, now, said);
}
