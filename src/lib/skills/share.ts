import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { parseEncryptionKey } from "@/lib/integrations/crypto";

/**
 * A SKILL GIVEN TO SOMEBODY ELSE («κοινή χρήση», the owner's «29. SKILLS», part 5). The link says
 * which skill and until when, signed like the link of a site's draft
 * (lib/publishing/preview-link.ts) with a key of its own name. Whoever opens it, signed in, reads
 * its name, when it is for and its steps, and keeps a copy or not: what its owner changes later,
 * or deletes, does not reach into anybody's copy. It stops by itself after thirty days.
 */
export const SHARE_DAYS = 30;
const LABEL = "ionexa/skills/share-link/v1", UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const seal = (body: Buffer) => createHmac("sha256", createHmac("sha256", parseEncryptionKey(process.env.INTEGRATION_ENCRYPTION_KEY)).update(LABEL).digest()).update(body).digest().subarray(0, 18);

/** False where the key is not set: then there is no such link to offer. */
export function skillLinksReady(): boolean {
  try { parseEncryptionKey(process.env.INTEGRATION_ENCRYPTION_KEY); return true; } catch { return false; }
}
export function skillToken(skillId: string, now = Date.now()): { token: string; until: string } {
  if (!UUID.test(skillId)) throw new Error("skillToken: not a skill");
  const body = Buffer.alloc(20), until = Math.floor(now / 1000) + SHARE_DAYS * 86_400;
  Buffer.from(skillId.replace(/-/g, ""), "hex").copy(body);
  body.writeUInt32BE(until, 16);
  return { token: Buffer.concat([body, seal(body)]).toString("base64url"), until: new Date(until * 1000).toISOString() };
}
/** The skill it shows, or null for a link that was changed, is over, or never was one. */
export function readSkillToken(token: unknown, now = Date.now()): string | null {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{51}$/.test(token) || !skillLinksReady()) return null;
  const raw = Buffer.from(token, "base64url"), body = raw.subarray(0, 20);
  if (raw.length !== 38 || !timingSafeEqual(raw.subarray(20), seal(body)) || body.readUInt32BE(16) * 1000 <= now) return null;
  const hex = body.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
