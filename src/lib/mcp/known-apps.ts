import "server-only";
import { unstable_cache } from "next/cache";
import { discoverSignIn } from "@/lib/mcp/oauth";
import { insecureLocalAllowed } from "@/lib/mcp/ssrf";
import { logApiError } from "@/lib/log-error";

/**
 * APPS CONNECTED WITH ONE PRESS: the addresses each company publishes for its
 * own MCP server, all with a sign-in a client can introduce itself to (checked
 * 2027-01-02 against each company's published endpoint list).
 *
 * «Φαίνονται μόνο όσες δουλεύουν πραγματικά» (the owner, «12. CONNECT»). The
 * list is what MAY be shown: readyApps asks each of them, twice a day, whether
 * its sign-in is there, and only those that answer are drawn. A company that
 * closes or moves its address disappears from the page by itself.
 *
 * APPS THAT MOVE MONEY ARE NOT HERE (Stripe, PayPal, Square have such addresses):
 * a payment is one wrong press away. Whoever wants one connects it by its address.
 */
export type KnownApp = { id: string; name: string; url: string };

export const KNOWN_APPS: readonly KnownApp[] = [
  { id: "notion", name: "Notion", url: "https://mcp.notion.com/mcp" },
  { id: "canva", name: "Canva", url: "https://mcp.canva.com/mcp" },
  { id: "figma", name: "Figma", url: "https://mcp.figma.com/mcp" },
  { id: "linear", name: "Linear", url: "https://mcp.linear.app/mcp" },
  { id: "atlassian", name: "Jira & Confluence", url: "https://mcp.atlassian.com/v2/mcp" },
  { id: "intercom", name: "Intercom", url: "https://mcp.intercom.com/mcp" },
  { id: "supabase", name: "Supabase", url: "https://mcp.supabase.com/mcp" },
  { id: "vercel", name: "Vercel", url: "https://mcp.vercel.com" },
  { id: "sentry", name: "Sentry", url: "https://mcp.sentry.dev/mcp" },
  { id: "neon", name: "Neon", url: "https://mcp.neon.tech/mcp" },
  { id: "posthog", name: "PostHog", url: "https://mcp.posthog.com/mcp" },
];

/** Twelve hours: a company's address does not move within a day, and each page view must not ask eleven of them. */
const ASK_AGAIN_SECONDS = 12 * 60 * 60;
/** The page waits this long for them and no longer. */
const PATIENCE_MS = 6_000;

const askAll = unstable_cache(
  async (): Promise<string[]> => {
    const answers = await Promise.all(
      KNOWN_APPS.map(async (app) => {
        const late = new Promise<null>((resolve) => AbortSignal.timeout(PATIENCE_MS).addEventListener("abort", () => resolve(null)));
        return (await Promise.race([discoverSignIn(app.url).catch(() => null), late])) ? app.id : null;
      })
    );
    const ready = answers.filter((id): id is string => id !== null);
    // None at all is this server without a way out, not eleven companies closing together: not remembered.
    if (ready.length === 0) throw new Error("no known app answered");
    return ready;
  },
  ["mcp-known-apps-1"],
  { revalidate: ASK_AGAIN_SECONDS }
);

export async function readyApps(): Promise<KnownApp[]> {
  // A stand-in on this machine for the browser test, under the same test switch as the address guard's.
  const local = insecureLocalAllowed() && process.env.MCP_LOCAL_APP ? [{ id: "local", name: "Stand-in", url: process.env.MCP_LOCAL_APP }] : [];
  if (local.length > 0) return local;
  try {
    const ready = await askAll();
    return KNOWN_APPS.filter((app) => ready.includes(app.id));
  } catch (err) {
    logApiError("mcp:known-apps", err);
    return [];
  }
}
