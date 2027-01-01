import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { chargedStep } from "@/lib/billing/charged-step";
import { TRANSLATE_MODEL } from "@/lib/translate/translate-prompt";
import { translateAs } from "@/lib/translate/translate-call";
import { CARD_LANGUAGES, MOST_LANGUAGES, missingIn, spoken, type Others } from "@/lib/business/other-languages";
import { menuChars, menuSystem, piecesOf } from "@/lib/business/menu-words";
import { cleanProfile } from "@/lib/business/profile";
import { workSignal } from "@/lib/work/stop";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // @function-limit 300

/**
 * WHAT IS STILL IN ONE LANGUAGE, INTO THE OTHERS (lib/business/other-languages.ts). POST { profile, languages }:
 * the profile as it is on the page, which may not have been saved yet. Only what has no translation is
 * sent and paid, in one charge for all the languages. Nothing is written here: the page puts the
 * answers in and saves as it saves every word, and a word its owner corrects is theirs.
 */
export async function POST(request: Request) {
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("business-profile", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const body = (await request.json().catch(() => null)) as { profile?: unknown; languages?: unknown } | null, p = cleanProfile(body?.profile), own = spoken(p, "el");
  const languages = [...new Set(Array.isArray(body?.languages) ? body.languages : [])].filter((l): l is string => (CARD_LANGUAGES as readonly unknown[]).includes(l) && l !== own).slice(0, MOST_LANGUAGES).filter((l) => missingIn(p, l).length > 0);
  if (!languages.length) return NextResponse.json({ ok: false, code: "nothing" }, { status: 400 });
  if (!anyProviderConfigured(process.env)) return NextResponse.json({ ok: false, code: "not_configured" }, { status: 503 });
  const { allowed } = await checkRateLimit({ scope: "business_translate", identifier: user.id, maxAttempts: 30, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  try {
    const signal = await workSignal(request, user);
    const step = await chargedStep<Others>({
      user, action: "documentTranslate", feature: "business_translate", model: TRANSLATE_MODEL, route: "/api/business/translate",
      inputChars: menuChars(p, languages), fingerprint: JSON.stringify(languages.map((l) => [l, missingIn(p, l)])).slice(0, 4_000), metadata: { languages },
      run: async (costs) => {
        const done = await Promise.all(languages.map(async (target) => {
          const phrases = missingIn(p, target);
          return { target, phrases, out: await translateAs({ pieces: piecesOf(phrases), target, system: menuSystem(target, p.name), costs, userId: user.id, signal }) };
        }));
        const failed = done.find((d) => !d.out.ok)?.out;
        const other: Others = {};
        for (const d of done) if (d.out.ok) { const list = d.out.value; other[d.target] = Object.fromEntries(d.phrases.flatMap((s, i) => (typeof list[i] === "string" && list[i] ? [[s, list[i] as string]] : []))); }
        // What came back is kept, also when one language did not.
        if (Object.values(other).some((g) => Object.keys(g).length > 0)) return { ok: true, value: other };
        return failed && !failed.ok ? { ok: false, kind: failed.kind, detail: failed.detail } : { ok: false, kind: "unusable", detail: "no phrase came back" };
      },
    });
    return step.ok ? NextResponse.json({ ok: true, other: step.value, creditsCharged: step.creditsCharged }) : step.response;
  } catch (err) {
    logApiError("/api/business/translate", err, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
