/**
 * WHICH MODEL MAKES A PICTURE, AND WHAT IT COSTS
 * (docs/design/approved/14-Image.png: Draft, Normal, High, Max), for the Image tool on
 * the approved screen (the switch "image-stage").
 *
 * List prices in USD a picture, as each provider's own pages gave them on 2027-01-01:
 *   Black Forest Labs, bfl.ai/pricing            FLUX 3 Image Klein, FLUX 3 Image
 *   Google, ai.google.dev/gemini-api/docs/pricing  Nano Banana 3, Nano Banana Pro
 * Not measured on an account: docs/IMAGE-PROVIDERS.md says so, and the first bill is
 * where they are checked.
 *
 * A LIST, NOT ONE MODEL. The first whose key is set is the one the price on the button
 * is for. If it does not answer, the next takes its place only if it costs no more than
 * what was shown: nobody pays more than the button said.
 *
 * Pure: scripts/tests/image-stage.test.mjs runs it.
 */
export type PictureProvider = "google" | "bfl";
export type PictureSize = "1K" | "2K" | "4K" | "8K";
export type PictureQuality = "draft" | "normal" | "high" | "max";
export type Keys = Record<PictureProvider, boolean>;

export const PICTURE_SIZES: readonly PictureSize[] = ["1K", "2K", "4K", "8K"];
export const PICTURE_QUALITIES: readonly PictureQuality[] = ["draft", "normal", "high", "max"];
export const PICTURE_COUNTS = [1, 2, 4] as const;
export type PictureCount = (typeof PICTURE_COUNTS)[number];
export const PICTURE_STYLES = ["ai", "realistic"] as const;
export type PictureStyle = (typeof PICTURE_STYLES)[number];

type Model = { provider: PictureProvider; usd: Partial<Record<PictureSize, number>>; /** What looking on the web first adds, where it can. */ webUsd?: number };
export const PICTURE_MODELS = {
  "flux-3-image-klein": { provider: "bfl", usd: { "1K": 0.009, "2K": 0.014, "4K": 0.036 } },
  "flux-3-image": { provider: "bfl", usd: { "1K": 0.048, "2K": 0.1, "4K": 0.607 }, webUsd: 0 },
  "gemini-nano-banana-3": { provider: "google", usd: { "1K": 0.0336, "2K": 0.0504, "4K": 0.113, "8K": 0.3402 }, webUsd: 0.014 },
  "gemini-3-pro-image": { provider: "google", usd: { "1K": 0.134, "2K": 0.134, "4K": 0.24 }, webUsd: 0.014 },
} as const satisfies Record<string, Model>;
export type PictureModel = keyof typeof PICTURE_MODELS;

/** One thing to ask one model for. `task`: enlarge exactly this picture; cut its background away. */
export type Step = { model: PictureModel; size: PictureSize; usd: number; task?: "upscale" | "cutout"; web?: boolean; /** Made by enlarging here what the step gives, twice as wide. */ double?: boolean };

const model = (id: PictureModel): Model => PICTURE_MODELS[id];
const step = (id: PictureModel, size: PictureSize, more: Partial<Step> = {}): Step | null => {
  const usd = model(id).usd[size];
  return usd === undefined ? null : { model: id, size, usd: usd + (more.web ? (model(id).webUsd ?? 0) : 0), ...more };
};

/** The ones whose key is set, and of those the first and whatever costs no more than it. */
function choose(list: readonly (Step | null)[], keys: Keys): Step[] {
  const ready = list.filter((s): s is Step => s !== null && keys[model(s.model).provider]);
  return ready.filter((s, i) => i === 0 || s.usd <= ready[0].usd + 1e-9);
}

