import { plain } from "@/lib/client-link/rules";

/**
 * WHAT PEOPLE REPORT (docs/QUEUE.md H41.3, H41.4, CM43.4): what the forms, the routes, the
 * owner's list and the tests share. Pure.
 */
export const REPORT_KINDS = ["problem", "answer", "content"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];
/** What may be wrong with something published. «illegal» and «child» are read first. */
export const CONTENT_REASONS = ["child", "illegal", "person", "copied", "deceives", "other"] as const;
export type ContentReason = (typeof CONTENT_REASONS)[number];
export const isContentReason = (v: unknown): v is ContentReason => typeof v === "string" && (CONTENT_REASONS as readonly string[]).includes(v);
const FIRST: readonly string[] = ["child", "illegal"];

export const LEAST_WORDS = 10;
export const MOST_WORDS = 2_000;
export const MOST_QUOTED = 8_000;
/** A screenshot, made small by the page that sends it (components/reports/report-problem.tsx). */
export const MOST_PICTURE_BYTES = 1_500_000;
export const words = (v: unknown, most = MOST_WORDS): string => plain(v, most);
export const isEmail = (v: string): boolean => v.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

/** A page of the app, as a path and nothing of what stood after it: a search or an id in the address is the person's. */
export function pageOf(v: unknown): string {
  if (typeof v !== "string" || !v.startsWith("/") || v.startsWith("//")) return "";
  return v.split(/[?#]/)[0].slice(0, 200);
}

export type Published = { kind: "card" | "client" | "app" | "game" | "site"; address: string };
/** What somebody published here, by its address: a card, a customer's page, an app, a game, or a site on its own host. Null for anything else, so a report never names a page that is not ours to take down. */
export function publishedAt(v: unknown, origin: string, siteHosts: readonly string[] = []): Published | null {
  if (typeof v !== "string") return null;
  let url: URL;
  try { url = new URL(v.trim().includes("://") ? v.trim() : `https://${v.trim()}`); } catch { return null; }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null;
  // `host` comes out of URL in small letters.
  const host = url.host, address = `${url.protocol}//${host}${url.pathname}`.slice(0, 300), [, first, second] = url.pathname.split("/");
  const kinds: Record<string, Published["kind"]> = { b: "card", c: "client", app: "app", a: "app", g: "game", s: "site" };
  if (host === new URL(origin).host) return first in kinds && second ? { kind: kinds[first], address } : null;
  return siteHosts.some((h) => h && (host === h || host.endsWith(`.${h}`))) ? { kind: "site", address } : null;
}

export type Report = { id: string; kind: ReportKind; who: string; reason: string; body: string; page: string; quoted: string; picture: string | null; device: string; reply: string; repliedAt: string | null; closedAt: string | null; createdAt: string };
/** What is read first: what may hurt a child or break the law, then the oldest that waits. */
export const inOrder = <T extends Pick<Report, "reason" | "closedAt" | "createdAt" | "kind">>(all: readonly T[]): T[] => {
  const rank = (r: T) => (r.closedAt ? 2 : r.kind === "content" && FIRST.includes(r.reason) ? 0 : 1);
  return [...all].sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? b.createdAt.localeCompare(a.createdAt) : a.createdAt.localeCompare(b.createdAt)));
};
