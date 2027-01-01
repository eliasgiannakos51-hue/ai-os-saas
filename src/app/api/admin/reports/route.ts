import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { isFeatureOn } from "@/lib/flags/flags";
import { logAdminAction } from "@/lib/admin/audit-log";
import { CREATE_ATTACHMENT_BUCKET } from "@/lib/create-attachment-image";
import { logApiError } from "@/lib/log-error";
import { isUuid } from "@/lib/projects/project";
import { inOrder, words, type Report } from "@/lib/reports/rules";
import { dropPicture, notThere, sendReply } from "@/lib/reports/store";
import { oftenRefused } from "@/lib/safety/rules";

export const dynamic = "force-dynamic";

/** THE OWNER'S LIST OF REPORTS (docs/QUEUE.md AD42.8): GET, all that are open and the newest that are not. PATCH { id, reply?, close? }: an answer that goes back, and the end of it. Every opening of the list and every answer is in the audit log. Nobody's page is taken down and no account is touched from here. */
async function owner() {
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false }, { status: 401 });
  return isAdminEmail(user.email) && (await isFeatureOn("admin-dashboard", user)) ? user : NextResponse.json({ ok: false }, { status: 404 });
}
const COLUMNS = "id, kind, user_id, email, reason, body, page, quoted, picture, device, reply, replied_at, closed_at, created_at";

export async function GET() {
  const me = await owner();
  if (me instanceof NextResponse) return me;
  try {
    const admin = createAdminClient(), { data, error } = await admin.from("reports").select(COLUMNS).order("created_at", { ascending: false }).limit(300);
    if (notThere(error)) return NextResponse.json({ ok: true, ready: false, reports: [] });
    if (error) throw error;
    const rows = data ?? [], who = new Map(await Promise.all([...new Set(rows.map((r) => r.user_id).filter(Boolean) as string[])].map(async (id): Promise<[string, string]> => [id, (await admin.auth.admin.getUserById(id)).data?.user?.email ?? "—"])));
    const reports = await Promise.all(rows.map(async (r): Promise<Report> => ({
      id: r.id, kind: r.kind, who: r.user_id ? (who.get(r.user_id) ?? "—") : r.email || "—", reason: r.reason, body: r.body, page: r.page, quoted: r.quoted, device: r.device, reply: r.reply, repliedAt: r.replied_at, closedAt: r.closed_at, createdAt: r.created_at,
      picture: r.picture && r.user_id && r.picture.startsWith(`${r.user_id}/`) ? ((await admin.storage.from(CREATE_ATTACHMENT_BUCKET).createSignedUrl(r.picture, 600)).data?.signedUrl ?? null) : null,
    })));
    // Who asked again and again for what is not made, in thirty days (docs/QUEUE.md CM43.5). A list to read: nothing is closed by it.
    const { data: refused, error: none } = await admin.from("content_refusals").select("user_id, reason").gte("created_at", new Date(Date.now() - 30 * 86_400_000).toISOString()).limit(5_000);
    if (none && !notThere(none)) throw none;
    const often = await Promise.all(oftenRefused(refused ?? []).slice(0, 50).map(async ({ userId, ...o }) => ({ ...o, email: (await admin.auth.admin.getUserById(userId)).data?.user?.email ?? "—" })));
    await logAdminAction(me.email ?? "", "view_reported_content", { count: reports.length, often: often.length });
    return NextResponse.json({ ok: true, ready: true, reports: inOrder(reports), often });
  } catch (err) {
    logApiError("/api/admin/reports", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const me = await owner();
  if (me instanceof NextResponse) return me;
  const body = (await request.json().catch(() => null)) as { id?: unknown; reply?: unknown; close?: unknown } | null, reply = words(body?.reply);
  if (!isUuid(body?.id) || (!reply && body?.close !== true)) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  try {
    const admin = createAdminClient(), { data: row, error } = await admin.from("reports").select("user_id, email, body, picture").eq("id", body!.id as string).maybeSingle();
    if (error) throw error;
    if (!row) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
    const went = reply ? await sendReply(row, reply) : { bell: false, mail: false }, now = new Date().toISOString(), close = body!.close === true;
    // The address was given for the answer, and the picture to show what happened: with the report closed both have done their work.
    const { error: kept } = await admin.from("reports").update({ ...(reply ? { reply, replied_at: now } : {}), ...(close ? { closed_at: now, email: "", picture: "" } : {}) }).eq("id", body!.id as string);
    if (kept) throw kept;
    if (close && row.picture) await dropPicture(row.picture);
    await logAdminAction(me.email ?? "", "answer_report", { id: body!.id, closed: close, ...went });
    return NextResponse.json({ ok: true, ...went });
  } catch (err) {
    logApiError("/api/admin/reports", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
