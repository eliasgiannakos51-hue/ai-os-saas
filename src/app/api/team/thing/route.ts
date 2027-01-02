import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { may, mayWith } from "@/lib/team/space";
import { hasTeamPlan, itemIn, teamOf } from "@/lib/team/space-store";
import { isThingKind, type Said } from "@/lib/team/things";
import { putThing, thingBefore, thingNow } from "@/lib/team/things-store";
import { hereWith, sittingsOf } from "@/lib/team/together-store";

export const dynamic = "force-dynamic";

/**
 * A SHEET OR A PRESENTATION, WRITTEN BY SEVERAL PEOPLE AT ONCE (docs/QUEUE.md CO51.1; lib/team/things-store.ts), behind "team-space",
 * and asked in the same way as a document (src/app/api/team/write/route.ts): POST { item, rev, place, body? }: I am here; with
 * `body`, this is what I made of number `rev`. The answer has who else is here and, when it is not what the page thinks it
 * is, what it is now; `wrote` is false when somebody was first, and then nothing was written. GET ?item: who changed
 * what; &before=<sitting>: the whole as it was before it. No model, no charge.
 */
const UUID = /^[0-9a-f-]{36}$/i, no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
/** As long as a request may be; a sheet with more in it is written by one. */
const MOST_CHARS = 3_500_000;
/** A cell of any tab: (tab * 10,000 + row) * 26 + column (src/components/sheets/sheets-stage.tsx). */
const LAST_PLACE = 2_000_000_000;
async function asked(id: unknown, write: boolean) {
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("not_authenticated", 401);
  const { allowed } = await checkRateLimit({ scope: "team_write", identifier: user.id, maxAttempts: 6_000, windowMinutes: 60 });
  if (!allowed) return no("rate_limited", 429);
  if (typeof id !== "string" || !UUID.test(id)) return no("invalid", 400);
  const admin = createAdminClient(), team = await teamOf(admin, user, hasTeamPlan(user)), item = team && may(team.standing, "see") ? await itemIn(admin, team.ownerId, id) : null;
  if (!team || !item || !isThingKind(item.kind)) return no("not_found", 404);
  return write && !mayWith(team.standing, "write", item) ? no("not_allowed", 403) : { admin, user, item, kind: item.kind };
}
const failed = (err: unknown) => { logApiError("/api/team/thing", err); return no("failed", 500); };

export async function POST(request: Request) {
  const text = await request.text();
  if (text.length > MOST_CHARS) return no("too_long", 413);
  let sent: { item?: unknown; rev?: unknown; place?: unknown; body?: unknown } | null = null;
  try { sent = JSON.parse(text); } catch { /* answered below */ }
  const rev = Number(sent?.rev), place = Number.isInteger(sent?.place) ? Math.min(Math.max(Number(sent!.place), -1), LAST_PLACE) : -1;
  if (!sent || !Number.isInteger(rev) || rev < 0) return no("invalid", 400);
  try {
    const a = await asked(sent.item, true);
    if (a instanceof NextResponse) return a;
    const writes = sent.body !== undefined, t = await getTranslations("dashboard.sheets"), said: Said = { tab: (n) => t("sheet.tab", { n }) };
    const done = writes ? await putThing(a.admin, { item: a.item, kind: a.kind, user: a.user, rev, raw: sent.body, said }) : await thingNow(a.admin, a.item, a.kind);
    if (done === null) return no("not_found", 404);
    if (done === "not_ready") return no("not_ready", 503);
    if (done === "invalid") return no("invalid", 400);
    const now = "now" in done ? done.now : done, here = await hereWith(a.admin, a.item, a.user, place);
    return NextResponse.json({ ok: true, wrote: "now" in done && done.ok, rev: now.rev, title: now.title, here, ...(now.rev !== rev || writes ? { body: now.body } : {}) });
  } catch (err) { return failed(err); }
}

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams, before = q.get("before");
  if (before !== null && !UUID.test(before)) return no("invalid", 400);
  try {
    const a = await asked(q.get("item"), before !== null);
    if (a instanceof NextResponse) return a;
    if (before === null) return NextResponse.json({ ok: true, sittings: await sittingsOf(a.admin, a.item, a.user.id) });
    const body = await thingBefore(a.admin, a.item, a.kind, before);
    return body === null ? no("not_found", 404) : NextResponse.json({ ok: true, body });
  } catch (err) { return failed(err); }
}
