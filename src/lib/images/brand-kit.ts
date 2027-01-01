import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { IMAGE_BUCKET, IMAGE_URL_TTL_SECONDS } from "@/lib/images/image-studio";
import { readBrand, type RememberedBrand } from "@/lib/memory/brand";
import { withProfileBrand } from "@/lib/business/store";
import { loadMemories } from "@/lib/memory/store";

/**
 * THE BRAND KIT OF THE IMAGE TOOL: the name and the colours the memory already holds
 * (lib/memory/brand.ts), and one logo, kept with the person's pictures at an address of
 * its own. It goes when the account goes, as everything under their folder does
 * (purge_user_storage, 20261019000000_generated_images.sql).
 */
export const logoPath = (userId: string) => `${userId}/brand/logo.png`;

/** A name said once, long ago, still counts: as many rows as Translate looks through for it. */
const MEMORY_WINDOW = 200;

export async function brandOf(supabase: SupabaseClient, userId: string): Promise<RememberedBrand> {
  return withProfileBrand(supabase, userId, readBrand(await loadMemories(supabase, userId, MEMORY_WINDOW).catch(() => [])));
}
export async function brandColours(supabase: SupabaseClient, userId: string): Promise<string[]> {
  return (await brandOf(supabase, userId)).colours.map((c) => c.hex ?? c.said).slice(0, 4);
}
export async function logoUrl(userId: string): Promise<string | null> {
  const { data } = await createAdminClient().storage.from(IMAGE_BUCKET).createSignedUrl(logoPath(userId), IMAGE_URL_TTL_SECONDS);
  return data?.signedUrl ?? null;
}
