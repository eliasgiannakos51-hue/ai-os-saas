import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/get-client-ip";
import { logApiError } from "@/lib/log-error";
import { requireJsonBody } from "@/lib/security/cross-site";
import { getSiteUrl } from "@/lib/site-url";
import { contentDomain } from "@/lib/publishing/content-origin";
import { LEAST_WORDS, isContentReason, isEmail, publishedAt, words } from "@/lib/reports/rules";
import { keepReport } from "@/lib/reports/store";

export const dynamic = "force-dynamic";

/**
 * A REPORT OF SOMETHING PUBLISHED WITH IONEXA (src/app/report/page.tsx), by anybody, with an account
 * or without: which page, what is wrong, why, an address for the answer, and that it is said in good
 * faith. Nothing is taken down by it: a person reads it (Regulation (EU) 2022/2065, article 16).
 */
const no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
export async function POST(request: Request) {
  // Another site's form cannot send this (lib/security/cross-site.ts).
  if (requireJsonBody(request)) return no("unsupported_media_type", 415);
  if (Number(request.headers.get("content-length") ?? 0) > 12_000) return no("too_large", 413);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  if (body.website) return NextResponse.json({ ok: true });
  const { allowed } = await checkRateLimit({ scope: "report_content", identifier: getClientIp(request), maxAttempts: 10, windowMinutes: 60 });
  if (!allowed) return no("rate_limited", 429);
  const about = publishedAt(body.address, getSiteUrl(), [contentDomain(process.env.PUBLISHED_SITE_DOMAIN) ?? ""]), said = words(body.body), email = typeof body.email === "string" ? body.email.trim() : "";
  if (!about) return no("not_ours", 400);
  if (!isContentReason(body.reason)) return no("no_reason", 400);
  if (said.length < LEAST_WORDS) return no("too_short", 400);
  // Somebody who reports harm to a child may stay nameless (article 16, 2(c)); everybody else is answered.
  if (email ? !isEmail(email) : body.reason !== "child") return no("bad_email", 400);
  if (body.goodFaith !== true) return no("good_faith", 400);
  try {
    const kept = await keepReport({ kind: "content", user: null, email, reason: body.reason, body: said, page: about.address });
    return kept === "kept" ? NextResponse.json({ ok: true }) : no("not_ready", 503);
  } catch (err) {
    logApiError("/api/reports/content", err);
    return no("failed", 500);
  }
}
