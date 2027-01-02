/**
 * WHEN EACH POST GOES OUT, AND WHO SAID SO (the owner's «5. POSTS: ΝΕΑ
 * ΟΘΟΝΗ», docs/design/approved/13-Posts.png). Every post has an hour of its own
 * and an approval of its own, both kept on the post set
 * (generated_posts.posts, no new column).
 *
 * NOTHING HERE PUBLISHES. No network is connected that this app could write
 * to, and an approval is not a sending: at its hour an approved post rings, and
 * the person pastes it. The screen says so in those words.
 *
 * Pure: scripts/tests/posts-stage.test.mjs runs it, and the browser and the
 * server both do.
 */
import { PLATFORMS, POST_PLATFORMS, cutToLength, normaliseHashtag, postClipboardText, type Post, type PostPlatform, type PostSet } from "./platforms";
import { POST_IMAGE_SIZES } from "./post-images";
import { choose } from "./versions";

/** The hour a new set offers each network, by the person's own clock: spread over the next day, never all at once. The person changes any of them. */
export const OFFERED: Record<PostPlatform, [hour: number, minute: number]> = { linkedin: [9, 0], x: [12, 30], facebook: [18, 0], instagram: [19, 0], threads: [20, 30] };

/** A time for every post that has none: tomorrow, at the hour above. */
export function withOfferedTimes(posts: readonly Post[], now: Date): Post[] {
  return posts.map((p) => {
    if (p.at) return p;
    const [hour, minute] = OFFERED[p.platform];
    return { ...p, at: new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, hour, minute).toISOString() };
  });
}

/** Two posts change places in the plan: their hours are swapped, their words stay. */
export function swapTimes(posts: readonly Post[], a: PostPlatform, b: PostPlatform): Post[] {
  const at = (p: PostPlatform) => posts.find((x) => x.platform === p)?.at ?? null;
  const [first, second] = [at(a), at(b)];
  if (a === b) return [...posts];
  return posts.map((p) => (p.platform === a ? unapproved({ ...p, at: second }) : p.platform === b ? unapproved({ ...p, at: first }) : p));
}

/** In the order they go out. */
export function byTime(posts: readonly Post[]): Post[] {
  return [...posts].sort((a, b) => Date.parse(a.at ?? "") - Date.parse(b.at ?? "") || POST_PLATFORMS.indexOf(a.platform) - POST_PLATFORMS.indexOf(b.platform));
}

export function unapproved(post: Post): Post {
  const { approvedAt: _approved, ...rest } = post;
  void _approved;
  return rest;
}

