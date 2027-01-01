import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { ITEM_ID } from "@/lib/client-link/rules";

export const dynamic = "force-dynamic";

/** What the owner does with a customer's comment: PATCH { id, done } ticks it, DELETE ?id takes it off the page. Their own only, and nothing in it can be rewritten. */
async function change(id: unknown, what: "done" | "open" | "delete") {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("client-link", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  if (typeof id !== "string" || !ITEM_ID.test(id)) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  const rows = createAdminClient().from("client_comments");
  const { data, error } = await (what === "delete" ? rows.delete() : rows.update({ done_at: what === "done" ? new Date().toISOString() : null })).eq("id", id).eq("user_id", user.id).select("id");
  if (error) {
    logApiError("/api/client-links/comments", error, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
  return data.length > 0 ? NextResponse.json({ ok: true }) : NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
}

export async function PATCH(request: Request) {
  const body = (await request.json().catch(() => null)) as { id?: unknown; done?: unknown } | null;
  return change(body?.id, body?.done === false ? "open" : "done");
}
export async function DELETE(request: Request) {
  return change(new URL(request.url).searchParams.get("id"), "delete");
}
