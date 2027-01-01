import { NextResponse, after } from "next/server";
import { logApiError } from "@/lib/log-error";
import { getSiteUrl } from "@/lib/site-url";
import { checkRateLimit } from "@/lib/rate-limit";
import { chatIdFingerprint } from "@/lib/telegram/identity";
import { fromTelegram } from "@/lib/telegram/bot-api";
import { readUpdate } from "@/lib/telegram/update";
import { answerUpdate } from "@/lib/telegram/talk";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // @function-limit 300

/**
 * WHERE TELEGRAM BRINGS WHAT WAS WRITTEN TO THE BOT (the owner's «24», part 2, «webhook με secret
 * token»). There is no session: who asks is proved by the secret Telegram repeats
 * (src/lib/telegram/bot-api.ts), and whose account it is by the chat that its owner connected
 * (src/lib/telegram/talk.ts). Anything else is told nothing.
 *
 * It says «received» at once and answers after: Telegram sends again what is not received in time,
 * and an answer takes longer than it waits.
 */
export async function POST(request: Request) {
  if (!fromTelegram(request.headers.get("x-telegram-bot-api-secret-token"))) return new NextResponse(null, { status: 404 });
  const raw = await request.text().catch(() => "");
  let update: ReturnType<typeof readUpdate> = null;
  try { if (raw.length <= 200_000) update = readUpdate(JSON.parse(raw)); } catch { /* not an update: received, and nothing to do */ }
  // One chat, three hundred an hour: more than anybody writes, and past it nothing is even looked up.
  if (update) {
    const limit = await checkRateLimit({ scope: "telegram_webhook", identifier: chatIdFingerprint(update.chatId), maxAttempts: 300, windowMinutes: 60 });
    if (!limit.allowed) update = null;
  }
  const found = update, origin = getSiteUrl().replace(/\/$/, "");
  if (found) after(() => answerUpdate(found, origin).catch((err) => logApiError("/api/telegram/webhook", err, {})));
  return NextResponse.json({ ok: true });
}
