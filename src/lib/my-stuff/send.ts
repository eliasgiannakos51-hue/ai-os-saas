import type { MyStuffKind } from "@/lib/my-stuff/sources";

/**
 * «SEND TO…» (docs/design/approved/01-MyStuff.png): the words of one thing, put in the
 * field of another tool. Nothing is made and nothing is paid by sending: the person reads
 * what is in the field, says what they want out of it, and presses there.
 *
 * The words go in this tab's own storage and not in the address, where they would stay in
 * the history of the browser; they are read once (components/chat/chat-composer.tsx) and
 * are gone. `most` is what the field of each tool takes.
 */
export const SEND_TARGETS = [
  { id: "document", page: "/dashboard/documents", most: 3_800 },
  { id: "slides", page: "/dashboard/presentations", most: 3_800 },
  { id: "posts", page: "/dashboard/posts", most: 2_800 },
  { id: "translate", page: "/dashboard/translate", most: 19_000 },
  { id: "audio", page: "/dashboard/audio", most: 3_800 },
  { id: "site", page: "/dashboard/website-builder", most: 2_800 },
] as const;
export type SendTarget = (typeof SEND_TARGETS)[number];

/** The kinds that are words first. A picture goes to Video as a picture (components/my-stuff/stuff-stage.tsx). */
export const WORDED: readonly MyStuffKind[] = ["document", "research", "posts", "slides", "file", "meetings", "translation", "chat"];

const KEY = "ionexa-sent", FRESH_MS = 60_000;

/** As much of it as the field takes, ending where a sentence or a word ends. */
export function cutTo(text: string, most: number): string {
  const clean = text.trim();
  if (clean.length <= most) return clean;
  const head = clean.slice(0, most), end = Math.max(...[". ", "。", "！", "？", "! ", "? ", "؟", "\n"].map((m) => head.lastIndexOf(m)));
  const cut = end > most * 0.6 ? end + 1 : head.lastIndexOf(" ") > most * 0.6 ? head.lastIndexOf(" ") : [...head].slice(0, -1).join("").length;
  return head.slice(0, cut).trim();
}

/** False where this browser keeps nothing (a private window that refuses): then nothing is sent, and it is said. */
export function putSent(target: SendTarget, text: string): boolean {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ page: target.page, text: cutTo(text, target.most), at: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

/** What was sent to this page a moment ago, once. Null for anything older, or sent somewhere else. */
export function takeSent(page: string): string | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const sent = JSON.parse(raw) as { page?: unknown; text?: unknown; at?: unknown };
    if (sent.page !== page) return null;
    sessionStorage.removeItem(KEY);
    return typeof sent.text === "string" && typeof sent.at === "number" && Date.now() - sent.at < FRESH_MS ? sent.text : null;
  } catch {
    return null;
  }
}
