import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { AI_CONDUCT_EL } from "@/lib/ai-conduct";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { runCompletion } from "@/lib/ai/providers/complete";
import { chargedStep, type StepOutcome } from "@/lib/billing/charged-step";
import { PRIVATE_MAX_TOKENS, PRIVATE_MODEL, privateChars, privateMessages, privateSystem, readPrivate } from "@/lib/chat/private";
import { languageNameFor } from "@/lib/text/language-name";
import { resolveLanguage } from "@/lib/text/resolve-language";
import { SUPPORTED_LOCALES } from "@/i18n/constants";
import { workSignal } from "@/lib/work/stop";
import { modelTextFrom, truncationNotice } from "@/lib/verification/truncation";

export const dynamic = "force-dynamic";
export const maxDuration = 120; // @function-limit 120

/**
 * AN ANSWER IN A PRIVATE TALK (docs/QUEUE.md PAR-10; lib/chat/private.ts), behind "private-chat".
 * NOTHING THAT WAS SAID IS WRITTEN ANYWHERE: no table is named here, a fault is logged without the words, and the
 * charge carries none of them. Charged like any model call, by what it used.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("private-chat", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const { allowed } = await checkRateLimit({ scope: "private_chat", identifier: user.id, maxAttempts: 120, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  try {
    const raw = await request.text(), body = raw.length <= 400_000 ? (JSON.parse(raw) as { talk?: unknown; locale?: unknown }) : null, talk = readPrivate(body?.talk);
    if (!talk) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
    if (!anyProviderConfigured(process.env)) return NextResponse.json({ ok: false, code: "not_configured" }, { status: 503 });
    const ui = SUPPORTED_LOCALES.find((l) => l === body?.locale) ?? "en", question = talk[talk.length - 1].text, locale = resolveLanguage(question, ui), system = privateSystem(languageNameFor(locale), AI_CONDUCT_EL), signal = await workSignal(request, user);
    const step = await chargedStep<string>({
      user, action: "chatMessage", feature: "chat_private", model: PRIVATE_MODEL, route: "/api/chat/private",
      // A fingerprint is a hash of it (lib/ai-circuit-breaker.ts), never the words.
      inputChars: privateChars(system, talk), fingerprint: `${talk.length}:${question}`, metadata: { turns: talk.length },
      run: async (costs): Promise<StepOutcome<string>> => {
        const outcome = await runCompletion(
          {
            purpose: "chat",
            model: PRIVATE_MODEL,
            maxTokens: PRIVATE_MAX_TOKENS,
            system: [{ type: "text", text: system }],
            messages: privateMessages(talk),
          },
          { userId: user.id, signal },
        );
        if (!outcome.ok) return { ok: false, kind: outcome.kind === "aborted" ? "aborted" : "provider", detail: outcome.kind };
        costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
        // An answer that was cut at its most is shown, and says that it was cut.
        const made = modelTextFrom({ text: outcome.text, stopReason: outcome.stopReason }), text = made.text.trim();
        return text ? { ok: true, value: made.truncated ? `${text}\n\n${truncationNotice(locale)}` : text } : { ok: false, kind: "unusable", detail: "empty" };
      },
    });
    return step.ok ? NextResponse.json({ ok: true, answer: step.value, creditsCharged: step.creditsCharged }) : step.response;
  } catch (err) {
    if (err instanceof SyntaxError) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
    logApiError("/api/chat/private", err, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