/** What was typed in one box: the last line is the hashtags when it is nothing else. */
export function readTyped(platform: PostPlatform, typed: string): Pick<Post, "text" | "hashtags"> {
  const spec = PLATFORMS[platform];
  const lines = typed.replace(/\r\n?/g, "\n").trimEnd().split("\n");
  const last = lines[lines.length - 1]?.trim() ?? "";
  const tags = last && last.split(/\s+/).every((w) => /^#[^#\s]+$/.test(w)) ? last.split(/\s+/) : [];
  const hashtags = [...new Set(tags.map(normaliseHashtag).filter((t): t is string => Boolean(t)))].slice(0, Math.max(spec.maxHashtags, 30));
  const body = (tags.length > 0 ? lines.slice(0, -1) : lines).join("\n").trimEnd();
  const room = spec.maxChars - (hashtags.length > 0 ? hashtags.join(" ").length + 2 : 0);
  return { text: cutToLength(body, Math.max(1, room)), hashtags };
}

/** The set as it may be saved: words and hours from the page, everything else the stored set's. */
export function acceptPosts(stored: PostSet, raw: unknown, approve: readonly PostPlatform[], now: Date, takeBack: readonly PostPlatform[] = []): PostSet {
  const sent = new Map<string, Record<string, unknown>>();
  for (const p of Array.isArray(raw) ? raw : []) if (p && typeof p === "object" && typeof (p as { platform?: unknown }).platform === "string") sent.set(String((p as { platform: string }).platform), p as Record<string, unknown>);
  return {
    ...stored,
    posts: stored.posts.map((before) => {
      const p = sent.get(before.platform);
      let next: Post = { ...before };
      if (p) {
        if (p.letter !== undefined) next = choose(next, p.letter);
        if (typeof p.typed === "string") {
          const words = readTyped(before.platform, p.typed);
          // A post with no words is not a post: the ones it had stay.
          if (words.text.trim() || words.hashtags.length > 0) next = { ...next, ...words };
        }
        if (typeof p.at === "string" && Number.isFinite(Date.parse(p.at))) next.at = new Date(p.at).toISOString();
      }
      // WHAT WAS APPROVED IS WHAT WAS READ. A word or an hour changed after it takes the approval away.
      if (before.approvedAt && (postClipboardText(next) !== postClipboardText(before) || next.at !== before.at)) next = unapproved(next);
      if (takeBack.includes(before.platform)) next = unapproved(next);
      if (approve.includes(before.platform) && next.at && Date.parse(next.at) > now.getTime()) next = { ...next, approvedAt: now.toISOString() };
      return next;
    }),
  };
}

/** Where a post is written on its network; with its words already in, where the network takes them in its address. */
export function writeAddress(platform: PostPlatform, text: string): string {
  const words = encodeURIComponent(text);
  switch (platform) {
    case "x": return `https://x.com/intent/post?text=${words}`;
    case "threads": return `https://www.threads.net/intent/post?text=${words}`;
    case "linkedin": return `https://www.linkedin.com/feed/?shareActive=true&text=${words}`;
    case "facebook": return "https://www.facebook.com/";
    case "instagram": return "https://www.instagram.com/";
  }
}

/** «4:5», «16:9», «1.91:1»: the shape of the network's picture, as people name it. */
export function pictureShape(platform: PostPlatform): string {
  const { width, height } = POST_IMAGE_SIZES[platform];
  const known: [number, string][] = [[4 / 5, "4:5"], [16 / 9, "16:9"], [1, "1:1"], [9 / 16, "9:16"]];
  const r = width / height;
  return known.find(([v]) => Math.abs(v - r) < 0.01)?.[1] ?? `${r.toFixed(2).replace(/0$/, "")}:1`;
}

const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsTime = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
/** Seventy-five bytes to a line, as RFC 5545 asks, never through a letter. */
function fold(line: string): string {
  const out: string[] = [];
  let now = "";
  let size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > 73) { out.push(now); now = " "; size = 1; }
    now += ch;
    size += n;
  }
  return [...out, now].join("\r\n");
}

/** The approved posts as a calendar any phone or computer opens: at its hour, the post's words are in the event. */
export function postsCalendar(id: string, posts: readonly Post[], o: { title: (platform: string) => string; link: string; now: Date }): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Ionexa//Posts//EN", "CALSCALE:GREGORIAN"];
  for (const p of byTime(posts)) {
    if (!p.at || !p.approvedAt) continue;
    lines.push(
      "BEGIN:VEVENT",
      `UID:${id}-${p.platform}@ionexa`,
      `DTSTAMP:${icsTime(o.now.toISOString())}`,
      `DTSTART:${icsTime(p.at)}`,
      `DTEND:${icsTime(new Date(Date.parse(p.at) + 15 * 60_000).toISOString())}`,
      `SUMMARY:${icsText(o.title(PLATFORMS[p.platform].label))}`,
      `DESCRIPTION:${icsText(`${postClipboardText(p)}\n\n${o.link}`)}`,
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsText(o.title(PLATFORMS[p.platform].label))}`, "TRIGGER:PT0S", "END:VALARM",
      "END:VEVENT"
    );
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(fold).join("\r\n")}\r\n`;
}
