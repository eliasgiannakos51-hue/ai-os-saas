import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { IMAGE_ROW_COLUMNS, UUID, claimImage, everyPath, imageGate, refuse, releaseImage, removePictures, showImages, type ImageRow } from "@/lib/images/image-access";
import { earlierOf, readVariants, type ImageVariant } from "@/lib/images/image-studio";
import { readLayers } from "@/lib/images/layers";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * THE PERSON DELETES ONE OF THEIR IMAGES (MASTER 16, package 19), behind
 * the switch "image-studio": the row and every picture it names — the
 * four, their largest sizes and every picture a change replaced
 * (lib/images/image-access.ts, everyPath). The pictures go FIRST: the
 * other order would leave files in the bucket that nothing points at.
 * The owner's row only; 404 for anybody else's, never 403.
 */
export async function DELETE(_request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  if (!UUID.test(id)) return refuse("not_found", 404);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  const gate = await imageGate(user);
  if (gate instanceof NextResponse) return gate;
  try {
    const { data, error } = await supabase
      .from("generated_images")
      .select(IMAGE_ROW_COLUMNS)
      .eq("id", id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (error) throw error;
    if (!data) return refuse("not_found", 404);
    const row = data as ImageRow;
    if (!(await removePictures(everyPath(readVariants(row.variants, user.id))))) return refuse("delete_failed", 502);
    const { error: deleteError } = await supabase.from("generated_images").delete().eq("id", id).eq("user_id", user.id);
    if (deleteError) {
      logApiError("/api/images/[id]", deleteError, { stage: "delete_row" });
      return refuse("delete_failed", 500);
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    logApiError("/api/images/[id]", err);
    return refuse("failed", 500);
  }
}

/**
 * WHAT A PICTURE CARRIES AND WHICH OF ITS EARLIER ONES IS SHOWN, on the approved screen
 * (the switch "image-stage"): `layers`, the words and the logo on top
 * (lib/images/layers.ts); or `back`, one of the pictures a change replaced, which takes
 * the place of the one that is there and leaves it among them. Charges nothing.
 */
export async function PATCH(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  if (!UUID.test(id)) return refuse("not_found", 404);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  if (!(await isFeatureOn("image-stage", user))) return refuse("not_enabled", 404);
  const { allowed } = await checkRateLimit({ scope: "image_layers", identifier: user.id, maxAttempts: 600, windowMinutes: 60 });
  if (!allowed) return refuse("rate_limited", 429);
  const body = (await request.json().catch(() => null)) as { variant?: unknown; layers?: unknown; back?: unknown } | null;
  const layers = body?.layers === undefined ? undefined : readLayers(body.layers);
  if (layers === null || (layers === undefined && !Number.isInteger(body?.back))) return refuse("invalid_body", 400);
  // One writer at a time: a change that is being made rewrites the same list.
  if (!(await claimImage(user.id, id))) return refuse("busy", 409);
  try {
    const { data } = await supabase.from("generated_images").select(IMAGE_ROW_COLUMNS).eq("id", id).eq("user_id", user.id).maybeSingle();
    if (!data) return refuse("not_found", 404);
    const row = data as ImageRow;
    const variants = readVariants(row.variants, user.id);
    const variant = variants.find((v) => v.index === body?.variant);
    if (!variant) return refuse("no_such_picture", 404);
    let next: ImageVariant;
    if (layers !== undefined) next = { ...variant, layers };
    else {
      const path = earlierOf(variant)[body!.back as number];
      if (!path) return refuse("no_such_picture", 404);
      const mime = path.endsWith(".jpg") ? "image/jpeg" : path.endsWith(".webp") ? "image/webp" : "image/png";
      next = { ...variant, path, mime, fullPath: null, fullSize: undefined, previous: [...variant.previous.filter((p) => p !== path), variant.path, ...(variant.fullPath ? [variant.fullPath] : [])] };
    }
    const updated = { ...row, variants: variants.map((v) => (v.index === variant.index ? next : v)) };
    const { error } = await createAdminClient().from("generated_images").update({ variants: updated.variants }).eq("id", id).eq("user_id", user.id);
    if (error) {
      logApiError("/api/images/[id]", error, { stage: "patch" });
      return refuse("save_failed", 500);
    }
    const [image] = await showImages([updated], user.id, true);
    return NextResponse.json({ ok: true, image });
  } finally {
    await releaseImage(user.id, id);
  }
}
