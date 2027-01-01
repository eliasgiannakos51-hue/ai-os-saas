import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFeatureOn } from "@/lib/flags/flags";
import { isPaused } from "@/lib/billing/problems";
import { appGate } from "@/lib/apps/app-access";
import { readDefinition, type AppDefinition } from "@/lib/apps/app-plan";
import { SLUG, VISITOR_KEY, base64url, slugFrom } from "@/lib/apps/app-public";

/**
 * THE SERVER HALF OF AN APP'S PUBLIC ADDRESS (numbers 169 and 172 of the
 * owner's list; 2026-12-20). No session is read anywhere in here: a
 * visitor has none. Everything goes through the service role, and every
 * query names the app it is about, so the only rows reachable are that
 * app's (supabase/migrations/20261222000000_app_public.sql).
 *
 * An app answers at its address only while ALL of these hold, checked on
 * every request rather than once at publish time, so that taking any one
 * of them back takes the address down with no further step:
 *   - its owner pressed «Δημόσια διεύθυνση» (public_slug is set);
 *   - its plan is approved;
 *   - "apps-tool" and "apps-public" are open to its owner;
 *   - its owner's plan still includes apps (appGate).
 */

export type PublicApp = { id: string; userId: string; slug: string; definition: AppDefinition; /** Drawn in its own look (components/app-builder/app-face.tsx): its owner has "apps-stage". */ dressed: boolean; /** Its account has not been paid for (lib/billing/problems.ts). */ paused: boolean };

export function newSlug(): string {
  return slugFrom(randomBytes(32));
}

export function newVisitorKey(): string {
  return base64url(randomBytes(32));
}

/** Only this is stored: a copy of app_visitors opens nobody's entries. */
export function hashVisitorKey(key: string): string {
  return createHash("sha256").update(key, "utf8").digest("hex");
}

export async function loadPublicApp(slug: string): Promise<PublicApp | null> {
  if (!SLUG.test(slug)) return null;
  const admin = createAdminClient();
  const { data: app, error } = await admin.from("user_apps").select("id, user_id, definition, status, public_slug").eq("public_slug", slug).maybeSingle();
  if (error) throw error;
  if (!app || app.status !== "approved") return null;
  const definition = readDefinition(app.definition);
  if (!definition) return null;
  const { data: owner } = await admin.auth.admin.getUserById(app.user_id);
  if (!owner?.user) return null;
  if (!(await isFeatureOn("apps-tool", owner.user)) || !(await isFeatureOn("apps-public", owner.user))) return null;
  if (!(await appGate(owner.user)).ok) return null;
  return { id: app.id, userId: app.user_id, slug, definition, dressed: await isFeatureOn("apps-stage", owner.user), paused: await isPaused(admin, String(app.user_id)) };
}

/** The visitor this key belongs to, in THIS app, or null. A key from another app is no key here. */
export async function findVisitor(app: PublicApp, key: unknown): Promise<string | null> {
  if (typeof key !== "string" || !VISITOR_KEY.test(key)) return null;
  const admin = createAdminClient();
  const { data } = await admin.from("app_visitors").select("id").eq("app_id", app.id).eq("key_hash", hashVisitorKey(key)).maybeSingle();
  if (!data) return null;
  await admin.from("app_visitors").update({ last_seen: new Date().toISOString() }).eq("id", data.id);
  return data.id as string;
}

export async function createVisitor(app: PublicApp): Promise<{ id: string; key: string } | null> {
  const key = newVisitorKey();
  const { data, error } = await createAdminClient()
    .from("app_visitors")
    .insert({ app_id: app.id, user_id: app.userId, key_hash: hashVisitorKey(key) })
    .select("id")
    .single();
  if (error || !data) return null;
  return { id: data.id as string, key };
}
