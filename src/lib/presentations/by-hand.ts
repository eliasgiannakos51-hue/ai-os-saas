/**
 * A DECK CHANGED BY HAND (the owner's «4. SLIDES: ΝΕΑ ΟΘΟΝΗ» and his approved
 * picture, docs/design/approved/12-Slides.png): slides moved, added, copied and
 * removed, and the words on a slide typed over where they stand. No model and
 * no credits.
 *
 * WHAT THE PAGE SENDS IS CHECKED. acceptByHand() is the server's half
 * (app/api/presentations/[id]/route.ts): the words, charts and pictures go
 * through the same clamps as a stored deck's, a slide that cannot be read is a
 * refusal and never a shorter deck, and a photo of the person's own is only one
 * from their own folder. A chart or picture the stored deck no longer has is
 * accepted: that is what «Undo» after taking a slide out sends.
 *
 * Pure: scripts/tests/slides-stage.test.mjs runs it.
 */
import {
  MAX_BULLETS,
  MAX_BULLET_CHARS,
  MAX_CHART_BULLETS,
  MAX_NOTES_CHARS,
  MAX_SLIDES,
  MAX_TITLE_CHARS,
  parseStoredDeck,
  type Deck,
  type Slide,
} from "./deck";

/** Takes the slide at `from` out and puts it back at `to`. */
export function moveSlide(deck: Deck, from: number, to: number): Deck {
  const n = deck.slides.length;
  if (from === to || from < 0 || from >= n || to < 0 || to >= n) return deck;
  const slides = [...deck.slides];
  slides.splice(to, 0, ...slides.splice(from, 1));
  return { ...deck, slides };
}

/** Where the slide the person was on is after a move, so the same one stays open. */
export function indexAfterMove(at: number, from: number, to: number): number {
  if (at === from) return to;
  if (from < at && to >= at) return at - 1;
  if (from > at && to <= at) return at + 1;
  return at;
}

export function canAdd(deck: Deck): boolean {
  return deck.slides.length < MAX_SLIDES;
}

/** A new slide after `at`, with the words the screen gives it: one with none would not survive the parser. */
export function addSlide(deck: Deck, at: number, title: string): Deck {
  if (!canAdd(deck)) return deck;
  const slide: Slide = { layout: "bullets", title, bullets: [], notes: "", imageQuery: null, image: null };
  return { ...deck, slides: [...deck.slides.slice(0, at + 1), slide, ...deck.slides.slice(at + 1)] };
}

export function copySlide(deck: Deck, at: number): Deck {
  const slide = deck.slides[at];
  if (!slide || !canAdd(deck)) return deck;
  return { ...deck, slides: [...deck.slides.slice(0, at + 1), { ...slide }, ...deck.slides.slice(at + 1)] };
}

/** The last slide stays: a deck with none is not a deck. */
export function removeSlide(deck: Deck, at: number): Deck {
  if (deck.slides.length <= 1 || !deck.slides[at]) return deck;
  return { ...deck, slides: deck.slides.filter((_, i) => i !== at) };
}

export function bulletsMost(slide: Slide): number {
  return slide.chart ? MAX_CHART_BULLETS : MAX_BULLETS;
}

/** What was typed on a slide, held to the same limits as what the model writes. */
export function writeOn(deck: Deck, at: number, patch: { title?: string; bullets?: string[]; notes?: string }): Deck {
  const slide = deck.slides[at];
  if (!slide) return deck;
  const line = (v: string, max: number) => v.replace(/\s+/g, " ").trim().slice(0, max);
  const next: Slide = {
    ...slide,
    ...(patch.title === undefined ? {} : { title: line(patch.title, MAX_TITLE_CHARS) }),
    ...(patch.bullets === undefined ? {} : { bullets: patch.bullets.map((b) => line(b, MAX_BULLET_CHARS)).filter(Boolean).slice(0, bulletsMost(slide)) }),
    ...(patch.notes === undefined ? {} : { notes: line(patch.notes, MAX_NOTES_CHARS) }),
  };
  // A slide with no word on it at all would be dropped when it is read back.
  if (!next.title && next.bullets.length === 0) return deck;
  return { ...deck, slides: deck.slides.map((s, i) => (i === at ? next : s)) };
}

export type ByHandVerdict = { ok: true; deck: Deck } | { ok: false; reason: "unreadable" | "lost_slides" };

/** The deck as it may be saved, or why not. `stored` is the row as it is now. */
export function acceptByHand(stored: Deck, raw: unknown, userId: string): ByHandVerdict {
  const sent = Array.isArray((raw as { slides?: unknown } | null)?.slides) ? (raw as { slides: unknown[] }).slides.length : 0;
  const deck = parseStoredDeck(raw);
  if (!deck || sent > MAX_SLIDES) return { ok: false, reason: "unreadable" };
  if (deck.slides.length !== sent) return { ok: false, reason: "lost_slides" };
  const slides = deck.slides.map((s): Slide => (s.image?.kind === "own" && !s.image.path.startsWith(`${userId}/`) ? { ...s, image: null } : s));
  // Its language and where its pictures come from are the stored deck's, whatever was sent.
  return { ok: true, deck: { ...deck, locale: stored.locale, imageSource: stored.imageSource, slides } };
}

/**
 * How a deck is drawn for this person: with the switch "slides-stage" on,
 * every deck has colours (one made before there was a choice is "plain");
 * with it off, none has, and the exporters draw what they always drew.
 */
export function dressed(deck: Deck, on: boolean): Deck {
  if (on) return deck.theme ? deck : { ...deck, theme: "plain" };
  const { theme: _worn, ...bare } = deck;
  void _worn;
  return bare;
}

/** Two decks are the same deck: nothing to save. */
export function sameDeck(a: Deck, b: Deck): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
