import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { businessWords } from "@/lib/business/store";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { chargedStep } from "@/lib/billing/charged-step";
import { isSupportedTargetLocale } from "@/lib/documents/translation";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { MAX_FILE_CHARS_TO_TRANSLATE, charsOf, isLanguage, isTranslationKind, readPieces, readTranslation } from "@/lib/translate/keep";
import { cleanGlossaryTerms } from "@/lib/translate/text-source";
import { translateMarkedPieces } from "@/lib/translate/translate-call";
import { TRANSLATE_MODEL, isTranslateStyle, markedInputChars } from "@/lib/translate/translate-prompt";
import { workSignal } from "@/lib/work/stop";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // @function-limit 300

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** One for each piece, in order; null where none came back. */
type Answers = (string | null)[];
const refuse = (code: string, status: number, more: Record<string, unknown> = {}) => NextResponse.json({ ok: false, code, ...more }, { status });

/**
 * THE WORDS OF A TEXT OR A FILE, INTO ONE LANGUAGE (the owner's «14. TRANSLATE»),
 * behind the switch "translate-stage". The browser took the words out of the file
 * (lib/translate/office.ts, lib/translate/pdf.ts) and puts the answers back in it; the
 * file itself does not come here.
 *
 * ONE LANGUAGE A REQUEST. Five languages are five requests, each with its own hold
 * and its own charge: one that fails takes nothing from the others, and «Stop» stops
 * what has not been asked yet.
 */
export async function POST(request: Request) {
  if (!anyProviderConfigured(process.env)) return refuse("not_configured", 503);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  if (!(await isFeatureOn("translate-stage", user))) return refuse("not_enabled", 404);
  const work = await workSignal(request, user);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const pieces = readPieces(body?.pieces);
  if (!pieces) return refuse("nothing_to_translate", 400);
  const { target, from, style, kind } = body!;
  const glossary = cleanGlossaryTerms(body!.glossary);
  if (!isSupportedTargetLocale(target) || !isLanguage(from) || !isTranslateStyle(style) || !isTranslationKind(kind) || glossary === null) return refuse("invalid_request", 400);
  if (target === from) return refuse("same_language", 400);
  const chars = charsOf(pieces);
  if (chars > MAX_FILE_CHARS_TO_TRANSLATE) return refuse("too_long", 413, { chars, limit: MAX_FILE_CHARS_TO_TRANSLATE });
  const id = typeof body!.id === "string" && UUID.test(body!.id) ? body!.id : null;
  const fileId = typeof body!.fileId === "string" && UUID.test(body!.fileId) ? body!.fileId : null;
  const title = (typeof body!.title === "string" ? body!.title.replace(/\s+/g, " ").trim() : "").slice(0, 200) || pieces[0].text.replace(/<\/?\d+>/g, "").slice(0, 60);

  try {
    // The words their customers already see elsewhere (lib/business/other-languages.ts), so that one dish has one name.
    const known = await businessWords(supabase, user.id, target, pieces.map((p) => p.text).join("\n"));
    const step = await chargedStep<Answers>({
      user,
      action: "documentTranslate",
      feature: "text_translate",
      model: TRANSLATE_MODEL,
      inputChars: markedInputChars(pieces, target, style, glossary) + known.length,
      fingerprint: `${target}:${pieces.length}:${pieces[0].text}:${pieces[pieces.length - 1].text}`,
      route: "/api/translate/pieces",
      metadata: { from, target, kind, pieces: pieces.length, style },
      run: async (costs) => {
        const out = await translateMarkedPieces({ pieces, target, style, glossary, known, costs, userId: user.id, signal: work });
        if (!out.ok) return { ok: false, kind: out.kind, detail: out.detail };
        return out.unanswered >= pieces.length ? { ok: false, kind: "unusable", detail: "no piece came back" } : { ok: true, value: out.value };
      },
    });
    if (!step.ok) return step.response;

    // KEPT, so that it opens again. Before 20270102030000_user_translations.sql is run there is
    // nowhere: the answer is on the screen either way, and the screen says it is not kept.
    const list = step.value;
    let saved: string | null = null;
    if (id) {
      const { data: row, error } = await supabase.from("user_translations").select("*").eq("id", id).eq("user_id", user.id).maybeSingle();
      const was = readTranslation(row);
      if (error) logApiError("/api/translate/pieces", error, { stage: "read" });
      else if (was && was.pieces.length === pieces.length) {
        const { error: saveError } = await supabase.from("user_translations").update({ results: { ...was.results, [target]: list }, style }).eq("id", id).eq("user_id", user.id);
        if (saveError) logApiError("/api/translate/pieces", saveError, { stage: "save" });
        else saved = id;
      }
    } else {
      const { data: row, error } = await supabase.from("user_translations").insert({ user_id: user.id, title, kind, file_id: fileId, from_language: from, style, pieces, results: { [target]: list } }).select("id").maybeSingle();
      if (error) logApiError("/api/translate/pieces", error, { stage: "save" });
      else saved = (row?.id as string | undefined) ?? null;
    }
    return NextResponse.json({ ok: true, id: saved, target, translations: list, creditsCharged: step.creditsCharged });
  } catch (err) {
    logApiError("/api/translate/pieces", err);
    return refuse("failed", 500);
  }
}
