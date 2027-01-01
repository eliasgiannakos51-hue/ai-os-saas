/**
 * «ΠΕΡΙΜΕΝΟΥΝ ΤΟ ΝΑΙ ΣΟΥ» (docs/MASTER.md, Part 18 §4.4: «ένα μέρος με ό,τι περιμένει το «ναι» του χρήστη»):
 * an automation that stopped to ask, a post with an hour and no approval, somebody who wants to come,
 * and what a customer wrote.
 *
 * NOTHING IS DECIDED IN A NEW WAY HERE. Each answer goes to the route its own tool has, which asks
 * everything it asks there; this is one place to reach them from.
 *
 * Pure: scripts/tests/waiting.test.mjs runs it.
 */
export type WaitingItem = {
  id: string;
  kind: "run" | "post" | "comment" | "booking";
  /** The automation's name, the network's, or who wrote. */
  title: string;
  /** Exactly what will go out, or what was written. */
  words: string;
  /** What the automation does after a yes, as its boxes say it (keys of dashboard.automations.actions). */
  then: string[];
  /** When the question ends (a run), or what it is for (a post, a booking). */
  at: string | null;
  href: string;
  /** A post is one network of a set. */
  set?: string;
  platform?: string;
  /** A booking, as it was asked: its day and hour are the shop's, whatever the clock of whoever looks. */
  day?: string;
  hour?: string;
  people?: number | null;
};

/** What ends first comes first; what has no end comes after, newest first. */
export function inOrder(items: readonly (WaitingItem & { made?: string })[]): WaitingItem[] {
  return [...items].sort((a, b) => (a.at && b.at ? Date.parse(a.at) - Date.parse(b.at) : a.at ? -1 : b.at ? 1 : Date.parse(b.made ?? "") - Date.parse(a.made ?? "") || 0)).map(({ made: _made, ...item }) => (void _made, item));
}

/** Whether it can be told no. */
export const canRefuse = (kind: WaitingItem["kind"]): kind is "run" | "booking" => kind === "run" || kind === "booking";
/** What an answer asks of the tool it belongs to. A post and a comment have no «no»: they wait, and the tool is where they are changed. */
export function answerTo(item: WaitingItem, yes: boolean): { url: string; method: "POST" | "PUT" | "PATCH"; body?: object } | null {
  if (item.kind === "run") return { url: `/api/automations/runs/${item.id}/${yes ? "approve" : "cancel"}`, method: "POST" };
  if (item.kind === "booking") return { url: "/api/business/desk/bookings", method: "PATCH", body: { id: item.id, yes } };
  if (!yes) return null;
  return item.kind === "post" ? { url: `/api/posts/${item.set}`, method: "PUT", body: { posts: [], approve: [item.platform] } } : { url: "/api/client-links/comments", method: "PATCH", body: { id: item.id, done: true } };
}

/** The window says it when something was answered, and the number beside Settings counts again. */
export const WAITING_CHANGED = "ionexa:waiting-changed";
