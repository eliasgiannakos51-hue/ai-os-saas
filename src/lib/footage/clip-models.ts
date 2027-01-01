import type { ClipMode, ClipSize, Ratio } from "@/lib/footage/plan";

/**
 * WHO MAKES A CLIP, AND WHAT A SECOND OF IT COSTS, in USD: the list prices of
 * bfl.ai/pricing as they were on 2027-01-01 (a discount that ran until 6 January is not
 * counted on). One clip is 5 to 20 whole seconds at 24 frames a second, with sound made
 * with it. Not measured on an account: docs/IMAGE-PROVIDERS.md says where that is checked.
 *
 * Above 720p the provider finishes a 720p clip with an enlarger of its own, and the
 * screen says so.
 */
export const CLIP_MODEL = "flux-3.1-video";
export const CLIP_USD_PER_SECOND: Record<ClipMode, Record<ClipSize, number>> = {
  normal: { "720p": 0.1, "1080p": 0.2, "2K": 0.26, "4K": 0.39 },
  high: { "720p": 0.12, "1080p": 0.22, "2K": 0.28, "4K": 0.41 },
};
/** With pictures or sound given to it (a presenter and the line to say), a second costs a little more. */
export const REFERENCE_USD_PER_SECOND: Record<ClipMode, Record<ClipSize, number>> = {
  normal: { "720p": 0.11, "1080p": 0.21, "2K": 0.28, "4K": 0.42 },
  high: { "720p": 0.13, "1080p": 0.23, "2K": 0.3, "4K": 0.44 },
};
export const talkingUsd = (mode: ClipMode, size: ClipSize, seconds: number) => Math.round(REFERENCE_USD_PER_SECOND[mode][size] * seconds * 1e6) / 1e6;
export const clipUsd = (mode: ClipMode, size: ClipSize, seconds: number) => Math.round(CLIP_USD_PER_SECOND[mode][size] * seconds * 1e6) / 1e6;

export const PROVIDER_SIZE: Record<ClipSize, string> = { "720p": "hd", "1080p": "fhd", "2K": "qhd", "4K": "uhd" };
export const PROVIDER_MODE: Record<ClipMode, string> = { normal: "fast", high: "quality" };
/** 4:5 is not one of the model's shapes: the nearest is made, and its edges are cut where it is shown and put together. */
export const PROVIDER_RATIO: Record<Ratio, string> = { "16:9": "16:9", "9:16": "9:16", "1:1": "1:1", "4:5": "3:4" };

/** Cheaper ways to have the same seconds, dearest first: what the screen offers when the credits do not reach. */
export function cheaperThan(mode: ClipMode, size: ClipSize): { mode: ClipMode; size: ClipSize }[] {
  const now = CLIP_USD_PER_SECOND[mode][size];
  return (Object.keys(CLIP_USD_PER_SECOND) as ClipMode[])
    .flatMap((m) => (Object.keys(CLIP_USD_PER_SECOND[m]) as ClipSize[]).map((s) => ({ mode: m, size: s, usd: CLIP_USD_PER_SECOND[m][s] })))
    .filter((x) => x.usd < now - 1e-9)
    .sort((a, b) => b.usd - a.usd)
    .map(({ mode: m, size: s }) => ({ mode: m, size: s }));
}
