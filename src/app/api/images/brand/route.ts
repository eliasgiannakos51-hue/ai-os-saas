import { NextResponse } from "next/server";
import sharp from "sharp";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFeatureOn } from "@/lib/flags/flags";
import { brandOf, logoPath, logoUrl } from "@/lib/images/brand-kit";
import { refuse } from "@/lib/images/image-access";
import { IMAGE_BUCKET } from "@/lib/images/image-studio";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** THE BRAND KIT of the Image tool (lib/images/brand-kit.ts), behind the switch "image-stage", or "business-profile", whose page keeps the same logo: the name and colours Ionexa remembers, and the logo. Reads and stores; charges nothing. */
async function who() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { refused: refuse("not_signed_in", 401) };
  if (!(await isFeatureOn("image-stage", user)) && !(await isFeatureOn("business-profile", user))) return { refused: refuse("not_enabled", 404) };
  return { supabase, user };
}

export async function GET() {
  const me = await who();
  if (me.refused) return me.refused;
  const brand = await brandOf(me.supabase, me.user.id);
  return NextResponse.json({ ok: true, name: brand.name, colours: brand.colours.map((c) => ({ said: c.said, hex: c.hex })), logo: await logoUrl(me.user.id) });
}

export async function POST(request: Request) {
  const me = await who();
  if (me.refused) return me.refused;
  const { allowed } = await checkRateLimit({ scope: "brand_logo", identifier: me.user.id, maxAttempts: 30, windowMinutes: 60 });
  if (!allowed) return refuse("rate_limited", 429);
  const body = (await request.json().catch(() => null)) as { logo?: unknown } | null;
  const m = typeof body?.logo === "string" && body.logo.length <= 4_000_000 ? /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(body.logo) : null;
  if (!m) return refuse("unreadable_picture", 400);
  let png: Buffer;
  try {
    png = await sharp(Buffer.from(m[1], "base64"), { limitInputPixels: 50_000_000 }).rotate().resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true }).png().toBuffer();
  } catch {
    return refuse("unreadable_picture", 400);
  }
  const { error } = await createAdminClient().storage.from(IMAGE_BUCKET).upload(logoPath(me.user.id), png, { contentType: "image/png", upsert: true });
  if (error) {
    logApiError("/api/images/brand", error, { stage: "store" });
    return refuse("store_failed", 502);
  }
  return NextResponse.json({ ok: true, logo: await logoUrl(me.user.id) });
}

export async function DELETE() {
  const me = await who();
  if (me.refused) return me.refused;
  const { error } = await createAdminClient().storage.from(IMAGE_BUCKET).remove([logoPath(me.user.id)]);
  if (!error) return NextResponse.json({ ok: true });
  logApiError("/api/images/brand", error, { stage: "remove" });
  return refuse("delete_failed", 502);
}
