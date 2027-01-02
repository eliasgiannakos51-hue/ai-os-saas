import { createHash, randomBytes } from "node:crypto";

/**
 * CODES FOR A LOST PHONE: ten, of sixteen letters each, shown once. What is kept of each is its hash with the account's id in it, so that a list of hashes says nothing and
 * the same code of two people is two rows. Letters that look like others (0, O, 1, I) are not used. Pure: scripts/tests/second-step.test.mjs runs it.
 */
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const HOW_MANY = 10;
export function newRecoveryCodes(random: (n: number) => Uint8Array = randomBytes): string[] {
  return Array.from({ length: HOW_MANY }, () => Array.from(random(16), (b) => LETTERS[b % 32]).join("").replace(/(.{4})(?=.)/g, "$1-"));
}
/** As it was typed: with or without lines between, in small letters too. */
export function readRecovery(raw: unknown): string | null {
  const code = typeof raw === "string" ? raw.toUpperCase().replace(/[\s-]/g, "") : "";
  return code.length === 16 && [...code].every((c) => LETTERS.includes(c)) ? code : null;
}
export const hashRecovery = (userId: string, code: string): string => createHash("sha256").update(`ionexa:recovery:${userId}:${code.replace(/-/g, "")}`).digest("hex");
