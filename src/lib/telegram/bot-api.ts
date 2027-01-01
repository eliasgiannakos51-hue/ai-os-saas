import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { parseEncryptionKey } from "@/lib/integrations/crypto";
import { emailTranslator } from "@/lib/email/email-locale";
import { SUPPORTED_LOCALES } from "@/i18n/constants";
import { logApiError } from "@/lib/log-error";
import { TELEGRAM_COMMANDS } from "@/lib/telegram/update";

/**
 * WHAT THE BOT DOES WITH TELEGRAM: writes, changes what it wrote, answers a press, fetches a file,
 * and says where its messages are to be sent. The token is in every address, so neither an address
 * nor what Telegram answers is ever written to a log with it.
 */
const TELEGRAM_BASE = "https://api.telegram.org";
const token = () => (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
const WAIT_MS = 20_000;
/** Telegram gives a bot files of up to 20 MB. */
export const MAX_TELEGRAM_FILE = 20 * 1024 * 1024;

export async function callTelegram<T = unknown>(method: string, params: Record<string, unknown>): Promise<{ ok: true; result: T } | { ok: false; detail: string }> {
  if (!token()) return { ok: false, detail: "TELEGRAM_BOT_TOKEN is not set" };
  try {
    const res = await fetch(`${TELEGRAM_BASE}/bot${token()}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(params), signal: AbortSignal.timeout(WAIT_MS) });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; result?: T; description?: string } | null;
    return body?.ok === true ? { ok: true, result: body.result as T } : { ok: false, detail: `${method}: HTTP ${res.status} ${String(body?.description ?? "").slice(0, 200)}` };
  } catch (err) {
    return { ok: false, detail: `${method}: ${err instanceof Error ? err.name : "failed"}` };
  }
}

export type Keys = { text: string; data?: string; url?: string }[][];
const keyboard = (keys?: Keys) => (keys && keys.length > 0 ? { reply_markup: { inline_keyboard: keys.map((row) => row.map((k) => (k.url ? { text: k.text, url: k.url } : { text: k.text, callback_data: k.data }))) } } : {});
/** The message's own number, to change it later; null when it was not sent. */
export async function tell(chatId: string, html: string, keys?: Keys, replyTo?: number): Promise<number | null> {
  const sent = await callTelegram<{ message_id: number }>("sendMessage", { chat_id: chatId, text: html, parse_mode: "HTML", link_preview_options: { is_disabled: true }, ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}), ...keyboard(keys) });
  if (sent.ok) return sent.result.message_id;
  logApiError("telegram:send", new Error(sent.detail), {});
  return null;
}
export const retell = (chatId: string, messageId: number, html: string, keys?: Keys) => callTelegram("editMessageText", { chat_id: chatId, message_id: messageId, text: html, parse_mode: "HTML", link_preview_options: { is_disabled: true }, ...keyboard(keys) });
export const typing = (chatId: string) => callTelegram("sendChatAction", { chat_id: chatId, action: "typing" });
export const answerPress = (id: string, text?: string) => callTelegram("answerCallbackQuery", { callback_query_id: id, ...(text ? { text: text.slice(0, 190) } : {}) });

export async function fetchTelegramFile(fileId: string): Promise<Buffer | null> {
  const where = await callTelegram<{ file_path?: string; file_size?: number }>("getFile", { file_id: fileId });
  if (!where.ok || !where.result.file_path || (where.result.file_size ?? 0) > MAX_TELEGRAM_FILE) return null;
  // The path is Telegram's own («voice/file_12.oga»); anything that would leave it is not followed.
  if (!/^[A-Za-z0-9_\-./]{1,300}$/.test(where.result.file_path) || where.result.file_path.includes("..")) return null;
  try {
    const res = await fetch(`${TELEGRAM_BASE}/file/bot${token()}/${where.result.file_path}`, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    return bytes.length <= MAX_TELEGRAM_FILE ? bytes : null;
  } catch { return null; }
}

/**
 * THE SECRET TELEGRAM REPEATS WITH EVERY MESSAGE (the owner's «webhook με secret token»): made from
 * the key and the token that are already on the server, so there is no third one to keep, and a new
 * bot has a new one.
 */
export function webhookSecret(): string {
  return createHmac("sha256", parseEncryptionKey(process.env.INTEGRATION_ENCRYPTION_KEY)).update(`ionexa/telegram/webhook/v1:${token()}`).digest("hex");
}
export function fromTelegram(header: string | null): boolean {
  if (!token() || !header) return false;
  try { const a = Buffer.from(header), b = Buffer.from(webhookSecret()); return a.length === b.length && timingSafeEqual(a, b); } catch { return false; }
}

let told = "";
/** Where messages go, and the menu of commands in the reader's language: said once for each server that starts, when somebody connects. */
export async function openTheLine(origin: string): Promise<boolean> {
  const url = `${origin}/api/telegram/webhook`, now = `${url}#${token().slice(-6)}`;
  if (told === now) return true;
  const set = await callTelegram("setWebhook", { url, secret_token: webhookSecret(), allowed_updates: ["message", "callback_query"], max_connections: 20 });
  if (!set.ok) { logApiError("telegram:webhook", new Error(set.detail), {}); return false; }
  for (const locale of SUPPORTED_LOCALES) {
    const t = emailTranslator(locale), commands = TELEGRAM_COMMANDS.map((command) => ({ command, description: t(`telegramBot.commands.${command}`) }));
    await callTelegram("setMyCommands", { commands, scope: { type: "all_private_chats" }, language_code: locale });
    if (locale === "en") await callTelegram("setMyCommands", { commands, scope: { type: "all_private_chats" } });
  }
  told = now;
  return true;
}
