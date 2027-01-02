import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { writerGate } from "@/lib/documents/writer-access";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { decide, propose } from "@/lib/team/propose";
import { may, mayWith } from "@/lib/team/space";
import { hasTeamPlan, itemIn, teamOf } from "@/lib/team/space-store";
import { workSignal } from "@/lib/work/stop";

export const dynamic = "force-dynamic";
export const maxDuration = 120; // @function-limit 120

/** «@Ionexa» IN A COMMENT (docs/QUEUE.md CO51.3; lib/team/propose.ts), behind "team-space". POST { item, id }: a proposal for the section the comment is on, charged as spent to whoever wrote it. PATCH { item, id, use }: put in by whoever has the document, or left; no model, no charge. */
const UUID = /^[0-9a-f-]{36}$/i, no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
async function asked(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null, supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("not_authenticated", 401);
  const { allowed } = await checkRateLimit({ scope: "team_proposal", identifier: user.id, maxAttempts: 60, windowMinutes: 60 });
  if (!allowed) return no("rate_limited", 429);
  if (typeof body?.item !== "string" || !UUID.test(body.item) || typeof body.id !== "string" || !UUID.test(body.id)) return no("invalid", 400);
  const admin = createAdminClient(), team = await teamOf(admin, user, hasTeamPlan(user));
  if (!team) return no("no_team", 404);
  if (!may(team.standing, "comment")) return no("not_allowed", 403);
  const item = await itemIn(admin, team.ownerId, body.item);
  if (!item) return no("not_found", 404);
  return mayWith(team.standing, "comment", item) ? { body, id: body.id, admin, user, team, item } : no("not_allowed", 403);
}
const failed = (err: unknown) => { logApiError("/api/team/comments/proposal", err); return no("failed", 500); };

export async function POST(request: Request) {
  try {
    const a = await asked(request);
    if (a instanceof NextResponse) return a;
    if (!anyProviderConfigured(process.env)) return no("not_configured", 503);
    if (!(await writerGate(a.user)).ok) return no("not_included", 403);
    const made = await propose(a.admin, a.user, a.item, a.id, await workSignal(request, a.user));
    if (made.ok) return NextResponse.json({ ok: true, proposal: made.proposal, creditsCharged: made.creditsCharged });
    return "response" in made ? made.response : no(made.code, made.status);
  } catch (err) { return failed(err); }
}

export async function PATCH(request: Request) {
  try {
    const a = await asked(request);
    if (a instanceof NextResponse) return a;
    if (typeof a.body.use !== "boolean") return no("invalid", 400);
    const done = await decide(a.admin, a.user, a.item, a.id, a.body.use, may(a.team.standing, "take_back_any"));
    return done.ok ? NextResponse.json({ ok: true }) : no(done.code, done.status);
  } catch (err) { return failed(err); }
}
