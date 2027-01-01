import "server-only";
import { randomBytes } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFeatureOn } from "@/lib/flags/flags";
import { isPaused } from "@/lib/billing/problems";
import { SLUG, slugFrom } from "@/lib/apps/app-public";
import { gameGate } from "@/lib/games/game-access";
import { artScript, readArt } from "@/lib/games/game-art";
import { sealGame } from "@/lib/games/game-html";

/**
 * A GAME AT ITS OWN ADDRESS, /g/<slug> (the owner's «11. GAMES»: «Publish σε
 * δική του διεύθυνση»). No session is read: a player has none. It answers only
 * while its owner has it published, the switch "games-stage" is open to that owner
 * and their plan includes Games — asked on every request, as an app's address
 * is (lib/apps/app-public-server.ts), so taking any of them back takes it down.
 *
 * What a player gets is the sealed file the owner plays (lib/games/game-html.ts):
 * no network, no storage, no way out of its frame.
 */
export type PublicGame = { title: string; locale: string; html: string; /** Its account has not been paid for (lib/billing/problems.ts). */ paused: boolean };

export const newGameSlug = () => slugFrom(randomBytes(32));

export async function loadPublicGame(slug: string): Promise<PublicGame | null> {
  if (!SLUG.test(slug)) return null;
  const admin = createAdminClient();
  const { data: game, error } = await admin.from("user_games").select("user_id, title, locale, html, art").eq("public_slug", slug).maybeSingle();
  if (error) throw error;
  if (!game || typeof game.html !== "string" || !game.html) return null;
  const { data: owner } = await admin.auth.admin.getUserById(game.user_id);
  if (!owner?.user) return null;
  if (!(await isFeatureOn("games-stage", owner.user)) || !(await gameGate(owner.user)).ok) return null;
  return { title: String(game.title ?? "").slice(0, 80) || "Ionexa", locale: String(game.locale ?? "en"), html: sealGame(game.html, artScript(readArt(game.art))), paused: await isPaused(admin, String(game.user_id)) };
}
