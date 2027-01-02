import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { LEAST_LETTERS, hitsIn, loosePattern } from "@/lib/meetings/inside";

export const dynamic = "force-dynamic";

/** A WORD INSIDE EVERY MEETING THERE IS (lib/meetings/inside.ts), behind "meeting-outcome": the line it was said in and its second. The person's own meetings, no model and no charge. */
export async function GET(request: Request) {
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 80), supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "unauthenticated" }, { status: 401 });
  if (!(await isFeatureOn("meeting-outcome", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  if (q.length < LEAST_LETTERS) return NextResponse.json({ ok: true, hits: [] });
  const { allowed } = await checkRateLimit({ scope: "meeting_search", identifier: user.id, maxAttempts: 600, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  try {
    const like = loosePattern(q), find = (column: "transcript" | "summary") => supabase.from("meetings").select("id, title, lines, transcript, summary, created_at").eq("user_id", user.id).ilike(column, like).order("created_at", { ascending: false }).limit(20);
    const [said, summed] = await Promise.all([find("transcript"), find("summary")]);
    if (said.error || summed.error) throw said.error ?? summed.error;
    const rows = [...(said.data ?? []), ...(summed.data ?? []).filter((r) => !(said.data ?? []).some((s) => s.id === r.id))].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    return NextResponse.json({ ok: true, hits: hitsIn(rows as Parameters<typeof hitsIn>[0], q) });
  } catch (err) {
    logApiError("/api/meetings/search", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
