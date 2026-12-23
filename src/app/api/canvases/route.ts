import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { MAX_CANVAS_TITLE, SAVED_CANVASES_LIST, isCanvasKind, readContent, type CanvasKind } from "@/lib/canvases/saved";

export const dynamic = "force-dynamic";

/**
 * SAVED WHITEBOARDS AND DASHBOARDS: the list of one kind, and a new one
 * (2026-12-23). Table and rules: supabase/migrations/20261225000000_user_canvases.sql
 * (RLS: the person's own rows only). Each kind behind its own switch.
 */
const SWITCH_OF: Record<CanvasKind, "whiteboard-tool" | "dashboards-tool"> = { whiteboard: "whiteboard-tool", dashboard: "dashboards-tool" };

async function signedIn() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return { supabase, user };
}

export async function GET(request: Request) {
  try {
    const kind = new URL(request.url).searchParams.get("kind");
    if (!isCanvasKind(kind)) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
    const { supabase, user } = await signedIn();
    if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
    if (!(await isFeatureOn(SWITCH_OF[kind], user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
    const { data, error } = await supabase
      .from("user_canvases")
      .select("id, title, updated_at")
      .eq("user_id", user.id)
      .eq("kind", kind)
      .order("updated_at", { ascending: false })
      .limit(SAVED_CANVASES_LIST);
    if (error) {
      logApiError("/api/canvases", error, { userId: user.id });
      return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
    }
    return NextResponse.json({ ok: true, canvases: data ?? [] });
  } catch (err) {
    logApiError("/api/canvases", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as { kind?: unknown; title?: unknown; content?: unknown } | null;
    const kind = body?.kind;
    if (!isCanvasKind(kind)) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
    const { supabase, user } = await signedIn();
    if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
    if (!(await isFeatureOn(SWITCH_OF[kind], user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
    // A new board is made once per board a person starts: 120 an hour is far above that.
    const { allowed } = await checkRateLimit({ scope: "canvases_create", identifier: user.id, maxAttempts: 120, windowMinutes: 60 });
    if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
    const content = readContent(kind, body?.content);
    const title = typeof body?.title === "string" ? body.title.trim().slice(0, MAX_CANVAS_TITLE) : "";
    const { data, error } = await supabase.from("user_canvases").insert({ user_id: user.id, kind, title, content }).select("id, title, updated_at").single();
    if (error || !data) {
      logApiError("/api/canvases", error, { userId: user.id, stage: "insert" });
      return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
    }
    return NextResponse.json({ ok: true, canvas: data });
  } catch (err) {
    logApiError("/api/canvases", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
