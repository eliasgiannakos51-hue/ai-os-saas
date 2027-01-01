import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { suspendedIn, suspendedUserIds } from "@/lib/auth/suspended-accounts";
import { checkCronAuth } from "@/lib/cron-auth";
import { roundFor } from "@/lib/footage/make";
import { logApiError } from "@/lib/log-error";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 300; // @function-limit 300

const PROJECTS = 20;
const LONGEST_MS = 240_000;

/**
 * THE VIDEOS AND FILMS NOBODY IS LOOKING AT, every five minutes (vercel.json): what is
 * ready at the provider is kept, what waits is started, what was never going to come is
 * given up and its credits go back. The provider calls us when a clip is done
 * (api/webhooks/footage); this is for the call that did not arrive.
 *
 * Auth: CRON_SECRET, fail-closed, same as every other cron route.
 */
export async function GET(request: Request) {
  const auth = checkCronAuth(request);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  const began = Date.now();
  try {
    const admin = createAdminClient();
    const suspended = await suspendedUserIds(admin, "/api/cron/footage");
    const takes = () => admin.from("footage_takes").select("project_id").not("user_id", "in", suspendedIn(suspended));
    const { data: making, error } = await takes().in("status", ["working", "storing"]).order("created_at", { ascending: true }).limit(500);
    // Before its migration is run there is nothing to sweep.
    if (error) return NextResponse.json({ ok: true, projects: 0, note: "no table yet" });
    // What only waits comes after, and not for ever: a film that was paused days ago does not stand in the way of today's.
    const { data: waiting } = await takes().eq("status", "waiting").gt("created_at", new Date(began - 24 * 60 * 60_000).toISOString()).order("created_at", { ascending: true }).limit(500);
    const projects = [...new Set(([...(making ?? []), ...(waiting ?? [])] as { project_id: string }[]).map((r) => r.project_id))].slice(0, PROJECTS);
    let looked = 0;
    for (const id of projects) {
      if (Date.now() - began > LONGEST_MS) break;
      await roundFor(id, true).catch((err) => logApiError("/api/cron/footage", err, { project: id }));
      looked++;
    }
    return NextResponse.json({ ok: true, projects: looked });
  } catch (err) {
    logApiError("/api/cron/footage", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
