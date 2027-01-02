import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { may, mayWith } from "@/lib/team/space";
import { hasTeamPlan, itemIn, teamOf } from "@/lib/team/space-store";
import { MOST_TOGETHER_CHARS, beforeSitting, hereWith, nowOf, sittingsOf, writeOver } from "@/lib/team/together-store";

export const dynamic = "force-dynamic";

/**
 * ONE DOCUMENT, WRITTEN BY SEVERAL PEOPLE AT ONCE (docs/QUEUE.md CO51.1; lib/team/together-store.ts), behind "team-space".
 * POST { item, rev, place, html?, title? }: I am here; with `html`, this is what I made of number `rev`. The answer has who
 * else is here and, when the document is not what the page thinks it is, what it is now; `wrote` is false when somebody was
 * first, and then nothing was written. GET ?item: who changed what; &before=<sitting>: the whole as it was before it.
 * Who the person is in the team, and what the team may do with this, is read again on every request. No model, no charge.
 */
const UUID = /^[0-9a-f-]{36}$/i, no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
async function asked(id: unknown, write: boolean) {
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("not_authenticated", 401);
  // Two people who write for an hour ask about two thousand times each.
  const { allowed } = await checkRateLimit({ scope: "team_write", identifier: user.id, maxAttempts: 6_000, windowMinutes: 60 });
  if (!allowed) return no("rate_limited", 429);
  if (typeof id !== "string" || !UUID.test(id)) return no("invalid", 400);
  const admin = createAdminClient(), team = await teamOf(admin, user, hasTeamPlan(user)), item = team && may(team.standing, "see") ? await itemIn(admin, team.ownerId, id) : null;
  if (!team || !item || item.kind !== "document") return no("not_found", 404);
  return write && !mayWith(team.standing, "write", item) ? no("not_allowed", 403) : { admin, user, item };
}
const failed = (err: unknown) => { logApiError("/api/team/write", err); return no("failed", 500); };

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { item?: unknown; rev?: unknown; place?: unknown; html?: unknown; title?: unknown } | null;
  const rev = Number(body?.rev), place = Number.isInteger(body?.place) ? Math.min(Math.max(Number(body!.place), -1), 100_000) : -1;
  if (!Number.isInteger(rev) || rev < 0 || (body?.html !== undefined && typeof body.html !== "string") || (body?.title !== undefined && typeof body.title !== "string")) return no("invalid", 400);
  if (typeof body?.html === "string" && body.html.length > MOST_TOGETHER_CHARS) return no("too_long", 413);
  try {
    const a = await asked(body?.item, true);
    if (a instanceof NextResponse) return a;
    const writes = typeof body?.html === "string", done = writes ? await writeOver(a.admin, { item: a.item, user: a.user, rev, html: body!.html as string, title: body!.title as string | undefined }) : await nowOf(a.admin, a.item);
    if (done === null) return no("not_found", 404);
    if (done === "not_ready") return no("not_ready", 503);
    const now = "now" in done ? done.now : done, here = await hereWith(a.admin, a.item, a.user, place);
    // The words travel when they are not what the page sent or said that it has.
    return NextResponse.json({ ok: true, wrote: "now" in done && done.ok, rev: now.rev, title: now.title, here, ...(now.rev !== rev || writes ? { html: now.html } : {}) });
  } catch (err) { return failed(err); }
}

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams, before = q.get("before");
  if (before !== null && !UUID.test(before)) return no("invalid", 400);
  try {
    const a = await asked(q.get("item"), before !== null);
    if (a instanceof NextResponse) return a;
    if (before === null) return NextResponse.json({ ok: true, sittings: await sittingsOf(a.admin, a.item, a.user.id) });
    const html = await beforeSitting(a.admin, a.item, before);
    return html === null ? no("not_found", 404) : NextResponse.json({ ok: true, html });
  } catch (err) { return failed(err); }
}
