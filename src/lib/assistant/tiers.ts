/**
 * THE ASSISTANT'S THREE TIERS (the owner, 2026-12-30): Basic, Premium,
 * Ultimate. A higher tier shows more «make» buttons and deeper knowledge; a
 * lower tier HIDES the ones it doesn't include (the owner's choice: hidden, not
 * greyed). This file only decides WHO SEES WHAT — it is pure and dependency-
 * free, so scripts/tests/assistant-tiers.test.mjs runs it. The money side (what
 * each plan costs, who is on which plan) stays in lib/billing; here we only map
 * the plan the billing resolved to one of these three tiers.
 */

export type AssistantTier = "basic" | "premium" | "ultimate";
export const ASSISTANT_TIERS: AssistantTier[] = ["basic", "premium", "ultimate"];

/** The billing plan slugs, grouped into the three tiers. */
const TIER_OF_PLAN: Record<string, AssistantTier> = {
  free: "basic", starter: "basic",
  growth: "premium", professional: "premium",
  ultimate: "ultimate", enterprise: "ultimate",
};

/** The tier for a billing plan slug; an unknown plan is the lowest (basic). */
export function assistantTierForPlan(slug: string): AssistantTier {
  return TIER_OF_PLAN[slug] ?? "basic";
}

export function tierRank(tier: AssistantTier): number {
  return ASSISTANT_TIERS.indexOf(tier);
}

/**
 * The lowest tier each «make» button needs. The simple makers are on Basic;
 * the heavier ones (a produced video, the auto edit, generated audio) need
 * Premium; the deepest — a produced video from scratch and deep research —
 * are Ultimate, which is where the «more knowledge» lives.
 */
export const MAKER_TIER: Record<string, AssistantTier> = {
  image: "basic",
  document: "basic",
  games: "basic",
  editing: "premium",
  slides: "premium",
  audio: "premium",
  video: "ultimate",
  research: "ultimate",
};

/** Is this maker's button shown at this tier? (At or above its minimum.) */
export function makerVisible(makerKey: string, tier: AssistantTier): boolean {
  const need = MAKER_TIER[makerKey] ?? "basic";
  return tierRank(tier) >= tierRank(need);
}

/** From an ordered list of maker keys, the ones a tier may see. */
export function visibleMakers(keys: string[], tier: AssistantTier): string[] {
  return keys.filter((k) => makerVisible(k, tier));
}
