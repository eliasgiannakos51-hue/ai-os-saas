import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFeatureOn } from "@/lib/flags/flags";
import { isPaused } from "@/lib/billing/problems";
import sharp from "sharp";
import { logoPath } from "@/lib/images/brand-kit";
import { IMAGE_BUCKET } from "@/lib/images/image-studio";
import { greekToLatin } from "@/lib/text/greek-latin";
import { cleanProfile, type Profile } from "@/lib/business/profile";
import { soldBy } from "@/lib/payments/shop-store";
import type { Sold } from "@/lib/payments/shop";

/**
 * THE CARD OF A BUSINESS AT ITS OWN ADDRESS, /b/<slug> (docs/MASTER.md, Part 18 §5.2). It answers
 * only while its owner has it published and the switch "business-profile" is open to them, asked on
 * every request. Whoever opens it gets what the owner wrote for customers; how it speaks (`tone`) is for
 * the tools and is not in it.
 *
 * ITS NAME IS WORDS, not letters by chance, because it is read on a shop's window; and it stays the
 * card's for good, because it may be printed there.
 */
export const CARD_SLUG = /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/;
export type PublicCard = { profile: Omit<Profile, "tone" | "answered">; logo: string | null; paused: boolean; /** What it sells online (lib/payments/shop-store.ts). */ sold: Sold[] };

export function slugOf(name: string): string {
  const s = greekToLatin(name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ς/g, "σ")).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
  return s.length >= 3 ? s : `card-${s || "x"}`;
}

/** The logo inside the page itself, small: a signed address would carry the account's own number to every stranger, and would stop opening while the page is still on a screen. */
export async function smallLogo(userId: string): Promise<string | null> {
  const { data } = await createAdminClient().storage.from(IMAGE_BUCKET).download(logoPath(userId));
  if (!data) return null;
  const small = await sharp(Buffer.from(await data.arrayBuffer()), { limitInputPixels: 50_000_000 }).resize({ width: 240, height: 240, fit: "inside", withoutEnlargement: true }).webp({ quality: 88 }).toBuffer();
  return `data:image/webp;base64,${small.toString("base64")}`;
}

export async function loadCard(slug: string): Promise<PublicCard | null> {
  if (!CARD_SLUG.test(slug)) return null;
  const admin = createAdminClient();
  const { data, error } = await admin.from("business_profiles").select("user_id, profile").eq("card_slug", slug).eq("card_published", true).maybeSingle();
  if (error?.code === "42P01" || error?.code === "PGRST205") return null;
  if (error) throw error;
  if (!data) return null;
  const { data: owner } = await admin.auth.admin.getUserById(data.user_id);
  if (!owner?.user || !(await isFeatureOn("business-profile", owner.user))) return null;
  const { tone: _tone, answered: _answered, ...profile } = cleanProfile(data.profile);
  const [logo, paused, sold] = await Promise.all([smallLogo(data.user_id).catch(() => null), isPaused(admin, data.user_id), soldBy(owner.user)]);
  return { profile, logo, paused, sold };
}
