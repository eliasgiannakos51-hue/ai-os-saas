import "server-only";
import { EMPTY_PROFILE, cleanProfile, isBlank, type Profile } from "@/lib/business/profile";
import { isFeatureOn } from "@/lib/flags/flags";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * ONE BUSINESS FOR A TEAM (docs/QUEUE.md TM46.3, «κοινό Brand Kit»; the switch "team-space"). Whoever has the team says, once, that
 * the people in it work for the same business; from then on a member WHO HAS WRITTEN NO BUSINESS OF THEIR OWN has the
 * owner's in every tool: the name, the colours, the tone, the prices, the hours. What they write on their own page is always
 * before it, and what anybody told Chat stays theirs alone: this is the page «Η επιχείρησή μου» and never a memory.
 *
 * Asked again within a minute, so that somebody who leaves the team does not keep it.
 */
type Admin = ReturnType<typeof createAdminClient>;
const TEAM_KEPT_MS = 60_000;
const kept = new Map<string, { profile: Profile | null; at: number }>();
/** Before the migration there is no such column, and nothing is shared. */
const notReady = (error: { code?: string } | null) => ["42P01", "42703", "PGRST205", "PGRST204"].includes(error?.code ?? "");

export async function businessOf(admin: Admin, ownerId: string): Promise<{ shared: boolean; profile: Profile }> {
  const { data, error } = await admin.from("business_profiles").select("profile, team_shared").eq("user_id", ownerId).maybeSingle();
  if (error && !notReady(error)) throw error;
  return { shared: data?.team_shared === true, profile: data ? cleanProfile(data.profile) : EMPTY_PROFILE };
}

/** The business that somebody works for, when they have written none of their own; null when nobody shares one with them. */
export async function teamBusiness(userId: string): Promise<Profile | null> {
  const before = kept.get(userId);
  if (before && Date.now() - before.at < TEAM_KEPT_MS) return before.profile;
  const admin = createAdminClient();
  const { data, error } = await admin.from("team_members").select("owner_id").eq("member_user_id", userId).eq("status", "active").limit(1);
  if (error && !notReady(error)) throw error;
  const ownerId = data?.[0]?.owner_id, theirs = ownerId ? await businessOf(admin, String(ownerId)) : null;
  // With the switch closed there is no team's space, and nothing of it that goes on behind it: it is asked of the owner, as all of it is (space-store.ts teamOf).
  const open = theirs?.shared && !isBlank(theirs.profile) && (await isFeatureOn("team-space", (await admin.auth.admin.getUserById(String(ownerId))).data.user)), profile = open && theirs ? theirs.profile : null;
  if (kept.size > 5_000) kept.clear();
  kept.set(userId, { profile, at: Date.now() });
  return profile;
}

/** Said by whoever has the team, for a business that is written; false when there is none to share. */
export async function shareBusiness(admin: Admin, ownerId: string, on: boolean): Promise<string | null> {
  const { profile } = await businessOf(admin, ownerId);
  if (on && isBlank(profile)) return null;
  const { data, error } = await admin.from("business_profiles").update({ team_shared: on }).eq("user_id", ownerId).select("user_id");
  if (error) throw error;
  return data?.length ? profile.name || profile.kind || "·" : null;
}
