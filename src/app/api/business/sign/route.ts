import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { blocksToHtml } from "@/lib/documents/writer";
import { loadProfile } from "@/lib/business/store";
import { signBlocks } from "@/lib/business/sign";
import { SUPPORTED_LOCALES } from "@/i18n/constants";

export const dynamic = "force-dynamic";

/** «Η ΠΙΝΑΚΙΔΑ» (docs/MASTER.md, Part 18 §5.7): the price list in every language of the profile, as a document of the person's own, to be printed, changed or downloaded there. No model and no charge: every word is already written. */
export async function POST(request: Request) {
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("business-profile", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const { allowed } = await checkRateLimit({ scope: "business_sign", identifier: user.id, maxAttempts: 30, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  const body = (await request.json().catch(() => null)) as { title?: unknown; locale?: unknown } | null;
  try {
    const { profile, ready } = await loadProfile(supabase, user.id);
    if (!ready) return NextResponse.json({ ok: false, code: "not_ready" }, { status: 503 });
    const page = (SUPPORTED_LOCALES as readonly unknown[]).includes(body?.locale) ? (body!.locale as string) : "el", blocks = signBlocks(profile, page);
    if (!blocks.length) return NextResponse.json({ ok: false, code: "no_prices" }, { status: 409 });
    const title = (typeof body?.title === "string" ? body.title.replace(/\s+/g, " ").trim().slice(0, 120) : "") || profile.name || "—";
    const { data, error } = await supabase.from("user_documents").insert({ user_id: user.id, title, content: { html: blocksToHtml(blocks) } }).select("id").single();
    if (error) throw error;
    return NextResponse.json({ ok: true, id: data.id });
  } catch (err) {
    logApiError("/api/business/sign", err, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
