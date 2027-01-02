import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { may, mayWith } from "@/lib/team/space";
import { drawn, hasTeamPlan, itemIn, teamOf } from "@/lib/team/space-store";
import { settle, takeBack, writeComment } from "@/lib/team/comments-store";

export const dynamic = "force-dynamic";

/** COMMENTS BESIDE SOMETHING COMMON (docs/QUEUE.md CO51.2; lib/team/comments.ts), behind "team-space". POST { item, part, body, replyTo }; PATCH { id, done }; DELETE { id }. Who the person is in the team is read again each time. No model, no charge. */
const UUID = /^[0-9a-f-]{36}$/i, no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
async function asked(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null, supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("not_authenticated", 401);
  const { allowed } = await checkRateLimit({ scope: "team_comment", identifier: user.id, maxAttempts: 120, windowMinutes: 60 });
  if (!allowed) return no("rate_limited", 429);
  const admin = createAdminClient(), team = await teamOf(admin, user, hasTeamPlan(user));
  if (!team) return no("no_team", 404);
  if (!may(team.standing, "comment")) return no("not_allowed", 403);
  return { body: body ?? {}, admin, user, team };
}
const failed = (err: unknown) => { logApiError("/api/team/comments", err); return no("failed", 500); };

export async function POST(request: Request) {
  try {
    const a = await asked(request);
    if (a instanceof NextResponse) return a;
    const { body, admin, user, team } = a, item = typeof body.item === "string" && UUID.test(body.item) ? await itemIn(admin, team.ownerId, body.item) : null, now = item && (await drawn(admin, item));
    if (!item || !now) return no("not_found", 404);
    if (!mayWith(team.standing, "comment", item)) return no("not_allowed", 403);
    const made = await writeComment(admin, team, user, item, now.parts.map((p) => ({ key: p.key, name: p.name })), body);
    return typeof made === "string" ? no(made, made === "full" ? 409 : 400) : NextResponse.json({ ok: true, comment: made });
  } catch (err) { return failed(err); }
}

export async function PATCH(request: Request) {
  try {
    const a = await asked(request);
    if (a instanceof NextResponse) return a;
    if (typeof a.body.id !== "string" || !UUID.test(a.body.id) || typeof a.body.done !== "boolean") return no("invalid", 400);
    return (await settle(a.admin, a.team.ownerId, a.user, a.body.id, a.body.done)) ? NextResponse.json({ ok: true }) : no("not_found", 404);
  } catch (err) { return failed(err); }
}

export async function DELETE(request: Request) {
  try {
    const a = await asked(request);
    if (a instanceof NextResponse) return a;
    if (typeof a.body.id !== "string" || !UUID.test(a.body.id)) return no("invalid", 400);
    return (await takeBack(a.admin, a.team.ownerId, a.user.id, a.body.id, may(a.team.standing, "take_back_any"))) ? NextResponse.json({ ok: true }) : no("not_found", 404);
  } catch (err) { return failed(err); }
}
