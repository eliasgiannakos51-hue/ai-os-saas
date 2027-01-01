import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { loadSkills, toSkill } from "@/lib/skills/load";
import { MAX_SKILLS, cleanSkill } from "@/lib/skills/write";

/** The person's skills that are followed: their names and when, for the «/» of the Chat's field. */
export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("skills-stage", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const skills = (await loadSkills(supabase, user.id)).filter((s) => s.enabled);
  return NextResponse.json({ ok: true, skills: skills.map((s) => ({ id: s.id, name: s.name, whenUsed: s.whenUsed })) });
}

/** One more skill, as the person saw it on the screen. What may not be in it is taken out here and said (lib/skills/write.ts). */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("skills-stage", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const { allowed } = await checkRateLimit({ scope: "skills_write", identifier: user.id, maxAttempts: 120, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  try {
    const read = cleanSkill(await request.json().catch(() => null));
    if (!read) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
    const { count, error: counted } = await supabase.from("user_skills").select("id", { count: "exact", head: true }).eq("user_id", user.id);
    if (counted) throw counted;
    if ((count ?? 0) >= MAX_SKILLS) return NextResponse.json({ ok: false, code: "too_many", limit: MAX_SKILLS }, { status: 409 });
    const { data, error } = await supabase.from("user_skills").insert({ user_id: user.id, name: read.body.name, when_used: read.body.whenUsed, steps: read.body.steps }).select("*").single();
    if (error || !data) throw error ?? new Error("no row");
    return NextResponse.json({ ok: true, skill: toSkill(data), removed: read.removed });
  } catch (err) {
    logApiError("/api/skills", err, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
