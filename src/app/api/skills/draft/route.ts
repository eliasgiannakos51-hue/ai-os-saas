import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { chargedStep } from "@/lib/billing/charged-step";
import { workSignal } from "@/lib/work/stop";
import { isUuid } from "@/lib/projects/project";
import { resolveLanguage } from "@/lib/text/resolve-language";
import { SUPPORTED_LOCALES } from "@/i18n/constants";
import { answerAsText } from "@/lib/chat/answer-blocks";
import { MAX_SKILL_WORDS, MAX_TALK_CHARS, SKILL_MODEL, draftSkill, skillMessage, skillSystem, type SkillAsk } from "@/lib/skills/draft";
import { toSkill } from "@/lib/skills/load";

export const dynamic = "force-dynamic";
export const maxDuration = 120; // @function-limit 120

/**
 * A DRAFT OF A SKILL, from a description, from a conversation of the person's own, or from a skill
 * of theirs and what to change in it. Charged like any model call and stored nowhere: the page
 * shows it, and api/skills keeps it once the person says so.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("skills-stage", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const { allowed } = await checkRateLimit({ scope: "skills_draft", identifier: user.id, maxAttempts: 40, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  try {
    const body = (await request.json().catch(() => null)) as { words?: unknown; conversationId?: unknown; skillId?: unknown; locale?: unknown } | null;
    const words = typeof body?.words === "string" ? body.words.trim().slice(0, MAX_SKILL_WORDS) : "", ui = SUPPORTED_LOCALES.find((l) => l === body?.locale) ?? "en";
    let ask: SkillAsk | null = null;
    if (isUuid(body?.conversationId)) {
      const { data, error } = await supabase.from("chat_messages").select("role, content, created_at").eq("conversation_id", body!.conversationId as string).eq("user_id", user.id).order("created_at", { ascending: false }).limit(30);
      if (error) throw error;
      const talk = (data ?? []).reverse().map((m) => `${m.role === "user" ? "PERSON" : "ASSISTANT"}: ${answerAsText(String(m.content ?? ""))}`).join("\n\n").slice(-MAX_TALK_CHARS);
      if (talk) ask = { from: "talk", talk };
    } else if (isUuid(body?.skillId)) {
      if (words.length < 3) return NextResponse.json({ ok: false, code: "too_short" }, { status: 400 });
      const { data, error } = await supabase.from("user_skills").select("*").eq("id", body!.skillId as string).eq("user_id", user.id).maybeSingle();
      if (error) throw error;
      if (data) { const was = toSkill(data); ask = { from: "change", was: { name: was.name, whenUsed: was.whenUsed, steps: was.steps }, words }; }
    } else {
      if (words.length < 10) return NextResponse.json({ ok: false, code: "too_short" }, { status: 400 });
      ask = { from: "words", words };
    }
    if (!ask) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
    if (!anyProviderConfigured(process.env)) return NextResponse.json({ ok: false, code: "not_configured" }, { status: 503 });
    const said = ask, locale = resolveLanguage(said.from === "talk" ? said.talk : said.words, ui), signal = await workSignal(request, user);
    const step = await chargedStep({
      user, action: "skillDraft", feature: "skill_draft", model: SKILL_MODEL, route: "/api/skills/draft",
      inputChars: skillSystem(said.from, locale).length + skillMessage(said).length, fingerprint: skillMessage(said).slice(0, 2_000), metadata: { from: said.from },
      run: (costs) => draftSkill(said, locale, { userId: user.id, signal, costs }),
    });
    if (!step.ok) return step.response;
    return NextResponse.json({ ok: true, ...step.value, creditsCharged: step.creditsCharged });
  } catch (err) {
    logApiError("/api/skills/draft", err, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
