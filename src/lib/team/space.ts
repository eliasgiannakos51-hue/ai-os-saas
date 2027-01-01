/**
 * WHO MAY DO WHAT IN A TEAM (docs/QUEUE.md TM46.2; the switch "team-space"), in one table that the routes ask and the
 * screen shows. There is nothing else that decides: a button that is not drawn is not a lock, and every
 * route asks `may` again with what the person is NOW.
 *
 * What is common is only what somebody put there. Everybody's own work, their talks and what Ionexa remembers of them
 * stay theirs, and no role opens them.
 *
 * Pure: scripts/tests/team-space.test.mjs goes through every role and every act.
 */
// BOUNDARY-FORMAT: html
export const ACCESS = ["admin", "member", "viewer"] as const;
export type Access = (typeof ACCESS)[number];
export type Standing = "owner" | Access;
export const ACTS = ["see", "copy", "comment", "share", "take_back_own", "take_back_any", "see_log", "invite", "remove", "set_access"] as const;
export type Act = (typeof ACTS)[number];

const MAY: Record<Standing, readonly Act[]> = {
  owner: ACTS,
  admin: ["see", "copy", "comment", "share", "take_back_own", "take_back_any", "see_log", "invite", "remove"],
  member: ["see", "copy", "comment", "share", "take_back_own", "see_log"],
  viewer: ["see"],
};
export const may = (who: Standing | null | undefined, act: Act): boolean => Boolean(who) && Object.hasOwn(MAY, who as string) && MAY[who as Standing].includes(act);
export const isAccess = (v: unknown): v is Access => typeof v === "string" && (ACCESS as readonly string[]).includes(v);

/** An admin takes off members and viewers; another admin only the owner does, and nobody the owner. */
export const mayRemove = (who: Standing | null, whom: Access): boolean => who === "owner" || (who === "admin" && whom !== "admin");
/** What an admin asks in is never above them: an admin is made by the owner. */
export const mayInviteAs = (who: Standing | null, as: Access): boolean => who === "owner" || (who === "admin" && as !== "admin");

export const TEAM_KINDS = ["document", "slides", "sheet", "dashboard"] as const;
export type TeamKind = (typeof TEAM_KINDS)[number];
export const isTeamKind = (v: unknown): v is TeamKind => typeof v === "string" && (TEAM_KINDS as readonly string[]).includes(v);
export const MOST_TEAM_ITEMS = 300;
export const MOST_LOG = 50;
export const LINK_DAYS = 7;
export const JOIN_TOKEN = /^[A-Za-z0-9_-]{43}$/;
/** Whether a link still asks somebody in. */
export const linkOpen = (link: { expires_at: string; used_at: string | null }, now: number): boolean => link.used_at === null && Date.parse(link.expires_at) > now;

/** What goes along when a thing is copied from one account to another: itself, and nothing that reads the other's account. */
export function copyOf(kind: TeamKind, row: Record<string, unknown>, title: string): Record<string, unknown> {
  if (kind === "sheet") return { title, books: row.books };
  if (kind === "dashboard") {
    // `from` reads the finances of whoever opens it: the numbers go along, and where they came from does not.
    const { from: _from, ...content } = (row.content ?? {}) as Record<string, unknown>;
    return { kind: "dashboard", title, content };
  }
  if (kind === "document") {
    // A picture in a document is in its owner's own folder, which nobody else reads.
    const content = (row.content ?? {}) as Record<string, unknown>, html = typeof content.html === "string" ? content.html : "";
    return { title, content: { ...content, html: html.replace(/<img\b[^>]*\bdata-file="[^"]*"[^>]*>/gi, "") } };
  }
  const deck = (row.slides ?? {}) as { slides?: { image?: { kind?: string } | null }[] };
  const slides = { ...deck, slides: (deck.slides ?? []).map((s) => (s.image?.kind === "own" ? { ...s, image: null } : s)) };
  return { title, description: title, slide_count: slides.slides.length, status: "draft", slides, locale: row.locale ?? "en", image_source: "none", source: "generated", credits_charged: 0 };
}
