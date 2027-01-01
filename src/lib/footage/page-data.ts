import "server-only";
import { NextResponse } from "next/server";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { CLIP_MODES, CLIP_SIZES, MAX_SCENE_SECONDS, MIN_SCENE_SECONDS, type ClipMode, type ClipSize } from "@/lib/footage/plan";
import { clipCredits, clipsReady, footageGate, pictureCredits, talkingCredits } from "@/lib/footage/make";
import { SPEECH_FEATURE } from "@/lib/footage/speak";
import type { SpeechKind } from "@/lib/footage/speech";
import { voicesReady } from "@/lib/footage/voices";
import { effectiveCreditPriceEurForAccount } from "@/lib/billing/credit-formula";
import { resolveMarginFor } from "@/lib/billing/margin-policy";
import { resolvePricingConfig } from "@/lib/billing/pricing-config";

/** The price of a clip in each quality and size, by its seconds. */
const everyClip = (price: (mode: ClipMode, size: ClipSize, seconds: number) => number) =>
  Object.fromEntries(CLIP_MODES.map((m) => [m, Object.fromEntries(CLIP_SIZES.map((z) => [z, Array.from({ length: MAX_SCENE_SECONDS + 1 }, (_, s) => (s < MIN_SCENE_SECONDS ? 0 : price(m, z, s)))]))])) as Record<ClipMode, Record<ClipSize, number[]>>;

/**
 * WHAT THE PAGES OF VIDEO AND FILMS START WITH: every price on this account, and the
 * earlier ones by name. Null is «not for this person yet»: a plan below the tool's, no
 * provider's key, or 20270103000000_footage.sql not run. The page then shows what was
 * there before, which needs none of them.
 */
export async function footageStart(user: User, kind: "video" | "film") {
  const supabase = await createClient();
  const [gate, { data, error }] = await Promise.all([
    footageGate(user),
    supabase.from("footage_projects").select("id, title, updated_at").eq("user_id", user.id).eq("kind", kind).order("updated_at", { ascending: false }).limit(30),
  ]);
  if (error || gate instanceof NextResponse) return null;
  const picture = pictureCredits(gate);
  if (picture === null) return null;
  const clips = clipsReady() ? everyClip((mode, size, s) => clipCredits(gate, mode, size, s)) : null;
  return { prices: { picture, clips }, list: ((data ?? []) as { id: string; title: string; updated_at: string }[]).map((r) => ({ id: r.id, title: r.title, updatedAt: r.updated_at, cover: null })) };
}

/** The same for Audio: the account's own rate, so that the price on the screen is the sum the server does. */
export async function speechStart(user: User, kinds: readonly SpeechKind[] = ["voice", "podcast"]) {
  if (!voicesReady()) return null;
  const supabase = await createClient();
  const [gate, { data, error }] = await Promise.all([
    footageGate(user),
    supabase.from("footage_projects").select("id, title, updated_at").eq("user_id", user.id).in("kind", [...kinds]).order("updated_at", { ascending: false }).limit(30),
  ]);
  if (error || gate instanceof NextResponse) return null;
  const config = resolvePricingConfig();
  return {
    gate,
    rate: { margin: resolveMarginFor(SPEECH_FEATURE, gate.plan?.slug ?? null, config).margin, creditPriceEur: effectiveCreditPriceEurForAccount(gate.plan, gate.packPriceEur, config), usdToEurRate: config.usdToEurRate },
    list: ((data ?? []) as { id: string; title: string; updated_at: string }[]).map((r) => ({ id: r.id, title: r.title, updatedAt: r.updated_at })),
  };
}
/** And for Avatars, which need both providers: what it costs to say a line, and to film somebody saying it. */
export async function avatarStart(user: User) {
  if (!clipsReady()) return null;
  const start = await speechStart(user, ["avatar"]);
  return start && { rate: start.rate, list: start.list, clips: everyClip((mode, size, s) => talkingCredits(start.gate, mode, size, s)) };
}
