import "server-only";
import { decryptSecret, encryptSecret, tokenContext } from "@/lib/integrations/crypto";

/**
 * A SIGN-IN THAT HAS BEGUN: what the way back needs, kept in the browser that
 * began it, in a cookie only the server reads, encrypted with the account's own
 * binding. So the way back works for the same browser AND the same account AND
 * the same `state`, or not at all: a link somebody else prepared connects
 * nothing (the reasoning of the Google and Slack callback,
 * src/app/api/integrations/[provider]/callback/route.ts).
 */
export const PENDING_COOKIE = "ionexa_mcp_signin";
export const PENDING_SECONDS = 600;

export type Pending = {
  state: string;
  verifier: string;
  at: number;
  name: string;
  url: string;
  issuer: string;
  clientId: string;
  clientSecret: string | null;
  tokenEndpoint: string;
  revocationEndpoint: string | null;
  resource: string;
};

export const sealPending = (userId: string, p: Pending) => encryptSecret(JSON.stringify(p), tokenContext(userId, "mcp", "pending"));

export function openPending(userId: string, text: string | undefined): Pending | null {
  if (!text) return null;
  try {
    const p = JSON.parse(decryptSecret(text, tokenContext(userId, "mcp", "pending"))) as Pending;
    return typeof p.state === "string" && p.state.length >= 20 && Date.now() - p.at < PENDING_SECONDS * 1000 ? p : null;
  } catch {
    return null;
  }
}
