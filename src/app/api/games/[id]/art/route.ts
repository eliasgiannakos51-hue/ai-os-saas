import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { gameGate } from "@/lib/games/game-access";
import { acceptArt, readArt } from "@/lib/games/game-art";

export const dynamic = "force-dynamic";

/**
 * THE PERSON'S PICTURES IN ONE GAME (lib/games/game-art.ts): POST one, already
 * made small by the browser; DELETE ?name=pic2. Looked at again here — its kind,
 * its size, its bytes — because the browser is not asked to be honest. No
 * model, no charge: what is done with it is said in the next change.
 */
async function open(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const refuse = (code: string, status: number) => ({ ok: false as const, response: NextResponse.json({ ok: false, code }, { status }) });
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  if (!(await isFeatureOn("games-stage", user))) return refuse("not_enabled", 404);
  const gate = await gameGate(user);
  if (!gate.ok) return refuse(gate.code, 403);
  const { allowed } = await checkRateLimit({ scope: "game_art", identifier: user.id, maxAttempts: 60, windowMinutes: 60 });
  if (!allowed) return refuse("rate_limited", 429);
  const { data: game, error } = await supabase.from("user_games").select("id, art").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (error) {
    logApiError("/api/games/[id]/art", error, { stage: "read" });
    return refuse("failed", 500);
  }
  if (!game) return refuse("not_found", 404);
  return { ok: true as const, id, userId: user.id, art: readArt(game.art) };
}

async function save(id: string, userId: string, art: ReturnType<typeof readArt>) {
  const { error } = await createAdminClient().from("user_games").update({ art }).eq("id", id).eq("user_id", userId);
  if (!error) return NextResponse.json({ ok: true, art });
  logApiError("/api/games/[id]/art", error, { stage: "save" });
  return NextResponse.json({ ok: false, code: "not_saved" }, { status: 500 });
}

export async function POST(request: Request, props: { params: Promise<{ id: string }> }) {
  const found = await open(request, props);
  if (!found.ok) return found.response;
  const one = acceptArt(await request.json().catch(() => null), found.art);
  if (!one) return NextResponse.json({ ok: false, code: "bad_picture" }, { status: 400 });
  return save(found.id, found.userId, [...found.art, one]);
}

export async function DELETE(request: Request, props: { params: Promise<{ id: string }> }) {
  const found = await open(request, props);
  if (!found.ok) return found.response;
  const name = new URL(request.url).searchParams.get("name");
  return save(found.id, found.userId, found.art.filter((a) => a.name !== name));
}
