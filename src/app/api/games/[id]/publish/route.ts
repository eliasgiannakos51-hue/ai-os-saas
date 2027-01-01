import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { gameGate } from "@/lib/games/game-access";
import { newGameSlug } from "@/lib/games/game-public";

export const dynamic = "force-dynamic";

/**
 * «PUBLISH» A GAME, OR TAKE IT BACK (docs/design/approved/10-Games.png). POST
 * { on: true } gives a written game an address, /g/<slug>; { on: false } takes
 * it away and the address answers 404 from that moment. Published again it
 * gets a NEW one: an address that was handed out and withdrawn stays withdrawn.
 * No model, no charge.
 */
export async function POST(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const body = (await request.json().catch(() => null)) as { on?: unknown } | null;
  if (typeof body?.on !== "boolean") return NextResponse.json({ ok: false, code: "invalid_body" }, { status: 400 });
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_signed_in" }, { status: 401 });
  if (!(await isFeatureOn("games-stage", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const gate = await gameGate(user);
  if (!gate.ok) return NextResponse.json({ ok: false, code: gate.code }, { status: 403 });
  const { allowed } = await checkRateLimit({ scope: "game_publish", identifier: user.id, maxAttempts: 30, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  try {
    const { data: game, error } = await supabase.from("user_games").select("id, html").eq("id", id).eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    if (!game) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
    if (body.on && !game.html) return NextResponse.json({ ok: false, code: "not_built" }, { status: 409 });
    const slug = body.on ? newGameSlug() : null;
    // The server's write: the account may not update its games (20261024000000_user_games.sql).
    const { error: saveError } = await createAdminClient().from("user_games").update({ public_slug: slug }).eq("id", id).eq("user_id", user.id);
    if (saveError) throw saveError;
    return NextResponse.json({ ok: true, slug });
  } catch (err) {
    logApiError("/api/games/[id]/publish", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
