import "server-only";

/**
 * Whether this account's requests go to the newer models (lib/ai/next/next-models.ts), kept for a
 * minute: a page asks the model several times. An answer that cannot be had is «the ones of today».
 *
 * Imported inside, as lib/ai/providers/eu-only.ts does and for its reason: the router's own graph
 * reaches no package of a vendor.
 */
const NEXT_KEPT_MS = 60_000;
const nextKnown = new Map<string, { on: boolean; at: number }>();
export async function usesNext(userId: string, now: number = Date.now()): Promise<boolean> {
  const before = nextKnown.get(userId);
  if (before && now - before.at < NEXT_KEPT_MS) return before.on;
  let on = false;
  try {
    const [{ createAdminClient }, { isFeatureOn }] = await Promise.all([import("@/lib/supabase/admin"), import("@/lib/flags/flags")]);
    const { data } = await createAdminClient().auth.admin.getUserById(userId);
    on = data?.user ? await isFeatureOn("next-models", data.user) : false;
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(`[next-models] could not read the switch: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (nextKnown.size > 5_000) nextKnown.clear();
  nextKnown.set(userId, { on, at: now });
  return on;
}
