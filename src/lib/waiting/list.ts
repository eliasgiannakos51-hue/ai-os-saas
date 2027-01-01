/**
 * «ΠΕΡΙΜΕΝΟΥΝ ΤΟ ΝΑΙ ΣΟΥ» (docs/MASTER.md, Part 18 §4.4: «ένα μέρος με ό,τι περιμένει το «ναι» του χρήστη»):
 * an automation that stopped to ask, a post with an hour and no approval, and what a customer wrote.
 *
 * NOTHING IS DECIDED IN A NEW WAY HERE. Each answer goes to the route its own tool has, which asks
 * everything it asks there; this is one place to reach them from.
 *
 * Pure: scripts/tests/waiting.test.mjs runs it.
 */
export type WaitingItem = {
  id: string;
  kind: "run" | "post" | "comment";
  /** The automation's name, the network's, or who wrote. */
  title: string;
  /** Exactly what will go out, or what was written. */
  words: string;
  /** What the automation does after a yes, as its boxes say it (keys of dashboard.automations.actions). */
  then: string[];
  /** When the question ends (a run), or the hour it is for (a post). */
  at: string | null;
  href: string;
  /** A post is one network of a set. */
  set?: string;
  platform?: string;
};

/** What ends first comes first; what has no end comes after, newest first. */
export function inOrder(items: readonly (WaitingItem & { made?: string })[]): WaitingItem[] {
  return [...items].sort((a, b) => (a.at && b.at ? Date.parse(a.at) - Date.parse(b.at) : a.at ? -1 : b.at ? 1 : Date.parse(b.made ?? "") - Date.parse(a.made ?? "") || 0)).map(({ made: _made, ...item }) => (void _made, item));
}

/** What an answer asks of the tool it belongs to. A post and a comment have no «no»: they wait, and the tool is where they are changed. */
export function answerTo(item: WaitingItem, yes: boolean): { url: string; method: "POST" | "PUT" | "PATCH"; body?: object } | null {
  if (item.kind === "run") return { url: `/api/automations/runs/${item.id}/${yes ? "approve" : "cancel"}`, method: "POST" };
  if (!yes) return null;
  return item.kind === "post" ? { url: `/api/posts/${item.set}`, method: "PUT", body: { posts: [], approve: [item.platform] } } : { url: "/api/client-links/comments", method: "PATCH", body: { id: item.id, done: true } };
}

/** The window says it when something was answered, and the number beside Settings counts again. */
export const WAITING_CHANGED = "ionexa:waiting-changed";
