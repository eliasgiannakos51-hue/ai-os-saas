import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/get-client-ip";
import { logApiError } from "@/lib/log-error";
import { requireJsonBody } from "@/lib/security/cross-site";
import { createNotification } from "@/lib/notifications/store";
import { emailLocaleFor, emailTranslator } from "@/lib/email/email-locale";

import { isPaused } from "@/lib/billing/problems";
import { MOST_COMMENTS, MOST_NAME, plain, readComment, type ClientKind } from "@/lib/client-link/rules";
import { commentsFor, itemOf, linkAt, markOf, toComment } from "@/lib/client-link/store";

export const dynamic = "force-dynamic";

// @service-role-justified public — a customer has no session; the 32-character address is looked up first, and everything else is read and written only under the link it names (lib/client-link/store.ts).
/**
 * WHAT A CUSTOMER WRITES ON A RESULT (src/app/c/[token]/page.tsx), with no account: a comment on one
 * of its parts, or «I approve it». The address is what lets them in, and it lets them do these two.
 *
 * WHAT IS WRITTEN IS KEPT AS TEXT AND READ BY THE OWNER. No model sees it here and nothing is changed
 * by it: it becomes a change only when the owner, who has it in front of them, presses for one.
 *
 * LIMITS: thirty an hour from one place, sixty an hour on one link, two hundred on a link for good.
 */
const HOME: Record<ClientKind, string> = { document: "/dashboard/documents?record=", slides: "/dashboard/presentations?record=", posts: "/dashboard/posts?record=", image: "/dashboard/images?record=" };
const no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });

export async function POST(request: Request) {
  // Another site's form cannot send this (lib/security/cross-site.ts); and nothing longer than a comment is read.
  if (requireJsonBody(request)) return no("unsupported_media_type", 415);
  if (Number(request.headers.get("content-length") ?? 0) > 8_000) return no("too_long", 413);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null, token = typeof body?.token === "string" ? body.token : "";
  if (!body || !token) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  // A field nobody sees and only a program fills in: it is told that all went well.
  if (body.website) return NextResponse.json({ ok: true });
  const place = await checkRateLimit({ scope: "client_comment_ip", identifier: getClientIp(request), maxAttempts: 30, windowMinutes: 60 });
  if (!place.allowed) return no("rate_limited", 429);
  const admin = createAdminClient();
  try {
    const found = await linkAt(admin, token);
    if (!found || (await isPaused(admin, found.link.user_id))) return no("not_found", 404);
    const { link } = found, item = await itemOf(admin, link);
    if (!item) return no("not_found", 404);
    const many = await checkRateLimit({ scope: "client_comment_link", identifier: link.id, maxAttempts: 60, windowMinutes: 60 });
    if (!many.allowed) return no("rate_limited", 429);

    const t = emailTranslator(await emailLocaleFor(link.user_id)), url = `${HOME[link.kind]}${link.item_id}`, tell = (title: string, words = "") => createNotification({ userId: link.user_id, source: "client_link", title, body: words, url });
    if (body.what === "approve") {
      const by = plain(body.author, MOST_NAME).replace(/\n/g, " ");
      if (!by) return no("no_name", 400);
      // Of what they have on their screen: if it changed meanwhile, they look again.
      const mark = markOf(item);
      if (body.mark !== mark) return no("changed", 409);
      const at = new Date().toISOString(), { error } = await admin.from("client_links").update({ approved_at: at, approved_by: by, approved_mark: mark }).eq("id", link.id);
      if (error) throw error;
      await tell(t("clientLink.bell.approved", { who: by }), item.title);
      return NextResponse.json({ ok: true, approved: { by, at } });
    }

    const said = readComment(body, item.parts.map((p) => p.key));
    if (!said.ok) return no(said.code, 400);
    if ((await commentsFor(admin, link.id, link.user_id)).length >= MOST_COMMENTS) return no("full", 409);
    const part = item.parts.find((p) => p.key === said.part);
    const { data, error } = await admin.from("client_comments").insert({ link_id: link.id, user_id: link.user_id, part: said.part, part_name: (part?.name ?? "").slice(0, 80), author: said.author, body: said.body }).select("*").single();
    if (error) throw error;
    // Ten comments in a row ring once: the next one rings after ten minutes.
    if ((await checkRateLimit({ scope: "client_comment_bell", identifier: link.id, maxAttempts: 1, windowMinutes: 10 })).allowed) await tell(t("clientLink.bell.comment", { who: said.author }), said.body.slice(0, 300));
    return NextResponse.json({ ok: true, comment: toComment(data as Record<string, unknown>) });
  } catch (err) {
    logApiError("/api/client-links/public", err);
    return no("failed", 500);
  }
}
