import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { isUuid } from "@/lib/projects/project";
import { getSiteUrl } from "@/lib/site-url";
import { skillLinksReady, skillToken } from "@/lib/skills/share";

/** A link to give a skill with (lib/skills/share.ts). Made for a skill of the person's own; nothing is stored. */
export async function POST(_request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params, supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("skills-stage", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const { allowed } = await checkRateLimit({ scope: "skills_share", identifier: user.id, maxAttempts: 60, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  try {
    if (!skillLinksReady()) return NextResponse.json({ ok: false, code: "not_configured" }, { status: 503 });
    const { data, error } = isUuid(id) ? await supabase.from("user_skills").select("id").eq("id", id).eq("user_id", user.id).maybeSingle() : { data: null, error: null };
    if (error) throw error;
    if (!data) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
    const { token, until } = skillToken(id);
    return NextResponse.json({ ok: true, url: `${getSiteUrl()}/dashboard/skills?from=${token}`, until });
  } catch (err) {
    logApiError("/api/skills/[id]/share", err, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
