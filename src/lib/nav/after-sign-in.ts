/**
 * WHERE SOMEBODY WHO WAS SIGNED OUT COMES BACK TO (src/proxy.ts, src/app/login/login-form.tsx,
 * src/app/signup/signup-flow.tsx). Two addresses and no other shape: IOWork's one-press connect with its code
 * (2026-12-12), and a link that asks somebody into a team (2027-01-01, src/app/api/team/join/route.ts), which is
 * usually opened by a person who has no account yet. Without it the code was lost at the sign-in.
 *
 * Pure: scripts/tests/after-sign-in.test.mjs.
 */
const BACK = [/^\/dashboard\/iowork\?pair=[A-Za-z0-9-]{4,16}$/, /^\/dashboard\/team\?join=[A-Za-z0-9_-]{43}$/];

/** The `next` of a sign-in, when it is one of the two; otherwise undefined. */
export const backTo = (next: string | null | undefined): string | undefined => (next && BACK.some((shape) => shape.test(next)) ? next : undefined);

/** The `?next=` that the sign-in page is given for an address somebody asked for signed out, or nothing. */
export function signInSearch(u: URL): string {
  for (const key of ["pair", "join"]) {
    const value = u.searchParams.get(key), next = value && backTo(`${u.pathname}?${key}=${value}`);
    if (next) return `?next=${encodeURIComponent(next)}`;
  }
  return "";
}
