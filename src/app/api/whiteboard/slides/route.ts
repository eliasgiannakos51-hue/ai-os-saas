import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { readBoard } from "@/lib/whiteboard/board";
import { boardToDeck } from "@/lib/whiteboard/out";
import { emailTranslator } from "@/lib/email/email-locale";
import { SUPPORTED_LOCALES } from "@/i18n/constants";
import { sourceForKind } from "@/lib/my-stuff/sources";
import { recordOrigin } from "@/lib/origin/store";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** «ΣΕ ΠΑΡΟΥΣΙΑΣΗ» (docs/QUEUE.md WB50.4), behind "board-out": a saved board of the person's own becomes a presentation of theirs, by rule (lib/whiteboard/out.ts). POST { id, locale }. No model, no charge. */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("board-out", user)) || !(await isFeatureOn("whiteboard-tool", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const body = (await request.json().catch(() => null)) as { id?: unknown; locale?: unknown } | null;
  if (typeof body?.id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.id)) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  const { allowed } = await checkRateLimit({ scope: "board_slides", identifier: user.id, maxAttempts: 60, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  try {
    const { data, error } = await supabase.from("user_canvases").select("title, content").eq("id", body.id).eq("user_id", user.id).eq("kind", "whiteboard").maybeSingle();
    if (error) throw error;
    if (!data) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
    const locale = SUPPORTED_LOCALES.find((l) => l === body.locale) ?? "en", untitled = emailTranslator(locale)("dashboard.whiteboard.untitled"), made = boardToDeck(readBoard(data.content), untitled, locale);
    if (!made) return NextResponse.json({ ok: false, code: "empty" }, { status: 422 });
    const { deck, left } = made;
    const { data: row, error: notWritten } = await supabase.from("ai_presentations").insert({ user_id: user.id, title: deck.title, description: deck.title, slide_count: deck.slides.length, status: "draft", slides: deck, locale, image_source: deck.imageSource, source: "generated", credits_charged: 0 }).select("id").single();
    if (notWritten || !row) throw notWritten ?? new Error("no row");
    await recordOrigin(supabase, user, { kind: "slides", id: String(row.id) }, { kind: "whiteboard", id: body.id });
    return NextResponse.json({ ok: true, href: sourceForKind("slides")!.hrefFor(String(row.id)), slides: deck.slides.length, left });
  } catch (err) {
    logApiError("/api/whiteboard/slides", err, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
