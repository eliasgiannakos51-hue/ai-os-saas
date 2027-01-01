import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { getSiteUrl } from "@/lib/site-url";
import { ITEM_ID, isClientKind, type ClientKind } from "@/lib/client-link/rules";
import { LINK_COLUMNS, approvalOf, commentsFor, itemOf, linkIsOpen, newToken, notThere, type LinkRow } from "@/lib/client-link/store";

export const dynamic = "force-dynamic";

/**
 * THE OWNER'S SIDE OF A CUSTOMER'S LINK (lib/client-link/store.ts has the customer's). GET ?kind&id:
 * the link of a result and what was written on it. POST { kind, id }: makes it, or gives the one
 * there is. DELETE ?kind&id: takes it back, comments and all. No model, no charge.
 */
type Asked = { userId: string; kind: ClientKind; id: string; supabase: Awaited<ReturnType<typeof createClient>> };
async function asked(kind: unknown, id: unknown): Promise<Asked | NextResponse> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!isClientKind(kind) || typeof id !== "string" || !ITEM_ID.test(id)) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  if (!(await linkIsOpen(kind, user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  return { userId: user.id, kind, id, supabase };
}
const failed = (err: unknown, userId: string) => {
  logApiError("/api/client-links", err, { userId });
  return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
};
const address = (token: string) => `${getSiteUrl()}/c/${token}`;

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams, a = await asked(q.get("kind"), q.get("id"));
  if (a instanceof NextResponse) return a;
  try {
    const { data, error } = await a.supabase.from("client_links").select(LINK_COLUMNS).eq("user_id", a.userId).eq("kind", a.kind).eq("item_id", a.id).maybeSingle();
    if (notThere(error)) return NextResponse.json({ ok: true, ready: false, link: null, comments: [] });
    if (error) throw error;
    if (!data) return NextResponse.json({ ok: true, ready: true, link: null, comments: [] });
    const link = data as LinkRow, [comments, item] = await Promise.all([commentsFor(a.supabase as never, link.id, a.userId), itemOf(createAdminClient(), link)]);
    const approved = approvalOf(link, item);
    return NextResponse.json({ ok: true, ready: true, link: { url: address(link.token), at: link.created_at, approved, changedSince: Boolean(link.approved_at) && !approved }, comments });
  } catch (err) {
    return failed(err, a.userId);
  }
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { kind?: unknown; id?: unknown; until_now?: unknown } | null, a = await asked(body?.kind, body?.id);
  if (a instanceof NextResponse) return a;
  const { allowed } = await checkRateLimit({ scope: "client_link", identifier: a.userId, maxAttempts: 60, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  try {
    const admin = createAdminClient(), row = { user_id: a.userId, kind: a.kind, item_id: a.id, token: newToken() };
    // A link is made only to something that is theirs and can be shown.
    if (!(await itemOf(admin, { ...row, id: "", approved_at: null, approved_by: "", approved_mark: "", created_at: new Date().toISOString() }))) return NextResponse.json({ ok: false, code: "no_item" }, { status: 404 });
    // A talk shows what was written until its link was made. «Βάλε και τα νεότερα» moves that moment to now, at the same address.
    if (a.kind === "chat" && body?.until_now === true) {
      const { data: moved, error: wrong } = await admin.from("client_links").update({ created_at: new Date().toISOString() }).eq("user_id", a.userId).eq("kind", "chat").eq("item_id", a.id).select("token").maybeSingle();
      if (wrong) throw wrong;
      return moved ? NextResponse.json({ ok: true, url: address(String(moved.token)) }) : NextResponse.json({ ok: false, code: "no_item" }, { status: 404 });
    }
    const { error } = await admin.from("client_links").insert(row);
    if (notThere(error)) return NextResponse.json({ ok: false, code: "not_ready" }, { status: 503 });
    // The table is there and does not know the three that are only seen: 20270114000000_view_links.sql has not been run.
    if (error?.code === "23514") return NextResponse.json({ ok: false, code: "not_ready" }, { status: 503 });
    if (error && error.code !== "23505") throw error;
    const { data, error: readError } = await admin.from("client_links").select("token").eq("user_id", a.userId).eq("kind", a.kind).eq("item_id", a.id).single();
    if (readError) throw readError;
    return NextResponse.json({ ok: true, url: address(String(data.token)) });
  } catch (err) {
    return failed(err, a.userId);
  }
}

export async function DELETE(request: Request) {
  const q = new URL(request.url).searchParams, a = await asked(q.get("kind"), q.get("id"));
  if (a instanceof NextResponse) return a;
  const { error } = await createAdminClient().from("client_links").delete().eq("user_id", a.userId).eq("kind", a.kind).eq("item_id", a.id);
  return error && !notThere(error) ? failed(error, a.userId) : NextResponse.json({ ok: true });
}
