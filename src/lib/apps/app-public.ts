import type { AppLook } from "@/lib/apps/app-look";
import type { AppCollection, AppDefinition, AppScreen } from "@/lib/apps/app-plan";

/**
 * WHAT A STRANGER SEES OF AN APP (the owner's list of 510, numbers 169 and
 * 172; 2026-12-20). An app at its public address (/app/<slug>) shows only
 * the screens its definition gives to the role "customer", and only the
 * collections those screens point at. Everything the definition gives to
 * "owner" stays behind the owner's sign-in, at /dashboard/app-builder/<id>.
 *
 * What a visitor may do, per screen kind:
 *   form  (customer)                  add a row to that collection
 *   list  (customer, visibility own)  read and remove THEIR OWN rows
 *   list  (customer, visibility owner) nothing: such a list is never shown
 *
 * The last line is the rule that keeps one visitor out of another's
 * entries: a list of a collection whose visibility is "owner" would be
 * every row anybody wrote, so it is dropped here and refused by the route
 * (api/app/[slug]/records) for the same reason.
 *
 * Pure and client-safe; the key helpers that need crypto take it as an
 * argument so this file runs in the browser and in node:test alike.
 */

export type PublicView = { title: string; screens: AppScreen[]; collections: AppCollection[]; look?: AppLook };

export function visitorScreen(definition: AppDefinition, screen: AppScreen): boolean {
  if (screen.role !== "customer") return false;
  const collection = definition.collections.find((c) => c.key === screen.collection);
  if (!collection) return false;
  return screen.kind === "form" || collection.visibility === "own";
}

export function publicView(definition: AppDefinition): PublicView {
  const screens = definition.screens.filter((s) => visitorScreen(definition, s));
  const keys = new Set(screens.map((s) => s.collection));
  return { title: definition.title, screens, collections: definition.collections.filter((c) => keys.has(c.key)), ...(definition.look ? { look: definition.look } : {}) };
}

/** A visitor may add to this collection: a customer form screen points at it. */
export function visitorMayAdd(definition: AppDefinition, collection: string): boolean {
  return definition.screens.some((s) => s.kind === "form" && s.collection === collection && visitorScreen(definition, s));
}

/** A visitor may read and remove their own rows here: a customer list of an "own" collection points at it. */
export function visitorMayList(definition: AppDefinition, collection: string): boolean {
  return definition.screens.some((s) => s.kind === "list" && s.collection === collection && visitorScreen(definition, s));
}

/** The address: twelve lowercase letters and digits, the same shape the migration checks. */
export const SLUG = /^[a-z0-9]{12}$/;
/** A visitor's key: 43 base64url characters, 32 random bytes. */
export const VISITOR_KEY = /^[A-Za-z0-9_-]{43}$/;

const SLUG_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** Twelve characters from 36: 62 bits, from bytes the caller drew. 252 = 36 × 7, so no letter is likelier than another. */
export function slugFrom(bytes: Uint8Array): string {
  let out = "";
  for (const b of bytes) {
    if (b >= 252) continue;
    out += SLUG_ALPHABET[b % 36];
    if (out.length === 12) return out;
  }
  throw new Error("slugFrom: not enough bytes");
}

export function base64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The visitor's key travels in the address after #, which a browser never sends to a server. */
export function visitorLink(origin: string, slug: string, key: string): string {
  return `${origin}/app/${slug}#k=${key}`;
}

export function keyFromHash(hash: string): string | null {
  const m = /^#k=([A-Za-z0-9_-]{43})$/.exec(hash);
  return m ? m[1] : null;
}
