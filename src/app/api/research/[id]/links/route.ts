import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { publicPageState } from "@/lib/rebuild/reference";
import { validResearchSources } from "@/lib/research/stage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60; // @function-limit 60

/** Addresses asked at once, and at most for one report. */
const AT_ONCE = 8;
const MOST = 60;

/**
 * WHICH OF A REPORT'S SOURCES STILL OPEN (the owner's «7. DEEP RESEARCH»:
 * «κανένας σύνδεσμος να μην είναι νεκρός»). Each address was a page when the
 * report was written; this asks it once more, through the address guard Rebuild
 * uses (lib/rebuild/reference.ts, publicPageState). Only "gone" is ever said to
 * the reader. No model, no charge.
 */
export async function GET(_request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_signed_in" }, { status: 401 });
  if (!(await isFeatureOn("research-stage", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const { allowed } = await checkRateLimit({ scope: "research_links", identifier: user.id, maxAttempts: 60, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  const { data, error } = await supabase.from("research_reports").select("id, sources").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (error) {
    logApiError("/api/research/[id]/links", error, { stage: "read" });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
  if (!data) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
  const urls = [...new Set(validResearchSources(data.sources).map((s) => s.url))].slice(0, MOST);
  const links: Record<string, string> = {};
  for (let i = 0; i < urls.length; i += AT_ONCE) {
    await Promise.all(urls.slice(i, i + AT_ONCE).map(async (url) => { links[url] = await publicPageState(url).catch(() => "unsure"); }));
  }
  return NextResponse.json({ ok: true, links }, { headers: { "Cache-Control": "private, max-age=3600" } });
}
