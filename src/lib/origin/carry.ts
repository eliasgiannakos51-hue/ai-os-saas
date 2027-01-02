import { marksOf, stillIn, thingWord, type Thing } from "@/lib/origin/origin";

/**
 * FROM THE PAGE WHERE A THING IS TO THE PAGE WHERE ANOTHER ONE IS MADE FROM IT (docs/QUEUE.md Β.1). In this tab alone, until something is made there or
 * two hours go by. The server decides what of it is so (api/origin): that both are this person's, and that the switch is open.
 */
const KEY = "ionexa-origin", FRESH_MS = 2 * 3_600_000;

export function carry(page: string, from: Thing, text = ""): void {
  try { sessionStorage.setItem(KEY, JSON.stringify({ page, from: thingWord(from), marks: marksOf(text), at: Date.now() })); } catch { /* A browser that keeps nothing: the thing is made all the same. */ }
}

/** Something was made on this page. `said`: the words that it was made of, where there are any. */
export function arrived(made: Thing | null, said?: string): void {
  if (!made) return;
  try {
    const raw = sessionStorage.getItem(KEY), was = raw ? (JSON.parse(raw) as { page?: unknown; from?: unknown; marks?: unknown; at?: unknown }) : null;
    if (!was || was.page !== window.location.pathname) return;
    sessionStorage.removeItem(KEY);
    const marks = Array.isArray(was.marks) ? was.marks.filter((m): m is string => typeof m === "string") : [];
    if (typeof was.at !== "number" || Date.now() - was.at > FRESH_MS || (said !== undefined && !stillIn(marks, said))) return;
    tie(made, String(was.from));
  } catch { /* As above. */ }
}

/** The two, when the page knows both. Nobody waits for it and nobody is told when it fails: what was made is there. */
export function tie(made: Thing, from: Thing | string): void {
  void fetch("/api/origin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ made: thingWord(made), from: typeof from === "string" ? from : thingWord(from) }), keepalive: true }).catch(() => undefined);
}
