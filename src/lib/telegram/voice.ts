import "server-only";
import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { hasActiveBetaBypass } from "@/lib/beta";
import { checkBypassCeiling } from "@/lib/billing/bypass-ceiling";
import { CostAccumulator } from "@/lib/billing/cost-accumulator";
import { effectiveCreditPriceEurForAccount } from "@/lib/billing/credit-formula";
import { resolveMarginFor } from "@/lib/billing/margin-policy";
import { getPurchasedPackCreditPriceEur, hasEnoughCredits, resolveEffectivePlan } from "@/lib/billing/credits";
import { resolvePricingConfig } from "@/lib/billing/pricing-config";
import { releaseReservation, reserveCredits, settleReservation } from "@/lib/billing/reservations";
import { transcribeCostUsd, voiceCredits, voiceMinutesForPlan } from "@/lib/voice/voice-pricing";
import { consumeVoiceSeconds, recordExtraVoiceSeconds } from "@/lib/voice/voice-usage";
import { transcribeAudio } from "@/lib/voice/voice-providers";

/**
 * A VOICE MESSAGE, AS WORDS (the owner's «24», part 7): the same minutes of the month, the same
 * price and the same provider as the microphone of Chat (api/voice/transcribe). The sound is held
 * while it is read and is not kept.
 */
export type Heard = { ok: true; text: string; credits: number } | { ok: false; code: "too_long" | "no_minutes" | "insufficient_credits" | "unheard" };
export const MAX_TELEGRAM_VOICE_SECONDS = 300;

export async function hearVoice(user: User, sound: { bytes: Buffer; mime: string; seconds: number }): Promise<Heard> {
  const seconds = Math.max(1, Math.ceil(sound.seconds));
  if (seconds > MAX_TELEGRAM_VOICE_SECONDS) return { ok: false, code: "too_long" };
  const admin = createAdminClient(), plan = await resolveEffectivePlan(user), isAdmin = isAdminEmail(user.email), isBeta = await hasActiveBetaBypass(user), bypass = isAdmin || isBeta;
  if (bypass && !(await checkBypassCeiling(user.id, isAdmin, isBeta)).allowed) return { ok: false, code: "no_minutes" };
  const limitMinutes = voiceMinutesForPlan(plan.slug);
  if (limitMinutes <= 0) return { ok: false, code: "no_minutes" };
  const meter = await consumeVoiceSeconds(admin, { userId: user.id, seconds, characters: 0, limitMinutes, kind: "transcribe" });
  if (!meter.ok) return { ok: false, code: meter.reason === "over_limit" ? "no_minutes" : "unheard" };
  const pricing = resolvePricingConfig(), creditPriceEur = effectiveCreditPriceEurForAccount(plan, await getPurchasedPackCreditPriceEur(user.id), pricing);
  const credits = voiceCredits(transcribeCostUsd(seconds), { ...pricing, creditPriceEur }, resolveMarginFor("voice", plan.slug, pricing).margin);
  let reservationId = "";
  if (!bypass) {
    if (!(await hasEnoughCredits(user.id, credits, plan)).ok) return { ok: false, code: "insufficient_credits" };
    const hold = await reserveCredits(user.id, credits, "voice", { kind: "telegram", seconds });
    if (!hold.ok) return { ok: false, code: "insufficient_credits" };
    reservationId = hold.reservationId;
  }
  // No language is suggested: whoever uses IONEXA in one may speak in another.
  const heard = await transcribeAudio({ audio: new Blob([new Uint8Array(sound.bytes)], { type: /^audio\/(ogg|mpeg|mp4|x-m4a|wav|webm)$/.test(sound.mime) ? sound.mime : "audio/ogg" }), filename: sound.mime.includes("mpeg") ? "voice.mp3" : sound.mime.includes("mp4") || sound.mime.includes("m4a") ? "voice.m4a" : "voice.ogg", durationSeconds: seconds }).catch(() => null);
  if (!heard?.ok || !heard.text.trim()) { await releaseReservation(user.id, reservationId); return { ok: false, code: "unheard" }; }
  await recordExtraVoiceSeconds(admin, { userId: user.id, seconds: heard.seconds - seconds, kind: "transcribe" });
  const costs = new CostAccumulator();
  costs.recordExternal("transcribe", { provider: "openai", usdCost: heard.usdCost, units: heard.seconds, unit: "seconds" });
  const settled = await settleReservation({ userId: user.id, reservationId, feature: "voice", costs, plan, bypassCharge: bypass, metadata: { kind: "telegram", seconds: heard.seconds } });
  return { ok: true, text: heard.text.trim(), credits: settled.creditsCharged };
}
