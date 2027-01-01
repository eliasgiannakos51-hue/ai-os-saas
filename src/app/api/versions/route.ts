import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { isVersionTool, listVersions, restoreVersion } from "@/lib/work/versions";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The earlier versions of one piece of work (src/lib/work/versions.ts). `ready: false`: the table is not there yet. */
export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_signed_in" }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const tool = params.get("tool");
  const id = params.get("id") ?? "";
  if (!isVersionTool(tool) || !UUID.test(id)) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  try {
    const versions = await listVersions(supabase, user.id, tool, id);
    return NextResponse.json({ ok: true, ready: versions !== null, versions: versions ?? [] });
  } catch (err) {
    logApiError("/api/versions", err, { stage: "list" });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}

/** Back to one of them. What is there now is kept first. */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_signed_in" }, { status: 401 });
  const { allowed } = await checkRateLimit({ scope: "work_versions", identifier: user.id, maxAttempts: 120, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
  if (typeof body?.id !== "string" || !UUID.test(body.id)) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  try {
    const back = await restoreVersion(supabase, user.id, body.id);
    if (!back) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
    return NextResponse.json({ ok: true, ...back });
  } catch (err) {
    logApiError("/api/versions", err, { stage: "restore" });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
