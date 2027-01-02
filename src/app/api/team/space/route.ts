import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { ACTS, isAccess, isLets, isTeamKind, letsFor, may } from "@/lib/team/space";
import { businessOf, shareBusiness } from "@/lib/team/business";
import { isBlank } from "@/lib/business/profile";
import { hasTeamPlan, itemIn, mineFor, note, setLets, share, spaceOf, teamOf } from "@/lib/team/space-store";

export const dynamic = "force-dynamic";

/**
 * WHAT A TEAM HAS IN COMMON (docs/QUEUE.md TM46; lib/team/space.ts), behind "team-space", which is asked of the team's OWNER.
 * GET: the space as this person may see it. POST { kind, id }: puts something of their own in it. DELETE { id }: takes it
 * out, and the thing stays where it is. PATCH { member, access }: what somebody may do; PATCH { item, lets }: what the
 * team may do with one thing, said by whoever put it there or an admin; PATCH { business }: one business for
 * everybody in it, said by whoever has the team (lib/team/business.ts). Who the person is in the team
 * is read again on every request. No model, no charge.
 */
const UUID = /^[0-9a-f-]{36}$/i, no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
async function asked() {
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("not_authenticated", 401);
  const admin = createAdminClient(), team = await teamOf(admin, user, hasTeamPlan(user));
  return team ? { admin, user, team } : no("no_team", 404);
}
/** Whether there is one business for all, what it is called, and whether this person has written one of their own, which is before it. */
async function shownBusiness(admin: ReturnType<typeof createAdminClient>, ownerId: string, userId: string) {
  const { shared, profile } = await businessOf(admin, ownerId);
  return { shared, name: profile.name, written: !isBlank(profile), own: userId !== ownerId && !isBlank((await businessOf(admin, userId)).profile) };
}
const failed = (err: unknown) => { logApiError("/api/team/space", err); return no("failed", 500); };

export async function GET(request: Request) {
  try {
    const a = await asked();
    if (a instanceof NextResponse) return a;
    // ?mine=1: what this person may still put in.
    if (new URL(request.url).searchParams.get("mine") === "1") return may(a.team.standing, "share") ? NextResponse.json({ ok: true, mine: await mineFor(a.admin, a.team, a.user.id) }) : no("not_allowed", 403);
    return NextResponse.json({ ok: true, standing: a.team.standing, may: ACTS.filter((act) => may(a.team.standing, act)), ...(await spaceOf(a.admin, a.team, a.user.id)), business: await shownBusiness(a.admin, a.team.ownerId, a.user.id) });
  } catch (err) { return failed(err); }
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { kind?: unknown; id?: unknown } | null;
  if (!isTeamKind(body?.kind) || typeof body.id !== "string" || !UUID.test(body.id)) return no("invalid", 400);
  try {
    const a = await asked();
    if (a instanceof NextResponse) return a;
    if (!may(a.team.standing, "share")) return no("not_allowed", 403);
    const { allowed } = await checkRateLimit({ scope: "team_share", identifier: a.user.id, maxAttempts: 120, windowMinutes: 60 });
    if (!allowed) return no("rate_limited", 429);
    const done = await share(a.admin, a.team, a.user, body.kind, body.id);
    return done === "ok" ? NextResponse.json({ ok: true }) : no(done, done === "not_yours" ? 404 : 409);
  } catch (err) { return failed(err); }
}

export async function DELETE(request: Request) {
  const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
  if (typeof body?.id !== "string" || !UUID.test(body.id)) return no("invalid", 400);
  try {
    const a = await asked();
    if (a instanceof NextResponse) return a;
    const item = await itemIn(a.admin, a.team.ownerId, body.id);
    if (!item) return no("not_found", 404);
    if (!may(a.team.standing, item.shared_by === a.user.id ? "take_back_own" : "take_back_any")) return no("not_allowed", 403);
    const { error } = await a.admin.from("team_items").delete().eq("id", item.id).eq("owner_id", a.team.ownerId);
    if (error) throw error;
    await note(a.admin, a.team.ownerId, a.user, "unshared", item.title);
    return NextResponse.json({ ok: true });
  } catch (err) { return failed(err); }
}

export async function PATCH(request: Request) {
  const body = (await request.json().catch(() => null)) as { member?: unknown; access?: unknown; business?: unknown; item?: unknown; lets?: unknown } | null;
  if (typeof body?.business === "boolean") return oneBusiness(body.business);
  if (body?.item !== undefined) return theyMay(body.item, body.lets);
  if (typeof body?.member !== "string" || !UUID.test(body.member) || !isAccess(body.access)) return no("invalid", 400);
  try {
    const a = await asked();
    if (a instanceof NextResponse) return a;
    if (!may(a.team.standing, "set_access")) return no("not_allowed", 403);
    const { admin } = a, { data, error } = await admin.from("team_members").update({ access: body.access }).eq("id", body.member).eq("owner_id", a.team.ownerId).select("member_email").maybeSingle();
    if (error) throw error;
    if (!data) return no("not_found", 404);
    await note(a.admin, a.team.ownerId, a.user, "access", String(data.member_email));
    return NextResponse.json({ ok: true });
  } catch (err) { return failed(err); }
}

async function oneBusiness(on: boolean) {
  try {
    const a = await asked();
    if (a instanceof NextResponse) return a;
    if (a.team.standing !== "owner") return no("not_allowed", 403);
    const name = await shareBusiness(a.admin, a.team.ownerId, on);
    if (name === null) return no("none_written", 409);
    await note(a.admin, a.team.ownerId, a.user, on ? "shared" : "unshared", name);
    return NextResponse.json({ ok: true });
  } catch (err) { return failed(err); }
}

async function theyMay(id: unknown, lets: unknown) {
  if (typeof id !== "string" || !UUID.test(id) || !isLets(lets)) return no("invalid", 400);
  try {
    const a = await asked();
    if (a instanceof NextResponse) return a;
    const item = await itemIn(a.admin, a.team.ownerId, id);
    if (!item) return no("not_found", 404);
    // Whoever may take it out of the space says what may be done with it in there.
    if (!may(a.team.standing, item.shared_by === a.user.id ? "take_back_own" : "take_back_any")) return no("not_allowed", 403);
    if (!letsFor(item.kind).includes(lets)) return no("invalid", 400);
    return (await setLets(a.admin, item, a.user, lets)) ? NextResponse.json({ ok: true }) : no("not_ready", 503);
  } catch (err) { return failed(err); }
}
