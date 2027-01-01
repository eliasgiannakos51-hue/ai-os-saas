import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { requireJsonBody } from "@/lib/security/cross-site";
import { getSiteUrl } from "@/lib/site-url";
import { acceptPendingTeamInvite } from "@/lib/team/accept-pending-invite";
import { JOIN_TOKEN, LINK_DAYS, isAccess, linkOpen, mayInviteAs } from "@/lib/team/space";
import { hasTeamPlan, linkOf, newLink, note, teamOf } from "@/lib/team/space-store";

export const dynamic = "force-dynamic";

/**
 * A LINK THAT ASKS ONE PERSON IN (docs/QUEUE.md TM46.1). POST { access }: makes one, for seven days; the address is shown
 * once and the table keeps its hash. PUT { token }: whoever has it, signed in, comes into the team, if there is a
 * seat: the seat and the plan are asked where every invitation asks them (lib/team/accept-pending-invite.ts).
 */
const no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });

export async function POST(request: Request) {
  if (requireJsonBody(request)) return no("unsupported_media_type", 415);
  const body = (await request.json().catch(() => null)) as { access?: unknown } | null, supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("not_authenticated", 401);
  if (!isAccess(body?.access)) return no("invalid", 400);
  const { allowed } = await checkRateLimit({ scope: "team_link", identifier: user.id, maxAttempts: 20, windowMinutes: 60 });
  if (!allowed) return no("rate_limited", 429);
  try {
    const admin = createAdminClient(), team = await teamOf(admin, user, hasTeamPlan(user));
    if (!team) return no("no_team", 404);
    if (!mayInviteAs(team.standing, body.access)) return no("not_allowed", 403);
    return NextResponse.json({ ok: true, url: `${getSiteUrl()}/dashboard/team?join=${await newLink(admin, team, user, body.access)}`, days: LINK_DAYS });
  } catch (err) {
    logApiError("/api/team/join", err, { userId: user.id });
    return no("failed", 500);
  }
}

export async function PUT(request: Request) {
  if (requireJsonBody(request)) return no("unsupported_media_type", 415);
  const body = (await request.json().catch(() => null)) as { token?: unknown } | null, supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user?.email) return no("not_authenticated", 401);
  if (typeof body?.token !== "string" || !JOIN_TOKEN.test(body.token)) return no("gone", 404);
  const { allowed } = await checkRateLimit({ scope: "team_join", identifier: user.id, maxAttempts: 20, windowMinutes: 60 });
  if (!allowed) return no("rate_limited", 429);
  try {
    const admin = createAdminClient(), link = await linkOf(admin, body.token), email = user.email.toLowerCase();
    if (!link || !linkOpen(link, Date.now())) return no("gone", 404);
    if (link.owner_id === user.id) return no("yours", 409);
    // Whoever made it may still ask people in: an admin who was taken off left no door behind them.
    const maker = (await admin.auth.admin.getUserById(link.created_by)).data?.user, still = maker ? await teamOf(admin, maker, link.created_by === link.owner_id) : null;
    if (still?.ownerId !== link.owner_id || !mayInviteAs(still.standing, link.access)) return no("gone", 404);
    const { data: mine, error: looked } = await admin.from("team_members").select("owner_id").eq("member_user_id", user.id).eq("status", "active").limit(1);
    if (looked) throw looked;
    if (mine?.length) return no(String(mine[0].owner_id) === link.owner_id ? "already" : "elsewhere", 409);
    // The link is taken in one statement, so that it asks in one person and not two.
    const { data: taken, error: notTaken } = await admin.from("team_invite_links").update({ used_by: user.id, used_at: new Date().toISOString() }).eq("id", link.id).is("used_at", null).select("id");
    if (notTaken) throw notTaken;
    if (!taken?.length) return no("gone", 404);
    // An invitation by email that was already waiting is left waiting when there is no seat.
    const { data: waiting } = await admin.from("team_members").select("id").eq("owner_id", link.owner_id).eq("member_email", email).maybeSingle();
    const { error: asked } = await admin.from("team_members").upsert({ owner_id: link.owner_id, member_email: email, access: link.access, status: "invited" }, { onConflict: "owner_id,member_email" });
    if (asked) throw asked;
    await acceptPendingTeamInvite(user.id, email, link.owner_id);
    const { data: row, error: read } = await admin.from("team_members").select("status").eq("owner_id", link.owner_id).eq("member_email", email).maybeSingle();
    if (read) throw read;
    if (row?.status !== "active") {
      // No seat: the row goes, and the link asks again when there is one.
      if (!waiting) await admin.from("team_members").delete().eq("owner_id", link.owner_id).eq("member_email", email).eq("status", "invited");
      await admin.from("team_invite_links").update({ used_by: null, used_at: null }).eq("id", link.id);
      return no("no_seat", 409);
    }
    await note(admin, link.owner_id, user, "joined");
    return NextResponse.json({ ok: true });
  } catch (err) {
    logApiError("/api/team/join", err, { userId: user.id });
    return no("failed", 500);
  }
}
