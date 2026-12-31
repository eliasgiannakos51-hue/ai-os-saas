/**
 * LETTERS THAT WAIT FOR AN ANSWER («δεν απάντησες στον τάδε», 2026-12-31),
 * read off a Gmail thread's own headers: the last one in it came from
 * somebody else, a day ago or more, and that somebody is a person. A
 * newsletter, a receipt or a no-reply address says so in its headers and is
 * left out, because there is nobody there to answer.
 *
 * Pure: lib/integrations/read.ts fetches, scripts/tests/assistant-nudges.test.mjs
 * runs this.
 */
export type WaitingMail = { id: string; from: string; subject: string; at: string; link: string };
export type MailHeader = { name?: string; value?: string };
export type ThreadMessage = { id?: string; labelIds?: string[]; internalDate?: string; payload?: { headers?: MailHeader[] } };

const NOBODY = /(?:^|[^a-z])(?:no-?reply|do-?not-?reply|notifications?|mailer(?:-daemon)?|newsletter|news|updates?|billing|receipts?|alerts?|support|info|hello|team|marketing)[^@]*@/i;
const OLD_ENOUGH_MS = 20 * 3_600_000;

/** The waiting letter this thread is, or null. */
export function waitingIn(threadId: string, messages: readonly ThreadMessage[], now: number): WaitingMail | null {
  const last = messages.at(-1);
  if (!last || last.labelIds?.some((l) => ["SENT", "DRAFT", "SPAM", "TRASH"].includes(l))) return null;
  const at = Number(last.internalDate);
  if (!Number.isFinite(at) || now - at < OLD_ENOUGH_MS) return null;
  const header = (name: string) => last.payload?.headers?.find((h) => h.name?.toLowerCase() === name)?.value?.trim() ?? "";
  const from = header("from");
  if (!from || NOBODY.test(from) || header("list-unsubscribe") || /^(?:bulk|list|junk)$/i.test(header("precedence")) || /^auto-/i.test(header("auto-submitted"))) return null;
  const who = from.replace(/<[^>]*>/, "").replace(/^["'\s]+|["'\s]+$/g, "") || from.replace(/[<>]/g, "");
  return {
    id: threadId, from: who.slice(0, 60), subject: header("subject").slice(0, 120), at: new Date(at).toISOString(),
    link: `https://mail.google.com/mail/u/0/#inbox/${encodeURIComponent(threadId)}`,
  };
}
