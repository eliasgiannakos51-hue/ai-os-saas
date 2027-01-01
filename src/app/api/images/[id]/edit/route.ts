import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logApiError } from "@/lib/log-error";
import { fingerprintRequest, recordAiCallForDailySpend } from "@/lib/ai-circuit-breaker";
import { hasEnoughCredits } from "@/lib/billing/credits";
import { releaseReservation, reserveCredits } from "@/lib/billing/reservations";
import { imageApiKey } from "@/lib/images/gemini-image";
import { IMAGE_FEATURE } from "@/lib/images/image-pricing";
import { IMAGE_ROW_COLUMNS, UUID, claimImage, imageGate, refuse, releaseImage, spendingAllowed, type ImageRow } from "@/lib/images/image-access";
import { redesign, remake } from "@/lib/images/image-remake";
import { DESIGN_FEATURE, designCredits, isDesign } from "@/lib/images/image-design";
import type { ImageGate } from "@/lib/images/image-access";

/** A design's change: one design's hold for this account. */
const designEditPrice = (gate: ImageGate) => designCredits(gate.plan, gate.packPriceEur);
import { IMAGE_VARIANTS, MAX_IMAGE_INSTRUCTION_CHARS, checkImageText, readVariants } from "@/lib/images/image-studio";
import { workSignal } from "@/lib/work/stop";
import { notAllowed } from "@/lib/safety/content-check";

export const dynamic = "force-dynamic";
// One picture, bounded by IMAGE_CALL_TIMEOUT_MS.
export const maxDuration = 120; // @function-limit 120

/**
 * ONE OF THE FOUR, CHANGED WITH WORDS (MASTER 16, package 19), behind the
 * switch "image-studio": «αλλάζω μία με λόγια». The picture itself goes to
 * the provider with the words, so what changes is what was asked; the
 * picture it replaces is kept (lib/images/image-remake.ts). The owner's
 * row only, one change at a time, the price of one picture held first.
 */
export async function POST(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  if (!UUID.test(id)) return refuse("not_found", 404);
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return refuse("invalid_body", 400);
  }
  const index = Number(body.variant);
  if (!Number.isInteger(index) || index < 0 || index >= IMAGE_VARIANTS) return refuse("no_such_picture", 400);
  const verdict = checkImageText(body.instruction, MAX_IMAGE_INSTRUCTION_CHARS);
  if (!verdict.ok) return refuse(verdict.reason, 400, { limit: verdict.limit });

  // A design needs no image key (lib/images/image-design.ts); a photo does,
  // and is refused below once the row says which it is.
  const apiKey = imageApiKey();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  const gate = await imageGate(user);
  if (gate instanceof NextResponse) return gate;
  // What is not made is said before anything is held or paid (lib/safety/content-check.ts).
  const no = await notAllowed(user, gate.plan, "image", verdict.text, request.signal);
  if (no) return no;
  // A Stop, told apart from a closed page (src/lib/work/stop.ts).
  const work = await workSignal(request, user);

  // Held from the claim until remake() takes the row over (it lets go of
  // both in its own `finally` and failure paths), so a throw in between
  // leaves neither the row locked nor the credits held.
  let claimed = false;
  let reservationId = "";
  try {
    const { data, error } = await supabase
      .from("generated_images")
      .select(IMAGE_ROW_COLUMNS)
      .eq("id", id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (error) throw error;
    // 404 for somebody else's id, never 403: a 403 says the row exists.
    if (!data) return refuse("not_found", 404);
    const row = data as ImageRow;
    const variant = readVariants(row.variants, user.id).find((v) => v.index === index);
    if (!variant) return refuse("no_such_picture", 404);

    const design = isDesign(variant);
    if (!design && !apiKey) return refuse("not_configured", 503);
    const spend = await spendingAllowed(user, gate, "image_edit", fingerprintRequest(verdict.text, `${id}:${index}`));
    if (spend instanceof NextResponse) return spend;
    if (!(await claimImage(user.id, id))) return refuse("busy", 409);
    claimed = true;
    // A design's change holds a design's price, a photo's a photo's.
    const price = design ? await designEditPrice(gate) : gate.prices.edit;
    if (!spend.bypass && gate.plan) {
      const enough = await hasEnoughCredits(user.id, price, gate.plan);
      if (!enough.ok) {
        await releaseImage(user.id, id);
        return refuse("insufficient_credits", 402);
      }
      const reservation = await reserveCredits(user.id, price, design ? DESIGN_FEATURE : IMAGE_FEATURE, { kind: design ? "design_edit" : "edit", image: id, variant: index });
      if (!reservation.ok) {
        await releaseImage(user.id, id);
        return refuse("reserve_failed", 402);
      }
      reservationId = reservation.reservationId;
    }
    void recordAiCallForDailySpend(price);
    claimed = false;
    if (design) return await redesign({ user, plan: gate.plan, bypass: spend.bypass, row, variant, instruction: verdict.text, reservationId, signal: work });
    return await remake({ user, plan: gate.plan, bypass: spend.bypass, apiKey: apiKey!, row, variant, job: { kind: "edit", instruction: verdict.text }, reservationId, signal: work });
  } catch (err) {
    logApiError("/api/images/[id]/edit", err);
    if (claimed) {
      await releaseReservation(user.id, reservationId);
      await releaseImage(user.id, id);
    }
    return refuse("failed", 500);
  }
}
