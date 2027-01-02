import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { markAiMade } from "@/lib/images/ai-mark";
import { IMAGE_ROW_COLUMNS, UUID, claimImage, downloadUrl, imageGate, readPicture, refuse, releaseImage, removePictures, showImages, storePicture, type ImageRow } from "@/lib/images/image-access";
import { isDesign } from "@/lib/images/image-design";
import { MAX_IMAGE_INSTRUCTION_CHARS, checkImageText, imagePath, readVariants, type ImageVariant } from "@/lib/images/image-studio";
import { makePicture, pictureKeys, type Ask } from "@/lib/images/make-picture";
import { paidPicture, type PaidOutcome } from "@/lib/images/paid-picture";
import { cutoutSteps, finalSteps, isQuality, isSize, makeSteps, stepUsd, upscaleSteps, type PictureSize, type Step } from "@/lib/images/picture-models";
import { forModel, insideOnly, keyColour, keyedOut, marked, seeThrough, type Picture } from "@/lib/images/picture-pixels";
import { CUTOUT_PROMPT, LARGER_PROMPT, areaPrompt, backgroundPrompt, changePrompt, keyedPrompt } from "@/lib/images/picture-words";
import { workSignal } from "@/lib/work/stop";
import { notAllowed } from "@/lib/safety/content-check";
import { madeAndSeen } from "@/lib/safety/seen";

export const dynamic = "force-dynamic";
// Enlarging to 8K is two pictures, one after the other.
export const maxDuration = 300; // @function-limit 300

const WHAT = ["words", "area", "background", "cutout", "final", "upscale"] as const;
type What = (typeof WHAT)[number];
const MAX_MASK = 1_500_000;

/**
 * ONE PICTURE, CHANGED, on the approved Image screen (docs/design/approved/14-Image.png),
 * behind the switch "image-stage":
 *
 *   words       the whole picture, by what is said
 *   area        only what was painted over: outside it the picture's own dots stay,
 *               whatever the model sends back (lib/images/picture-pixels.ts, insideOnly)
 *   background  another one behind the same subject
 *   cutout      none at all: a PNG that is clear round the subject
 *   final       the same picture by the best model, at the size that was picked
 *   upscale     exactly this picture, larger
 *
 * The owner's row only, one change at a time. A change keeps what it replaced (PATCH
 * api/images/[id] goes back to it); `final` and `upscale` make the file that is
 * downloaded, and the one on the screen stays.
 */
