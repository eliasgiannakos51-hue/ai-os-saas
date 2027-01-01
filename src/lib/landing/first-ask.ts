import { MAX_EXAMPLE_CHARS } from "@/lib/overview/first-screen-examples";

/**
 * WHAT SOMEBODY ASKED FOR ON THE FRONT PAGE, kept until they have an account (docs/QUEUE.md PS1):
 * `/signup?ask=…` shows it, this browser keeps it through the confirmation email and the welcome,
 * and then it is waiting in the field of Chat. It is never sent by itself: an address can be written
 * by any page (lib/nav/send-on-arrival.ts says why that matters).
 */
const KEY = "ionexa.firstAsk", KEPT_DAYS = 7;
export const cleanAsk = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, MAX_EXAMPLE_CHARS) : "");
export const signupHref = (ask: string): string => { const t = cleanAsk(ask); return t ? `/signup?ask=${encodeURIComponent(t)}` : "/signup"; };

export function keepAsk(ask: string, now: number = Date.now()): void {
  try { const t = cleanAsk(ask); if (t) localStorage.setItem(KEY, JSON.stringify({ t, at: now })); } catch { /* a browser that keeps nothing: it is asked again */ }
}
/** What is waiting, or nothing. */
export function keptAsk(now: number = Date.now()): string {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "null") as { t?: unknown; at?: unknown } | null;
    return typeof kept?.at === "number" && now - kept.at < KEPT_DAYS * 86_400_000 ? cleanAsk(kept.t) : "";
  } catch { return ""; }
}
/** Once: the next person in this browser is not met by it. */
export function forgetAsk(): void { try { localStorage.removeItem(KEY); } catch { /* there was nothing */ } }
/** Where the welcome ends: Chat with the words waiting, once; or the home of the app. */
export function afterWelcome(now: number = Date.now()): string {
  const t = keptAsk(now);
  forgetAsk();
  return t ? `/dashboard/chat?ask=${encodeURIComponent(t)}` : "/dashboard/overview";
}
