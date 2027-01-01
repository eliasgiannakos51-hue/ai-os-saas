import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logApiError } from "@/lib/log-error";
import { fingerprintRequest, recordAiCallForDailySpend } from "@/lib/ai-circuit-breaker";
import { hasEnoughCredits } from "@/lib/billing/credits";
import { CostAccumulator } from "@/lib/billing/cost-accumulator";
import { releaseReservation, reserveCredits, settleReservation } from "@/lib/billing/reservations";
import { IMAGE_ROW_COLUMNS, imageGate, refuse, removePictures, showImages, spendingAllowed, storePicture, type ImageRow } from "@/lib/images/image-access";
import { MAX_IMAGE_DESCRIPTION_CHARS, checkImageText, readAspect, type ImageVariant } from "@/lib/images/image-studio";
import { DESIGN_FEATURE, DESIGN_MODEL, DESIGN_VARIANTS, designCredits, designPaths, designPrompt, drawDesign } from "@/lib/images/image-design";
import { workSignal } from "@/lib/work/stop";
import { notAllowed } from "@/lib/safety/content-check";

export const dynamic = "force-dynamic";
// Two drawings side by side, each one model call and one render.
export const maxDuration = 300; // @function-limit 300

/**
 * TWO DESIGNS FROM ONE DESCRIPTION, WITHOUT AN IMAGE KEY (2026-12-19, the
 * owner's list of 510: logos, posters, covers, infographics, thumbnails,
 * floor plans, technical drawings, vector graphics). The model draws each
 * as SVG (lib/images/image-design.ts, checked by lib/iowork/svg.ts
 * plainSvg); the picture shown is the PNG, the "largest size" is the SVG.
 *
 * Same doors as api/images/generate: the plan's tier (imageGate), the
 * breaker and the bypass ceiling (spendingAllowed), a hold before the
 * calls, and a charge of what the calls really cost — nothing when no
 * design came back. The row is written by the service role with the
 * session's user id (generated_images revokes insert from authenticated).
 */
export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return refuse("invalid_body", 400);
  }
  const verdict = checkImageText(body.description, MAX_IMAGE_DESCRIPTION_CHARS);
  if (!verdict.ok) return refuse(verdict.reason, 400, { limit: verdict.limit });
  const description = verdict.text;
  const aspect = readAspect(body.aspect);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  const gate = await imageGate(user);
  if (gate instanceof NextResponse) return gate;
  // What is not made is said before anything is held or paid (lib/safety/content-check.ts).
  const no = await notAllowed(user, gate.plan, "image", description, request.signal);
  if (no) return no;
  const work = await workSignal(request, user);
  const spend = await spendingAllowed(user, gate, "image_design", fingerprintRequest(description, aspect));
  if (spend instanceof NextResponse) return spend;
  const { plan, packPriceEur } = gate;
  const { bypass } = spend;

  const hold = (await designCredits(plan, packPriceEur, description.length)) * DESIGN_VARIANTS;

  let reservationId = "";
  let settled = false;
  try {
    if (!bypass && plan) {
      const enough = await hasEnoughCredits(user.id, hold, plan);
      if (!enough.ok) return refuse("insufficient_credits", 402, { remaining: enough.remaining, needed: hold });
      const reservation = await reserveCredits(user.id, hold, DESIGN_FEATURE, { kind: "design", aspect });
      if (!reservation.ok) return refuse("reserve_failed", 402);
      reservationId = reservation.reservationId;
    }
    void recordAiCallForDailySpend(hold);

    const id = crypto.randomUUID();
    const costs = new CostAccumulator();
    const drawn = await Promise.all(Array.from({ length: DESIGN_VARIANTS }, (_, index) => drawDesign(designPrompt(description, index, aspect), costs, user.id, work)));

    const variants: ImageVariant[] = [];
    const stored: string[] = [];
    for (const [index, d] of drawn.entries()) {
      if (!d.ok) continue;
      const paths = designPaths(user.id, id, `v${index}`);
      const png = await storePicture(paths.png, d.png, "image/png");
      const svg = png && (await storePicture(paths.svg, Buffer.from(d.svg, "utf8"), "image/svg+xml"));
      if (png) stored.push(paths.png);
      if (svg) stored.push(paths.svg);
      if (png && svg) variants.push({ index, path: paths.png, mime: "image/png", fullPath: paths.svg, previous: [] });
      else logApiError("/api/images/design", new Error("store_failed"), { index });
    }

    if (variants.length === 0) {
      await removePictures(stored);
      // Calls that answered were paid for by us; a person who got nothing pays nothing.
      await releaseReservation(user.id, reservationId);
      if (work.aborted) return refuse("stopped", 499);
      for (const d of drawn) if (!d.ok) logApiError("/api/images/design", new Error(d.detail), { kind: d.kind });
      return refuse(drawn.every((d) => !d.ok && d.kind === "unusable") ? "unusable" : "ai_unavailable", 503);
    }

    const admin = createAdminClient();
    const { data: row, error: saveError } = await admin
      .from("generated_images")
      .insert({ id, user_id: user.id, prompt: description, aspect, variants, status: "done", credits_charged: 0 })
      .select(IMAGE_ROW_COLUMNS)
      .single();
    if (saveError || !row) {
      logApiError("/api/images/design", saveError ?? new Error("no row"), { stage: "save" });
      await removePictures(stored);
      await releaseReservation(user.id, reservationId);
      return refuse("save_failed", 500);
    }

    const settlement = await settleReservation({
      userId: user.id,
      reservationId,
      feature: DESIGN_FEATURE,
      costs,
      plan,
      bypassCharge: bypass,
      metadata: { kind: "design", made: variants.length, asked: DESIGN_VARIANTS, model: DESIGN_MODEL },
    });
    settled = true;
    const { error: receiptError } = await admin.from("generated_images").update({ credits_charged: settlement.creditsCharged }).eq("id", id).eq("user_id", user.id);
    if (receiptError) logApiError("/api/images/design", receiptError, { stage: "receipt" });
    const [shown] = await showImages([row as ImageRow], user.id);
    return NextResponse.json({ ok: true, image: shown, made: variants.length, creditsCharged: settlement.creditsCharged });
  } catch (err) {
    logApiError("/api/images/design", err);
    if (!settled) await releaseReservation(user.id, reservationId);
    return refuse("generate_failed", 500);
  }
}
