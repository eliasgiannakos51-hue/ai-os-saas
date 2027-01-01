import "server-only";
import { NextResponse } from "next/server";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { CLIP_MODES, CLIP_SIZES, MAX_SCENE_SECONDS, MIN_SCENE_SECONDS, type ClipMode, type ClipSize } from "@/lib/footage/plan";
import { clipCredits, clipsReady, footageGate, pictureCredits } from "@/lib/footage/make";

/**
 * WHAT THE PAGES OF VIDEO AND FILMS START WITH: every price on this account, and the
 * earlier ones by name. Null is «not for this person yet»: a plan below the tool's, no
 * provider's key, or 20270103000000_footage.sql not run. The page then shows what was
 * there before, which needs none of them.
 */
export async function footageStart(user: User, kind: "video" | "film") {
  const supabase = await createClient();
  const [gate, { data, error }] = await Promise.all([
    footageGate(user),
    supabase.from("footage_projects").select("id, title, updated_at").eq("user_id", user.id).eq("kind", kind).order("updated_at", { ascending: false }).limit(30),
  ]);
  if (error || gate instanceof NextResponse) return null;
  const picture = pictureCredits(gate);
  if (picture === null) return null;
  const row = (mode: ClipMode, size: ClipSize) => Array.from({ length: MAX_SCENE_SECONDS + 1 }, (_, s) => (s < MIN_SCENE_SECONDS ? 0 : clipCredits(gate, mode, size, s)));
  const clips = clipsReady() ? (Object.fromEntries(CLIP_MODES.map((m) => [m, Object.fromEntries(CLIP_SIZES.map((s) => [s, row(m, s)]))])) as Record<ClipMode, Record<ClipSize, number[]>>) : null;
  return { prices: { picture, clips }, list: ((data ?? []) as { id: string; title: string; updated_at: string }[]).map((r) => ({ id: r.id, title: r.title, updatedAt: r.updated_at, cover: null })) };
}
