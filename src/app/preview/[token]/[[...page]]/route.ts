import { createAdminClient } from "@/lib/supabase/admin";
import { logApiError } from "@/lib/log-error";
import { readPreviewToken } from "@/lib/publishing/preview-link";
import { notFoundHeaders, publicRequestAllowed, publishedSiteHeaders } from "@/lib/publishing/public-serving";
import { normalisePages } from "@/lib/publishing/website-pages";
import { getSiteHostname } from "@/lib/site-url";
import { scanWebsiteHtmlForSecurityIssues, stripDisallowedExternalScripts } from "@/lib/website-html-security-scan";
import { makeGeneratedLinksSafe } from "@/lib/website-link-safety";

export const dynamic = "force-dynamic";
// As in src/app/s/[subdomain]/route.ts: without it a build's fetch cache answers for the database.
export const fetchCache = "force-no-store";
export const revalidate = 0;

const gone = () => new Response("This link is over, or it was never one.", { status: 404, headers: { ...notFoundHeaders(), "Content-Type": "text/plain; charset=utf-8" } });

/**
 * A SITE BEFORE IT IS PUBLISHED, to whoever was given its link (lib/publishing/preview-link.ts).
 * No session is read. What is served gets everything a published page gets at its door: the
 * same scripts taken out, the same scan (and here too a page that fails it is not shown), the
 * same sandboxed headers (lib/publishing/public-serving.ts). Never kept by a cache, never in
 * a search engine, and never counted as a visit.
 */
export async function GET(request: Request, props: { params: Promise<{ token: string; page?: string[] }> }) {
  const { token, page } = await props.params;
  try {
    if (!publicRequestAllowed(request)) return new Response("Too many requests.", { status: 429, headers: { "Content-Type": "text/plain; charset=utf-8", "Retry-After": "60" } });
    const siteId = readPreviewToken(token);
    if (!siteId || (page?.length ?? 0) > 1) return gone();
    const { data: site, error } = await createAdminClient().from("user_websites").select("html_content, pages, status").eq("id", siteId).maybeSingle();
    if (error) throw error;
    if (!site || site.status !== "completed" || typeof site.html_content !== "string") return gone();
    const { pages } = normalisePages(site.pages);
    const wanted = page?.[0] ? pages.find((p) => p.slug === page[0])?.html : site.html_content;
    if (!wanted) return gone();
    const html = makeGeneratedLinksSafe(stripDisallowedExternalScripts(wanted), { pageSlugs: pages.map((p) => p.slug), basePath: `/preview/${token}` }).html;
    if (scanWebsiteHtmlForSecurityIssues(html, { appHost: getSiteHostname() ?? undefined }).length > 0) return gone();
    return new Response(html, { status: 200, headers: { ...publishedSiteHeaders(), "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" } });
  } catch (err) {
    logApiError("/preview/[token]", err);
    return new Response("The page did not open. Try again in a minute.", { status: 500, headers: { ...notFoundHeaders(), "Content-Type": "text/plain; charset=utf-8" } });
  }
}