export async function POST(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  if (!UUID.test(id)) return refuse("not_found", 404);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  if (!(await isFeatureOn("image-stage", user))) return refuse("not_enabled", 404);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const what = body?.what as What;
  if (!body || !WHAT.includes(what)) return refuse("invalid_body", 400);
  const keys = pictureKeys();
  const larger = what === "final" || what === "upscale";
  const size = body.size;
  const quality = body.quality;
  if (larger ? !isSize(size) : what !== "cutout" && !isQuality(quality)) return refuse("invalid_body", 400);
  const verdict = larger || what === "cutout" ? null : checkImageText(body.instruction, MAX_IMAGE_INSTRUCTION_CHARS);
  if (verdict && !verdict.ok) return refuse(verdict.reason, 400, { limit: verdict.limit });
  const words = verdict?.ok ? verdict.text : "";
  const mask = what === "area" && typeof body.mask === "string" && body.mask.length <= MAX_MASK ? /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(body.mask) : null;
  if (what === "area" && !mask) return refuse("nothing_painted", 400);
  const steps: Step[] = what === "final" ? finalSteps(size as PictureSize, keys) : what === "upscale" ? upscaleSteps(size as PictureSize, keys) : what === "cutout" ? cutoutSteps(keys) : makeSteps(isQuality(quality) ? quality : "normal", keys);
  if (steps.length === 0) return refuse("not_configured", 503);
  const gate = await imageGate(user);
  if (gate instanceof NextResponse) return gate;
  const work = await workSignal(request, user);
  // What is not made is said before anything is held or paid (lib/safety/content-check.ts).
  const no = await notAllowed(user, gate.plan, "image", words, work);
  if (no) return no;

  const { data, error } = await supabase.from("generated_images").select(IMAGE_ROW_COLUMNS).eq("id", id).eq("user_id", user.id).maybeSingle();
  if (error) {
    logApiError("/api/images/[id]/change", error, { stage: "read" });
    return refuse("failed", 500);
  }
  if (!data) return refuse("not_found", 404);
  const row = data as ImageRow;
  const variant = readVariants(row.variants, user.id).find((v) => v.index === body.variant);
  // A design is changed as a drawing (api/images/[id]/edit) and is sharp at any size.
  if (!variant || isDesign(variant)) return refuse("no_such_picture", 404);
  // MADE ONCE at a size. Asked again it is the same file, and free.
  if (larger && variant.fullPath && variant.fullSize === size) {
    const url = await downloadUrl(row, variant, true);
    return url ? NextResponse.json({ ok: true, url, creditsCharged: 0 }) : refuse("sign_failed", 502);
  }
  if (!(await claimImage(user.id, id))) return refuse("busy", 409);

  try {
    const paid = await paidPicture<ImageVariant>({
      user,
      gate,
      endpoint: larger ? "image_full" : "image_edit",
      fingerprint: `${id}:${variant.index}:${what}:${size ?? ""}:${words}`,
      usd: stepUsd(steps[0]),
      route: "/api/images/[id]/change",
      metadata: { kind: what, image: id, variant: variant.index, size: larger ? size : undefined, model: steps[0].model },
      run: async (costs): Promise<PaidOutcome<ImageVariant>> => {
        const source = await readPicture(variant.path);
        if (!source) return { ok: false, kind: "save", detail: "the picture is not in the bucket" };
        let result: Picture | null = null;
        let ask: Ask;
        const key = what === "cutout" ? await keyColour(source.data) : null;
        if (larger) ask = { prompt: LARGER_PROMPT, images: [source], aspect: null, signal: work };
        else if (what === "cutout") ask = { prompt: (s) => (s.model === "gemini-nano-banana-3" ? CUTOUT_PROMPT : keyedPrompt(key!.name)), images: [source], aspect: null, signal: work };
        else if (what === "area") {
          const shown = await marked(source.data, Buffer.from(mask![1], "base64"));
          if (!shown) return { ok: false, kind: "save", detail: "an empty mask" };
          ask = { prompt: areaPrompt(words), images: [await forModel(source.data), await forModel(shown.data)], aspect: null, signal: work };
        } else ask = { prompt: what === "background" ? backgroundPrompt(words) : changePrompt(words), images: [await forModel(source.data)], aspect: null, signal: work };
        // What only takes a background away or makes it larger shows nothing that has not been seen (lib/safety/seen.ts).
        const made = larger || what === "cutout" ? await makePicture(steps, ask, costs) : await madeAndSeen(user, "image", steps, ask, costs);
        if (!made.ok) return made;
        result = { data: made.data, mime: made.mime };
        if (what === "area") result = await insideOnly(source.data, made.data, Buffer.from(mask![1], "base64"));
        if (what === "cutout") result = (await seeThrough(made.data)) ? { data: made.data, mime: made.mime } : await keyedOut(made.data, key!.rgb);
        if (!result) return { ok: false, kind: "provider", detail: what === "cutout" ? "the background did not come away" : "nothing in the area" };

        const stamp = Date.now().toString(36);
        const path = imagePath(user.id, id, larger ? `v${variant.index}-full-${stamp}` : `v${variant.index}-${stamp}`, result.mime);
        if (!(await storePicture(path, Buffer.from(markAiMade(result.data)), result.mime))) return { ok: false, kind: "save", detail: "the picture could not be stored" };
        const old = variant.fullPath ? [variant.fullPath] : [];
        const next: ImageVariant = larger
          ? { ...variant, fullPath: path, fullSize: size as PictureSize, previous: [...variant.previous, ...old] }
          : { ...variant, path, mime: result.mime, fullPath: null, fullSize: undefined, previous: [...variant.previous, variant.path, ...old] };
        const { error: writeError } = await createAdminClient()
          .from("generated_images")
          .update({ variants: readVariants(row.variants, user.id).map((v) => (v.index === variant.index ? next : v)) })
          .eq("id", id)
          .eq("user_id", user.id);
        if (writeError) {
          await removePictures([path]);
          return { ok: false, kind: "save", detail: writeError.message };
        }
        return { ok: true, value: next };
      },
    });
    if (!paid.ok) return paid.response;
    const updated: ImageRow = { ...row, variants: readVariants(row.variants, user.id).map((v) => (v.index === variant.index ? paid.value : v)), credits_charged: row.credits_charged + paid.creditsCharged };
    await createAdminClient().from("generated_images").update({ credits_charged: updated.credits_charged }).eq("id", id).eq("user_id", user.id);
    const [image] = await showImages([updated], user.id, true);
    const url = larger ? await downloadUrl(updated, paid.value, true) : null;
    return NextResponse.json({ ok: true, image, url, creditsCharged: paid.creditsCharged });
  } finally {
    await releaseImage(user.id, id);
  }
}
