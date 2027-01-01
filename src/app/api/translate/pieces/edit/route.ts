import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { chargedStep } from "@/lib/billing/charged-step";
import { isSupportedTargetLocale } from "@/lib/documents/translation";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { cleanGlossaryTerms } from "@/lib/translate/text-source";
import { translateParagraphEdit } from "@/lib/translate/translate-call";
import { MAX_TRANSLATE_EDIT_INSTRUCTION_CHARS, TRANSLATE_MODEL, isTranslateStyle, translateEditInputChars } from "@/lib/translate/translate-prompt";
import { workSignal } from "@/lib/work/stop";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // @function-limit 60

const MAX_PARAGRAPH = 6_000;
const refuse = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });

/**
 * ONE PARAGRAPH OF A TRANSLATION, CHANGED WITH WORDS («πάτημα παράγραφου →
 * φωτίζεται και στις δύο σελίδες + αλλάζει μόνο αυτή»). Only that paragraph is sent,
 * with the original beside it so that the change stays true to it; the marks of its
 * bold and its links travel with it. The browser keeps the answer
 * (api/translate/[id]).
 */
export async function POST(request: Request) {
  if (!anyProviderConfigured(process.env)) return refuse("not_configured", 503);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  if (!(await isFeatureOn("translate-stage", user))) return refuse("not_enabled", 404);
  const work = await workSignal(request, user);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const instruction = typeof body?.instruction === "string" ? body.instruction.trim() : "";
  const paragraph = typeof body?.paragraph === "string" ? body.paragraph.trim() : "";
  const original = typeof body?.original === "string" ? body.original.trim() : "";
  const glossary = cleanGlossaryTerms(body?.glossary);
  const { target, style } = body ?? {};
  if (!instruction || !paragraph || !isSupportedTargetLocale(target) || !isTranslateStyle(style) || glossary === null) return refuse("invalid_request", 400);
  if (instruction.length > MAX_TRANSLATE_EDIT_INSTRUCTION_CHARS || paragraph.length > MAX_PARAGRAPH || original.length > MAX_PARAGRAPH) return refuse("too_long", 413);
  try {
    const step = await chargedStep<string>({
      user,
      action: "textTranslateEdit",
      feature: "text_translate_edit",
      model: TRANSLATE_MODEL,
      inputChars: translateEditInputChars(target, paragraph, instruction, style, glossary, original),
      fingerprint: `${target}:${paragraph}:${instruction}`,
      route: "/api/translate/pieces/edit",
      metadata: { target, style },
      run: async (costs) => {
        const out = await translateParagraphEdit({ target, style, paragraph, original, instruction, glossary, costs, userId: user.id, signal: work });
        return out.ok ? { ok: true, value: out.text } : out;
      },
    });
    if (!step.ok) return step.response;
    return NextResponse.json({ ok: true, text: step.value, creditsCharged: step.creditsCharged });
  } catch (err) {
    logApiError("/api/translate/pieces/edit", err);
    return refuse("failed", 500);
  }
}
