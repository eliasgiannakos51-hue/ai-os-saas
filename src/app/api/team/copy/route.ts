import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { CLIENT_HOME } from "@/lib/client-link/rules";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { may } from "@/lib/team/space";
import { copyTo, hasTeamPlan, itemIn, note, teamOf } from "@/lib/team/space-store";

export const dynamic = "force-dynamic";

/** «ΚΑΝ' ΤΟ ΔΙΚΟ ΜΟΥ» (docs/QUEUE.md TM46.3): a copy of something common in the person's own account, where they change it as they like; the one it came from stays as it is. POST { id }. No model, no charge. */
export async function POST(request: Request) {
  const no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
  const body = (await request.json().catch(() => null)) as { id?: unknown } | null, supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("not_authenticated", 401);
  if (typeof body?.id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.id)) return no("invalid", 400);
  const { allowed } = await checkRateLimit({ scope: "team_copy", identifier: user.id, maxAttempts: 60, windowMinutes: 60 });
  if (!allowed) return no("rate_limited", 429);
  try {
    const admin = createAdminClient(), team = await teamOf(admin, user, hasTeamPlan(user));
    if (!team) return no("no_team", 404);
    if (!may(team.standing, "copy")) return no("not_allowed", 403);
    const item = await itemIn(admin, team.ownerId, body.id), made = item ? await copyTo(admin, item, user.id) : null;
    if (!item || !made) return no("not_found", 404);
    await note(admin, team.ownerId, user, "copied", item.title);
    return NextResponse.json({ ok: true, href: `${CLIENT_HOME[item.kind]}${made}` });
  } catch (err) {
    logApiError("/api/team/copy", err, { userId: user.id });
    return no("failed", 500);
  }
}
