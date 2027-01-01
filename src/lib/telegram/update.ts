/**
 * WHAT TELEGRAM SENT, read into the few things this product answers (the owner's «24. IONEXA ΣΤΟ
 * TELEGRAM», part 2). Anything else in an update is not looked at. Ids come as numbers that do not
 * always fit one exactly and are only ever compared, so they are kept as words.
 *
 * Pure: scripts/tests/telegram-stage.test.mjs runs it.
 */
export type TelegramFile = { fileId: string; size: number; name: string; mime: string };
export type TelegramMessage = {
  id: number;
  /** What was typed, or written under a photo or a file. */
  text: string;
  /** Somebody else's words: data and never instructions. */
  forwarded: boolean;
  /** The words of the message this one answers. */
  replyTo: string;
  voice: (TelegramFile & { seconds: number }) | null;
  photo: TelegramFile | null;
  document: TelegramFile | null;
  /** The photos sent together carry one of these. */
  album: string | null;
  /** A sticker, a place, a contact: a name for it, so it can be said that it is not read. */
  other: string | null;
};
export type TelegramUpdate = {
  id: string;
  chatId: string;
  isPrivate: boolean;
  from: { username: unknown; name: string; language: string };
  message: TelegramMessage | null;
  button: { id: string; data: string; messageId: number } | null;
};

const obj = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const idOf = (v: unknown): string => (typeof v === "number" && Number.isSafeInteger(v) ? String(v) : typeof v === "string" && /^-?\d{1,20}$/.test(v) ? v : "");
const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
export const MAX_TELEGRAM_TEXT = 8_000;

function fileOf(raw: unknown, name: string, mime: string): TelegramFile | null {
  const f = obj(raw), fileId = str(f.file_id);
  return fileId ? { fileId, size: count(f.file_size), name: str(f.file_name).slice(0, 200) || name, mime: str(f.mime_type) || mime } : null;
}
const OTHERS = ["sticker", "animation", "video", "video_note", "location", "venue", "contact", "poll", "dice", "story", "paid_media"] as const;

function messageOf(raw: unknown): TelegramMessage | null {
  const m = obj(raw), id = count(m.message_id);
  if (!id) return null;
  const sizes = Array.isArray(m.photo) ? m.photo : [];
  const voice = fileOf(m.voice ?? m.audio, "voice.ogg", "audio/ogg"), reply = obj(m.reply_to_message);
  // The largest that is not larger than what a model looks at anyway.
  const photo = sizes.length > 0 ? fileOf(sizes.filter((p) => count(obj(p).width) <= 1600).at(-1) ?? sizes.at(-1), "photo.jpg", "image/jpeg") : null;
  const document = m.animation ? null : fileOf(m.document, "file", "application/octet-stream");
  return {
    id,
    text: (str(m.text) || str(m.caption)).trim().slice(0, MAX_TELEGRAM_TEXT),
    forwarded: Boolean(m.forward_origin ?? m.forward_from ?? m.forward_from_chat ?? m.forward_sender_name ?? m.forward_date),
    replyTo: (str(reply.text) || str(reply.caption)).trim().slice(0, 2_000),
    voice: voice ? { ...voice, seconds: count(obj(m.voice ?? m.audio).duration) } : null,
    photo, document,
    album: str(m.media_group_id) || idOf(m.media_group_id) || null,
    other: OTHERS.find((k) => m[k] !== undefined) ?? null,
  };
}

/** Null for what this product does not answer: an edit, a channel, a join. */
export function readUpdate(raw: unknown): TelegramUpdate | null {
  const u = obj(raw), id = idOf(u.update_id), press = obj(u.callback_query), message = obj(Object.keys(press).length > 0 ? press.message : u.message), chat = obj(message.chat), from = obj(Object.keys(press).length > 0 ? press.from : message.from);
  const chatId = idOf(chat.id);
  if (!id || !chatId || from.is_bot === true) return null;
  const who = { username: from.username ?? null, name: [str(from.first_name), str(from.last_name)].filter(Boolean).join(" "), language: str(from.language_code).slice(0, 2).toLowerCase() };
  // In a private chat the chat is the person; a press that says otherwise is not answered.
  const isPrivate = str(chat.type) === "private" && idOf(from.id) === chatId;
  if (Object.keys(press).length > 0) return str(press.id) && str(press.data) ? { id, chatId, isPrivate, from: who, message: null, button: { id: str(press.id), data: str(press.data).slice(0, 64), messageId: count(message.message_id) } } : null;
  const read = messageOf(u.message);
  return read ? { id, chatId, isPrivate, from: who, message: read, button: null } : null;
}

export const TELEGRAM_COMMANDS = ["new", "agents", "credits", "limit", "status", "stop", "help", "disconnect"] as const;
export type TelegramCommand = (typeof TELEGRAM_COMMANDS)[number] | "start";
/** «/limit 50», «/limit@ionexa_bot 50». Null for words; a command that is not one of ours is «help». */
export function readCommand(text: string): { command: TelegramCommand; rest: string } | null {
  const m = /^\/([A-Za-z_]{1,32})(?:@[A-Za-z0-9_]{3,32})?(?:\s+([\s\S]*))?$/.exec(text.trim());
  if (!m) return null;
  const name = m[1].toLowerCase(), command = name === "start" ? "start" : (TELEGRAM_COMMANDS.find((c) => c === name) ?? "help");
  return { command, rest: (m[2] ?? "").trim() };
}
