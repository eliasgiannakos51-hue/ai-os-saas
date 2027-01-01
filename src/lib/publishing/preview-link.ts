import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { parseEncryptionKey } from "@/lib/integrations/crypto";

/**
 * A LINK THAT SHOWS A SITE BEFORE IT IS PUBLISHED («Preview link»,
 * docs/design/approved/08-Site.png), for a customer or a partner who has no account: it says
 * which site and until when, and is signed, so neither can be changed. Nothing is stored: it
 * stops by itself after seven days, or the moment the site is deleted. The key is the one
 * that seals the connected accounts, under a name of its own.
 */
export const PREVIEW_DAYS = 7;
const LABEL = "ionexa/site/preview-link/v1", UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const sign = (body: Buffer) => createHmac("sha256", createHmac("sha256", parseEncryptionKey(process.env.INTEGRATION_ENCRYPTION_KEY)).update(LABEL).digest()).update(body).digest().subarray(0, 18);

/** False where the key is not set: then there is no such link to offer. */
export function previewLinksReady(): boolean {
  try { parseEncryptionKey(process.env.INTEGRATION_ENCRYPTION_KEY); return true; } catch { return false; }
}
export function previewToken(siteId: string, now = Date.now()): { token: string; until: string } {
  if (!UUID.test(siteId)) throw new Error("previewToken: not a site");
  const body = Buffer.alloc(20), until = Math.floor(now / 1000) + PREVIEW_DAYS * 86_400;
  Buffer.from(siteId.replace(/-/g, ""), "hex").copy(body);
  body.writeUInt32BE(until, 16);
  return { token: Buffer.concat([body, sign(body)]).toString("base64url"), until: new Date(until * 1000).toISOString() };
}
/** The site it shows, or null for a link that was changed, is over, or never was one. */
export function readPreviewToken(token: string, now = Date.now()): string | null {
  if (!/^[A-Za-z0-9_-]{51}$/.test(token)) return null;
  const raw = Buffer.from(token, "base64url"), body = raw.subarray(0, 20);
  if (raw.length !== 38 || !timingSafeEqual(raw.subarray(20), sign(body)) || body.readUInt32BE(16) * 1000 <= now) return null;
  const hex = body.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
