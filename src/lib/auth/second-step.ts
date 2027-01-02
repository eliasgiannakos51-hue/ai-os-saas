/**
 * A SECOND CODE AT THE SIGN-IN (docs/QUEUE.md SA3; the switch "second-step"), for whoever turned it on. The code is Supabase's own (TOTP, an authenticator app). This is what
 * src/proxy.ts asks of every request: an account that has one is not in with its password alone. The database asks the same of what goes to it directly
 * (supabase/migrations/20270127000000_second_step.sql).
 *
 * THE SWITCH DECIDES WHO MAY TURN IT ON, AND NOT WHETHER IT IS ASKED: whoever has it keeps it when the switch closes, and turns it off themselves.
 *
 * Pure, and without node's own modules, since the proxy reads it: scripts/tests/second-step.test.mjs runs it.
 */
export type WithFactors = { factors?: { id: string; factor_type?: string; status?: string }[] | null };
/** The level of a session, from its own token. The token was checked by getUser() before this is asked. */
export function levelOf(token: string | null | undefined): string | null {
  try {
    const part = (token ?? "").split(".")[1];
    if (!part) return null;
    const level = (JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/"))) as { aal?: unknown }).aal;
    return typeof level === "string" ? level : null;
  } catch { return null; }
}
export const secondFactor = (user: WithFactors | null | undefined): string | null => user?.factors?.find((f) => f.status === "verified")?.id ?? null;
export const needsSecondStep = (user: WithFactors | null | undefined, token: string | null | undefined): boolean => secondFactor(user) !== null && levelOf(token) !== "aal2";

export const SECOND_STEP_PAGE = "/second-step";
/** What answers before the code is given: the code itself, signing out, and what a sign-in does around it. */
export const beforeTheCode = (path: string): boolean => path === SECOND_STEP_PAGE || path === "/api/account/second-step" || path.startsWith("/api/auth/") || path.startsWith("/auth/");

/** The six digits of an app, however they were typed. */
export function readCode(raw: unknown): string | null {
  const code = typeof raw === "string" ? raw.replace(/[\s-]/g, "") : "";
  return /^\d{6}$/.test(code) ? code : null;
}
/** Where they were going. Only the sign-in's own two addresses, and the page where a forgotten password is written again. */
export const RESET_PAGE = "/reset-password?again=1";
