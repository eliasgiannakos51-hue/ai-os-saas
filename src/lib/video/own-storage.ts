/**
 * True for an address on this project's own Supabase storage, and nothing
 * else (2026-12-25). components/video/video-shell.tsx fetches the picture
 * Image's Animate button hands over in ?photo=; only an address that passes
 * here is fetched, so a link built elsewhere cannot make the page load
 * pictures from anywhere.
 */
export function isOwnStorage(url: string, base = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""): boolean {
  try {
    const u = new URL(url);
    const own = new URL(base);
    return u.origin === own.origin && u.pathname.startsWith("/storage/v1/object/");
  } catch {
    return false;
  }
}
