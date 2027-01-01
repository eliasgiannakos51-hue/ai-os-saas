import { NextResponse } from "next/server";
import { randomInt } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { loadProfile } from "@/lib/business/store";
import { slugOf } from "@/lib/business/card";

export const dynamic = "force-dynamic";

/**
 * «PUBLISH» THE CARD, OR TAKE IT BACK (lib/business/card.ts). POST { on: true } gives it an address
 * made of its name the first time, and the same one ever after; { on: false } and the address
 * answers 404 from that moment. No model, no charge.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { on?: unknown } | null;
  if (typeof body?.on !== "boolean") return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("business-profile", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const { allowed } = await checkRateLimit({ scope: "business_card", identifier: user.id, maxAttempts: 30, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  try {
    const stored = await loadProfile(supabase, user.id);
    if (!stored.ready) return NextResponse.json({ ok: false, code: "not_ready" }, { status: 503 });
    if (body.on && !stored.profile.name) return NextResponse.json({ ok: false, code: "no_name" }, { status: 409 });
    if (!body.on && !stored.slug) return NextResponse.json({ ok: true, slug: null, published: false });
    const admin = createAdminClient(), base = slugOf(stored.profile.name);
    // The first one free: fournos-tis-geitonias, and with two more digits each time it is somebody else's.
    for (let i = 0; i < 6; i++) {
      const slug = stored.slug ?? (i === 0 ? base : `${base}-${randomInt(10 ** i, 10 ** (i + 1))}`);
      const { error } = await admin.from("business_profiles").update({ card_slug: slug, card_published: body.on }).eq("user_id", user.id);
      if (!error) return NextResponse.json({ ok: true, slug, published: body.on });
      if (error.code !== "23505" || stored.slug) throw error;
    }
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  } catch (err) {
    logApiError("/api/business/card", err, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
