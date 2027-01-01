import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { emailTranslator } from "@/lib/email/email-locale";
import { SUPPORTED_LOCALES } from "@/i18n/constants";
import { parseAnswerBlock } from "@/lib/chat/answer-blocks";
import { readAnswerChart } from "@/lib/chat/answer-chart";
import { KEEP_AS, keepAsDeck, keepAsDocument, keepAsSheet, keptTitle, type KeepAs, type KeepWords, type Kept } from "@/lib/chat/keep-block";
import { blocksToHtml } from "@/lib/documents/writer";
import { sourceForKind } from "@/lib/my-stuff/sources";

/**
 * «ΚΡΑΤΑ ΤΟ»: a drawing, a card or a chart of an answer becomes a document, a presentation or a
 * sheet of the person's own (lib/chat/keep-block.ts). What was sent is read again here exactly as
 * the screen read it, so nothing the screen would refuse is ever stored. By code: no model is
 * asked and nothing is charged.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("chat-stage", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const { allowed } = await checkRateLimit({ scope: "chat_keep", identifier: user.id, maxAttempts: 60, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  try {
    const text = await request.text(), body = text.length <= 60_000 ? (JSON.parse(text) as { as?: unknown; block?: unknown; chart?: unknown; locale?: unknown }) : null;
    const as = (KEEP_AS as readonly unknown[]).includes(body?.as) ? (body!.as as KeepAs) : null, block = parseAnswerBlock(body?.block), chart = block ? null : readAnswerChart(body?.chart);
    if (!as || (!block && !chart)) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
    const what: Kept = block ? { block } : { chart: chart! }, locale = SUPPORTED_LOCALES.find((l) => l === body?.locale) ?? "en", say = emailTranslator(locale), w = (k: string) => say(`dashboard.chat.keep.words.${k}`);
    const words: KeepWords = { servings: w("servings"), minutes: w("minutes"), amount: w("amount"), unit: w("unit"), ingredient: w("ingredient"), step: w("step"), when: w("when"), what: w("what"), note: w("note"), question: w("question"), answer: w("answer"), from: w("from"), to: w("to"), label: w("label"), value: w("value"), source: w("source") };
    const title = keptTitle(what).slice(0, 120);
    const made =
      as === "document"
        ? await supabase.from("user_documents").insert({ user_id: user.id, title, content: { html: blocksToHtml(keepAsDocument(what, words)), source: "chat", locale } }).select("id").single()
        : as === "sheet"
          ? await supabase.from("user_sheets").insert({ user_id: user.id, title, books: { 1: keepAsSheet(what, words) } }).select("id").single()
          : await (async () => {
              const deck = keepAsDeck(what, words, locale);
              return supabase.from("ai_presentations").insert({ user_id: user.id, title: deck.title, description: title, slide_count: deck.slides.length, status: "draft", slides: deck, locale, image_source: deck.imageSource, source: "generated", credits_charged: 0 }).select("id").single();
            })();
    if (made.error || !made.data) throw made.error ?? new Error("no row");
    const kind = as === "document" ? "document" : as === "sheet" ? "sheets" : "slides";
    return NextResponse.json({ ok: true, href: sourceForKind(kind)!.hrefFor(String(made.data.id)) });
  } catch (err) {
    if (err instanceof SyntaxError) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
    logApiError("/api/chat/keep", err, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
