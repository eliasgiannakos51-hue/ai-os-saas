import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPlan } from "@/lib/billing/plans";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { logApiError } from "@/lib/log-error";
import { mergeUserMetadata } from "@/lib/auth/user-metadata";
import { teamSeatLimit } from "@/lib/team/team-grant-policy";

// Best-effort, called on every dashboard page load (see dashboard/layout.tsx)
// for the currently logged-in user. A no-op for the overwhelming majority
// of requests — only does anything when this exact email has a pending
// ('invited') row in team_members. Uses the admin client since this reads/
// writes another user's (the owner's) data, which RLS would otherwise block.
//
// `ownerId`: the one team a link asked them into (app/api/team/join/route.ts). Without it, whichever asked.
export async function acceptPendingTeamInvite(userId: string, email: string, ownerId?: string): Promise<void> {
  if (!email) return;

  try {
    const admin = createAdminClient();

    const waiting = admin
      .from("team_members")
      .select("id, owner_id")
      .eq("member_email", email.toLowerCase())
      .eq("status", "invited");
    const { data: pending, error: pendingError } = await (ownerId ? waiting.eq("owner_id", ownerId) : waiting).maybeSingle();

    if (pendingError || !pending) return;

    const { data: ownerData, error: ownerError } = await admin.auth.admin.getUserById(
      pending.owner_id
    );
    // An account of ADMIN_EMAILS has the enterprise plan without paying for it, here as in api/team/invite: until
    // 2027-01-01 it could ask people in, and nobody it asked ever came in.
    const ownerTier = isAdminEmail(ownerData?.user?.email) ? "enterprise" : (ownerData?.user?.user_metadata?.subscription_tier as string | undefined);
    if (ownerError || !ownerTier || !getPlan(ownerTier)?.capabilities.teamCollaboration) return;

    // A SEAT, NOT ONLY A PLAN (2026-11-05, ΑΣ-1.16). The invitation was
    // checked against the owner's seats when it was SENT (api/team/invite);
    // the owner may have dropped seats or plans since. Over the limit the
    // invitation stays pending — nothing is refused for good — and the
    // next sync of the owner's plan (lib/team/sync-team-grants.ts) is the
    // same rule applied to the members already in.
    const seatLimit = teamSeatLimit({
      tier: ownerTier,
      seatCount: Number(ownerData?.user?.user_metadata?.seat_count) || 0,
      active: true,
    });
    if (Number.isFinite(seatLimit)) {
      const { count, error: countError } = await admin
        .from("team_members")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", pending.owner_id)
        .eq("status", "active");
      if (countError || (count ?? 0) >= seatLimit) return;
    }

    const { error: updateInviteError } = await admin
      .from("team_members")
      .update({
        member_user_id: userId,
        status: "active",
        joined_at: new Date().toISOString(),
      })
      .eq("id", pending.id);
    if (updateInviteError) {
      logApiError("accept-pending-invite", updateInviteError, { stage: "update_invite" });
      return;
    }

    // THE GRANT GOES IN ITS OWN FIELD. It used to be written over
    // `subscription_tier` — the member's OWN plan — which destroyed the
    // only record that they paid for anything. Two consequences, both
    // silent: a member on a higher plan than the owner was downgraded the
    // moment they accepted, and leaving the team later wrote "free" over a
    // subscription Stripe was still charging for.
    //
    // resolvePlanSlug now returns the HIGHER of the two, so a grant can
    // only ever add.
    // Two keys, merged in one statement. The read that used to precede this
    // existed only to be spread back over the write, and that spread is what
    // made a concurrent Stripe webhook able to undo the grant — or be undone
    // by it. There is nothing to read here any more.
    const merged = await mergeUserMetadata(
      userId,
      { team_granted_tier: ownerTier, team_owner_id: pending.owner_id },
      { context: "accept-pending-invite" }
    );
    if (!merged) {
      logApiError("accept-pending-invite", new Error("merge_user_metadata failed"), {
        stage: "update_user",
      });
    }
  } catch (err) {
    logApiError("accept-pending-invite", err);
  }
}
