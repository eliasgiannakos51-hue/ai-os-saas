import { createHash, randomBytes } from "node:crypto";

/**
 * A KEY TO THE IONEXA API (docs/QUEUE.md PAR-28; the switch "public-api"): «ion_» and thirty-two bytes that nobody chose. It is shown to its
 * person once and kept nowhere: what is stored is what it hashes to. A hash with no salt is enough here and would not be for a
 * password, because there is nothing to guess: 2^256 of them.
 *
 * Pure: scripts/tests/public-api.test.mjs runs it.
 */
export const KEY = /^ion_[A-Za-z0-9_-]{43}$/;
export const MOST_KEYS = 10;
export const hashOf = (key: string): string => createHash("sha256").update(key).digest("hex");
export function newKey(): { key: string; hash: string; starts: string } {
  const key = `ion_${randomBytes(32).toString("base64url")}`;
  return { key, hash: hashOf(key), starts: key.slice(0, 8) };
}
/** The key a request came with, or null. Only in the header: in an address it would be in every log on the way. */
export function keyIn(header: string | null): string | null {
  const said = /^Bearer\s+(\S+)$/i.exec(header?.trim() ?? "")?.[1] ?? "";
  return KEY.test(said) ? said : null;
}
