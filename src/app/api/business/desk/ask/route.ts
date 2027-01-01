import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/get-client-ip";
import { logApiError } from "@/lib/log-error";
import { requireJsonBody } from "@/lib/security/cross-site";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { chargedStep } from "@/lib/billing/charged-step";
import { resolveLanguage } from "@/lib/text/resolve-language";
import { languageNameFor } from "@/lib/text/language-name";
import { SUPPORTED_LOCALES } from "@/i18n/constants";
import { DESK_MODEL, answerFrom } from "@/lib/business/desk-answer";
import { deskChars, deskSystem, readBefore, readQuestion } from "@/lib/business/desk";
import { MOST_UNKNOWN, frontOf } from "@/lib/business/desk-store";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // @function-limit 60

// @service-role-justified public — a customer has no session; the card's address is looked up first (lib/business/desk-store.ts frontOf), and only what its owner published about their business is read.
/**
 * A QUESTION ON THE CARD (src/components/business/card-desk.tsx), with no account, answered from the
 * profile and from nothing else. The card's owner pays for it, up to as many a day as they set.
 *
 * WHATEVER KEEPS IT FROM ANSWERING, the one who asked is told only to ask the shop: that an account
 * has no credits, or that the day's questions are over, is its owner's business. What was not in the
 * profile is kept, its words alone, for the owner to write down.
 */
export async function POST(request: Request) {
  const no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
  if (requireJsonBody(request)) return no("unsupported_media_type", 415);
  if (Number(request.headers.get("content-length") ?? 0) > 16_000) return no("too_long", 413);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null, question = readQuestion(body?.question), before = readBefore(body?.before);
  if (!body || typeof body.slug !== "string" || question.length < 2) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  const place = await checkRateLimit({ scope: "card_question_ip", identifier: getClientIp(request), maxAttempts: 20, windowMinutes: 60 });
  if (!place.allowed) return no("rate_limited", 429);
  try {
    const front = await frontOf(body.slug);
    if (!front?.desk.answers) return no("not_found", 404);
    const day = await checkRateLimit({ scope: "card_question_owner", identifier: front.owner.id, maxAttempts: front.desk.daily, windowMinutes: 24 * 60 });
    if (!day.allowed || !anyProviderConfigured(process.env)) return no("ask_shop", 503);
    const ui = (SUPPORTED_LOCALES as readonly unknown[]).includes(body.locale) ? (body.locale as string) : "el", locale = resolveLanguage(question, ui);
    const system = deskSystem({ ...front.profile, tone: "", colours: [] }, languageNameFor(locale), new Date());
    const step = await chargedStep({
      user: front.owner, action: "cardAnswer", feature: "business_answer", model: DESK_MODEL, route: "/api/business/desk/ask",
      inputChars: deskChars(system, question, before), fingerprint: JSON.stringify([question, before.length, getClientIp(request)]), metadata: {},
      run: (costs) => answerFrom({ system, question, before, profile: front.profile, userId: front.owner.id, costs }),
    });
    if (!step.ok) return no("ask_shop", 503);
    if (step.value !== null) return NextResponse.json({ ok: true, answer: step.value });
    await keepUnknown(front.owner.id, question);
    return NextResponse.json({ ok: true, answer: null });
  } catch (err) {
    logApiError("/api/business/desk/ask", err, {});
    return no("failed", 500);
  }
}

/** Its words, once, and never more than the last fifty. */
async function keepUnknown(userId: string, question: string): Promise<void> {
  const admin = createAdminClient(), { data } = await admin.from("business_unanswered").select("id, question").eq("user_id", userId).order("created_at", { ascending: false }).limit(MOST_UNKNOWN);
  if ((data ?? []).some((r) => String(r.question) === question)) return;
  const { error } = await admin.from("business_unanswered").insert({ user_id: userId, question });
  if (error) { logApiError("/api/business/desk/ask", error, { userId, stage: "unknown" }); return; }
  const over = (data ?? []).slice(MOST_UNKNOWN - 1).map((r) => String(r.id));
  if (over.length) await admin.from("business_unanswered").delete().eq("user_id", userId).in("id", over);
}
