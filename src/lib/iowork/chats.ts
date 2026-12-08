/**
 * What api/iowork/chats accepts for one IOWork conversation
 * (supabase/migrations/20261208000000_iowork_chats.sql): a title, and the
 * messages as the page keeps them. Bounded here as well as in the table, so
 * an oversized save is a 400 rather than a database error.
 */
export const CHAT_TITLE_MAX = 200;
export const CHAT_MESSAGES_MAX = 300;
export const CHAT_JSON_MAX = 1_500_000;

export type ChatBody = { title?: string; messages?: unknown[] };

export function readChatBody(raw: unknown): ChatBody | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as { title?: unknown; messages?: unknown };
  const out: ChatBody = {};
  if (r.title !== undefined) {
    if (typeof r.title !== "string") return null;
    const title = r.title.replace(/\s+/g, " ").trim().slice(0, CHAT_TITLE_MAX);
    out.title = title || "IOWork";
  }
  if (r.messages !== undefined) {
    if (!Array.isArray(r.messages)) return null;
    const messages = r.messages.slice(-CHAT_MESSAGES_MAX);
    if (JSON.stringify(messages).length > CHAT_JSON_MAX) return null;
    out.messages = messages;
  }
  return out;
}

/** The table not there yet: the migration has not been pasted (PGRST205 / 42P01). */
export function tableMissing(error: { code?: string; message?: string } | null | undefined): boolean {
  return !!error && (error.code === "PGRST205" || error.code === "42P01" || /does not exist|schema cache/i.test(error.message ?? ""));
}
