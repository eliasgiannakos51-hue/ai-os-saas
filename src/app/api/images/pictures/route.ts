import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logApiError } from "@/lib/log-error";
import { isFeatureOn } from "@/lib/flags/flags";
import { markAiMade } from "@/lib/images/ai-mark";
import { brandColours } from "@/lib/images/brand-kit";
import { IMAGE_ROW_COLUMNS, UUID, imageGate, readPicture, refuse, removePictures, showImages, storePicture, type ImageRow } from "@/lib/images/image-access";
import { MAX_IMAGE_DESCRIPTION_CHARS, MAX_SAME_PRODUCT_IMAGES, checkImageText, imagePath, isStageAspect, readVariants, rowAspect, type ImageVariant } from "@/lib/images/image-studio";
import { readLayers } from "@/lib/images/layers";
import { madeAndSeen } from "@/lib/safety/seen";
import { pictureKeys, readReferences, type Made } from "@/lib/images/make-picture";
import { paidPicture } from "@/lib/images/paid-picture";
import { isCount, isPictureStyle, isQuality, makeSteps, stepUsd } from "@/lib/images/picture-models";
import { forModel, type Picture } from "@/lib/images/picture-pixels";
import { makePrompt } from "@/lib/images/picture-words";
import { workSignal } from "@/lib/work/stop";
import { notAllowed } from "@/lib/safety/content-check";

export const dynamic = "force-dynamic";
export const maxDuration = 120; // @function-limit 120

/**
 * NEW PICTURES FROM A DESCRIPTION, on the approved Image screen
 * (docs/design/approved/14-Image.png), behind the switch "image-stage": one, two or four,
 * at the quality, shape and style that were picked; with up to four pictures of the
 * person's own whose product stays the same one; after looking on the web first; or as an
 * advertisement of the picture that is open. Each that comes back is stored with the
 * label that says AI made it, and only those are paid for.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  if (!(await isFeatureOn("image-stage", user))) return refuse("not_enabled", 404);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return refuse("invalid_body", 400);
  const verdict = checkImageText(body.description, MAX_IMAGE_DESCRIPTION_CHARS);
  if (!verdict.ok) return refuse(verdict.reason, 400, { limit: verdict.limit });
  const { aspect, quality, count, style } = body;
  const web = body.web === true;
  const ad = body.ad === true;
  const layers = body.layers === undefined ? [] : readLayers(body.layers);
  if (!isStageAspect(aspect) || !isQuality(quality) || !isCount(count) || !isPictureStyle(style) || layers === null) return refuse("invalid_body", 400);
  const steps = makeSteps(quality, pictureKeys(), web);
  if (steps.length === 0) return refuse("not_configured", 503);
  const gate = await imageGate(user);
  if (gate instanceof NextResponse) return gate;
  const work = await workSignal(request, user);
  // What is not made is said before anything is held or paid (lib/safety/content-check.ts).
  const no = await notAllowed(user, gate.plan, "image", verdict.text, work);
  if (no) return no;

  const references: Picture[] | null = await readReferences(body.references, MAX_SAME_PRODUCT_IMAGES);
  if (references === null) return refuse("unreadable_picture", 400);
  const from = body.from as { id?: unknown; variant?: unknown } | undefined;
  if (from) {
    // The picture that is open, as the thing the new ones are of: the owner's row only.
    if (typeof from.id !== "string" || !UUID.test(from.id)) return refuse("not_found", 404);
    const { data: row } = await supabase.from("generated_images").select(IMAGE_ROW_COLUMNS).eq("id", from.id).eq("user_id", user.id).maybeSingle();
    const variant = row ? readVariants((row as ImageRow).variants, user.id).find((v) => v.index === from.variant) : undefined;
    const source = variant ? await readPicture(variant.path) : null;
    if (!source) return refuse("no_such_picture", 404);
    references.unshift(await forModel(source.data, 1536));
  }
  try {
    const colours = body.brand === true ? await brandColours(supabase, user.id) : [];
    const description = verdict.text;

    const paid = await paidPicture<{ row: ImageRow; made: number }>({
      user,
      gate,
      endpoint: "image_generate",
      fingerprint: `${description}:${aspect}:${quality}:${count}:${style}:${web}`,
      usd: stepUsd(steps[0]) * count,
      route: "/api/images/pictures",
      metadata: { kind: "variants", quality, count, style, web, ad, references: references.length, model: steps[0].model },
      run: async (costs) => {
        const id = crypto.randomUUID();
        const made: Made[] = await Promise.all(
          Array.from({ length: count }, (_, index) =>
            madeAndSeen(user, "image", steps, { prompt: makePrompt({ description, style, index, count, references: references.length, colours, ad }), images: references, aspect, signal: work }, costs)
          )
        );
        const variants: ImageVariant[] = [];
        for (const [index, one] of made.entries()) {
          if (!one.ok) continue;
          const path = imagePath(user.id, id, `v${index}`, one.mime);
          if (await storePicture(path, Buffer.from(markAiMade(one.data)), one.mime)) variants.push({ index, path, mime: one.mime, fullPath: null, previous: [], ...(aspect === "3:2" ? { aspect } : {}), ...(layers.length > 0 ? { layers } : {}) });
        }
        if (variants.length === 0) {
          if (work.aborted) return { ok: false, kind: "aborted", detail: "stopped" };
          const why = made.find((m) => !m.ok && m.kind === "refused") ?? made.find((m) => !m.ok);
          return why && !why.ok ? { ok: false, kind: why.kind, detail: why.detail } : { ok: false, kind: "save", detail: "no picture could be stored" };
        }
        // THE ROW BEFORE THE CHARGE: pictures nobody can reach are not worth paying for.
        const { data: row, error } = await createAdminClient()
          .from("generated_images")
          .insert({ id, user_id: user.id, prompt: description, aspect: rowAspect(aspect), variants, status: "done", credits_charged: 0 })
          .select(IMAGE_ROW_COLUMNS)
          .single();
        if (error || !row) {
          await removePictures(variants.map((v) => v.path));
          return { ok: false, kind: "save", detail: error?.message ?? "no row" };
        }
        return { ok: true, value: { row: row as ImageRow, made: variants.length } };
      },
    });
    if (!paid.ok) return paid.response;
    const { row, made } = paid.value;
    await createAdminClient().from("generated_images").update({ credits_charged: paid.creditsCharged }).eq("id", row.id).eq("user_id", user.id);
    const [image] = await showImages([row], user.id, true);
    return NextResponse.json({ ok: true, image, made, creditsCharged: paid.creditsCharged });
  } catch (err) {
    logApiError("/api/images/pictures", err);
    return refuse("failed", 500);
  }
}
