import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { LEAST_WORDS, MOST_PICTURE_BYTES, MOST_QUOTED, pageOf, words } from "@/lib/reports/rules";
import { keepPicture, keepReport } from "@/lib/reports/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * «ΠΡΟΒΛΗΜΑ;» and what was wrong with an answer of Chat (docs/QUEUE.md H41.3, H41.4), from somebody
 * signed in. POST { kind: "problem", body, page, picture? } or { kind: "answer", body, messageId, mayRead }.
 *
 * AN ANSWER IS READ ONLY IF ITS PERSON SAID SO: without the tick the owner gets their words and not
 * the conversation. With it, this one answer, read here from the account's own row and not from what
 * was sent. No model, no charge.
 */
export async function POST(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > MOST_PICTURE_BYTES * 1.4 + 20_000) return NextResponse.json({ ok: false, code: "too_large" }, { status: 413 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("help-desk", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const kind = body?.kind === "answer" ? "answer" : body?.kind === "problem" ? "problem" : null, said = words(body?.body);
  if (!kind) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  if (said.length < (kind === "answer" ? 1 : LEAST_WORDS)) return NextResponse.json({ ok: false, code: "too_short" }, { status: 400 });
  const { allowed } = await checkRateLimit({ scope: "report", identifier: user.id, maxAttempts: 20, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  try {
    let quoted = "";
    if (kind === "answer" && body?.mayRead === true && typeof body.messageId === "string") {
      const { data } = await supabase.from("chat_messages").select("content").eq("id", body.messageId).eq("user_id", user.id).eq("role", "assistant").maybeSingle();
      quoted = typeof data?.content === "string" ? data.content.slice(0, MOST_QUOTED) : "";
    }
    const picture = kind === "problem" && typeof body?.picture === "string" && body.picture ? await keepPicture(user.id, body.picture) : "";
    if (picture === null) return NextResponse.json({ ok: false, code: "bad_picture" }, { status: 400 });
    const kept = await keepReport({ kind, user, body: said, page: pageOf(body?.page), quoted, picture, device: request.headers.get("user-agent") ?? "" });
    return kept === "kept" ? NextResponse.json({ ok: true }) : NextResponse.json({ ok: false, code: "not_ready" }, { status: 503 });
  } catch (err) {
    logApiError("/api/reports", err, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