/** A new picture, or one changed with words: drafts small and quick, Max twice as large. */
export function makeSteps(quality: PictureQuality, keys: Keys, web = false): Step[] {
  const order: Record<PictureQuality, PictureModel[]> = {
    draft: ["flux-3-image-klein", "gemini-nano-banana-3"],
    normal: ["gemini-nano-banana-3", "flux-3-image-klein"],
    high: ["flux-3-image", "gemini-3-pro-image", "gemini-nano-banana-3"],
    max: ["gemini-3-pro-image", "flux-3-image"],
  };
  const able = web ? [...order[quality], "gemini-nano-banana-3" as const, "flux-3-image" as const].filter((id, i, all) => model(id).webUsd !== undefined && all.indexOf(id) === i) : order[quality];
  return choose(able.map((id) => step(id, quality === "max" ? "2K" : "1K", web ? { web: true } : {})), keys);
}

/** «Make final»: the same picture made again, from itself, by the best model there is, at the size that was picked. */
export function finalSteps(size: PictureSize, keys: Keys): Step[] {
  if (size === "8K") return upscaleSteps("8K", keys);
  return choose([step("gemini-3-pro-image", size), size === "4K" ? step("flux-3-image-klein", "4K") : step("flux-3-image", size)], keys);
}

/** «Upscale»: exactly this picture, larger. 8K is always made this way. */
export function upscaleSteps(size: PictureSize, keys: Keys): Step[] {
  if (size === "1K") return [];
  return choose([step("gemini-nano-banana-3", size, { task: "upscale" }), size === "8K" ? step("flux-3-image-klein", "4K", { double: true }) : step("flux-3-image-klein", size)], keys);
}

/** The background cut away. With no model that leaves one out, the picture is asked for on a plain colour, and the colour is taken out here. */
export const cutoutSteps = (keys: Keys): Step[] => choose([step("gemini-nano-banana-3", "1K", { task: "cutout" }), step("flux-3-image-klein", "1K", { task: "cutout" })], keys);

/**
 * Enlarging to 8K takes a picture of at least two million dots; a smaller one goes to
 * 2K first, and both are paid (docs.cloud.google.com, «Increase image resolution», 2026-12-26).
 */
export const needsTwo = (s: Step) => s.task === "upscale" && s.size === "8K";
export const stepUsd = (s: Step) => s.usd + (needsTwo(s) ? PICTURE_MODELS["gemini-nano-banana-3"].usd["2K"] : 0);

export const isQuality = (v: unknown): v is PictureQuality => PICTURE_QUALITIES.includes(v as PictureQuality);
export const isSize = (v: unknown): v is PictureSize => PICTURE_SIZES.includes(v as PictureSize);
export const isCount = (v: unknown): v is PictureCount => PICTURE_COUNTS.includes(v as PictureCount);
export const isPictureStyle = (v: unknown): v is PictureStyle => PICTURE_STYLES.includes(v as PictureStyle);

/** What every button on the screen costs on this account, in credits; null where nothing can make it. */
export type PicturePrices = {
  make: Record<PictureQuality, Record<PictureCount, number> | null>;
  makeWeb: Record<PictureQuality, Record<PictureCount, number> | null>;
  final: Record<PictureSize, number | null>;
  upscale: Record<PictureSize, number | null>;
  cutout: number | null;
};
export function picturePrices(keys: Keys, credits: (usd: number) => number): PicturePrices {
  const many = (steps: Step[]) => (steps[0] ? (Object.fromEntries(PICTURE_COUNTS.map((n) => [n, credits(stepUsd(steps[0]) * n)])) as Record<PictureCount, number>) : null);
  const one = (steps: Step[]) => (steps[0] ? credits(stepUsd(steps[0])) : null);
  const by = <K extends string, V>(list: readonly K[], f: (k: K) => V) => Object.fromEntries(list.map((k) => [k, f(k)])) as Record<K, V>;
  return {
    make: by(PICTURE_QUALITIES, (q) => many(makeSteps(q, keys))),
    makeWeb: by(PICTURE_QUALITIES, (q) => many(makeSteps(q, keys, true))),
    final: by(PICTURE_SIZES, (s) => one(finalSteps(s, keys))),
    upscale: by(PICTURE_SIZES, (s) => one(upscaleSteps(s, keys))),
    cutout: one(cutoutSteps(keys)),
  };
}
