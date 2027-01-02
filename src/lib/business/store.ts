import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logApiError } from "@/lib/log-error";
import { BUSINESS_RULE, EMPTY_PROFILE, businessFacts, cleanProfile, isBlank, type Profile } from "@/lib/business/profile";
import type { RememberedBrand } from "@/lib/memory/brand";
import { knownIn, knownLine } from "@/lib/business/other-languages";

/**
 * THE PROFILE OF AN ACCOUNT, READ (lib/business/profile.ts says what it is; the table is
 * supabase/migrations/20270108000000_business_profile.sql). Every query names the account, because
 * some callers hold the server's own client.
 */
export type StoredProfile = { profile: Profile; slug: string | null; published: boolean; /** False before the migration: there is nowhere to keep one. */ ready: boolean };
const missing = (error: { code?: string } | null) => error?.code === "42P01" || error?.code === "PGRST205";

export async function loadProfile(supabase: SupabaseClient, userId: string): Promise<StoredProfile> {
  const { data, error } = await supabase.from("business_profiles").select("profile, card_slug, card_published").eq("user_id", userId).maybeSingle();
  if (error && !missing(error)) throw error;
  return { profile: data ? cleanProfile(data.profile) : EMPTY_PROFILE, slug: typeof data?.card_slug === "string" ? data.card_slug : null, published: data?.card_published === true, ready: !error };
}

const PROFILE_KEPT_MS = 60_000;
const profileKnown = new Map<string, { on: boolean; at: number }>();
/** Whether the switch is open to this account; asked only for one that has a profile. Kept for a minute, as lib/ai/next/uses-next.ts keeps its own. */
async function isOn(userId: string): Promise<boolean> {
  const before = profileKnown.get(userId);
  if (before && Date.now() - before.at < PROFILE_KEPT_MS) return before.on;
  const [{ createAdminClient }, { isFeatureOn }] = await Promise.all([import("@/lib/supabase/admin"), import("@/lib/flags/flags")]);
  const { data } = await createAdminClient().auth.admin.getUserById(userId);
  const on = data?.user ? await isFeatureOn("business-profile", data.user) : false;
  if (profileKnown.size > 5_000) profileKnown.clear();
  profileKnown.set(userId, { on, at: Date.now() });
  return on;
}

/** The profile a tool may use: written, and the switch open. Null otherwise, and when it cannot be read: a tool never stops because of it. */
export async function profileFor(supabase: SupabaseClient, userId: string): Promise<Profile | null> {
  try {
    const { profile } = await loadProfile(supabase, userId);
    if (!isBlank(profile)) return (await isOn(userId)) ? profile : null;
    // None of their own: the one of the team they work in, if whoever has it shares it (lib/team/business.ts).
    return await (await import("@/lib/team/business")).teamBusiness(userId);
  } catch (err) {
    logApiError("business:profileFor", err, { userId });
    return null;
  }
}

/**
 * THE BLOCK EVERY TOOL PUTS BESIDE ITS MEMORY, or "". It is not memory: the person wrote it on a
 * page of its own, so it is there whether or not Ionexa remembers conversations. It changes as
 * rarely as they do, and rides in the same kept prefix (lib/memory/store.ts says why).
 */
export async function businessBlock(supabase: SupabaseClient, userId: string): Promise<string> {
  const p = await profileFor(supabase, userId);
  return p ? `\n\n${BUSINESS_RULE}\n${businessFacts(p)}` : "";
}

/** The name and the colours: the profile's where it has them, and what Chat was told where it has not. */
export async function withProfileBrand(supabase: SupabaseClient, userId: string, remembered: RememberedBrand): Promise<RememberedBrand> {
  const p = await profileFor(supabase, userId);
  return p ? { name: p.name || remembered.name, colours: p.colours.length ? p.colours.map((hex) => ({ said: hex, hex })) : remembered.colours } : remembered;
}

/** «Ίδιο γλωσσάρι παντού» (docs/MASTER.md, Part 18 §5.7): what a document, a file or a site is told when it is translated into a language that the business already speaks. Or "". */
export async function businessWords(supabase: SupabaseClient, userId: string, language: string, words: string): Promise<string> {
  const p = await profileFor(supabase, userId);
  return p ? knownLine(knownIn(p, language, words)) : "";
}
