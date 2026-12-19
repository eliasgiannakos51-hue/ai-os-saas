import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/get-client-ip";
import { MAX_RECORDS_PER_APP, RECORDS_PAGE, findCollection, readRecord } from "@/lib/apps/app-records";
import { visitorMayAdd, visitorMayList } from "@/lib/apps/app-public";
import { createVisitor, findVisitor, loadPublicApp } from "@/lib/apps/app-public-server";

export const dynamic = "force-dynamic";

// @service-role-justified public — the caller is an app owner's customer
// with no Ionexa account (docs/APPS-ISOLATION.md §4); every query below is
// bound to the one app loadPublicApp found by its slug, and to the visitor
// whose key matches.

/**
 * AN APP'S PUBLIC ADDRESS, ITS ROWS (numbers 169 and 172 of the owner's
 * list; 2026-12-20). No session: the caller is a stranger. Who they are,
 * if anyone, is the key in the `x-visitor-key` header, which their own
 * browser keeps (components/app-builder/public-app.tsx).
 *
 * POST   { collection, data, _hp }  one row, only into a collection a
 *                                   customer FORM points at; a caller with
 *                                   no key gets one back with the row
 * GET    ?collection=key            the caller's OWN rows, only from a
 *                                   collection a customer LIST of an "own"
 *                                   collection points at
 * DELETE ?record=id                 one of the caller's own rows
 *
 * Every read and delete is filtered by app AND visitor, so a key reaches
 * the rows it wrote in the app it was made for, and nothing else
 * (lib/apps/app-public.ts says why an "owner" collection is never listed).
 *
 * Abuse: a hidden `_hp` field a person never fills (the same trap as
 * api/websites/[id]/submit-form), 20 rows an hour per address, 300 an
 * hour per app, and MAX_RECORDS_PER_APP across the app.
 */
const MAX_BODY_BYTES = 32 * 1024;

async function opened(context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  try {
    return await loadPublicApp(slug);
  } catch (error) {
    logApiError("/api/app/[slug]/records", error, { stage: "load" });
    return null;
  }
}

const notFound = () => NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });

export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return NextResponse.json({ ok: false, code: "too_large" }, { status: 413 });
  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) return NextResponse.json({ ok: false, code: "too_large" }, { status: 413 });
    body = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, code: "invalid_body" }, { status: 400 });
  }
  const app = await opened(context);
  if (!app) return notFound();
  // A person never sees this field; a script that fills every input does.
  if (typeof body._hp === "string" && body._hp.trim() !== "") return NextResponse.json({ ok: true, record: null });

  const collection = findCollection(app.definition, body.collection);
  if (!collection || !visitorMayAdd(app.definition, collection.key)) return NextResponse.json({ ok: false, code: "invalid_request" }, { status: 400 });
  const checked = readRecord(collection, body.data);
  if (!checked.ok) return NextResponse.json({ ok: false, code: checked.reason, field: checked.field }, { status: 400 });

  const byAddress = await checkRateLimit({ scope: "app_public_ip", identifier: `${app.id}:${getClientIp(request)}`, maxAttempts: 20, windowMinutes: 60 });
  if (!byAddress.allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  const byApp = await checkRateLimit({ scope: "app_public", identifier: app.id, maxAttempts: 300, windowMinutes: 60 });
  if (!byApp.allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });

  const admin = createAdminClient();
  const { count } = await admin.from("app_records").select("id", { count: "exact", head: true }).eq("app_id", app.id);
  if ((count ?? 0) >= MAX_RECORDS_PER_APP) return NextResponse.json({ ok: false, code: "full" }, { status: 409 });

  let visitorId = await findVisitor(app, request.headers.get("x-visitor-key"));
  let newKey: string | null = null;
  if (!visitorId) {
    const made = await createVisitor(app);
    if (!made) {
      logApiError("/api/app/[slug]/records", null, { stage: "visitor" });
      return NextResponse.json({ ok: false, code: "not_saved" }, { status: 500 });
    }
    visitorId = made.id;
    newKey = made.key;
  }

  const { data: saved, error } = await admin
    .from("app_records")
    .insert({ app_id: app.id, user_id: app.userId, visitor_id: visitorId, collection: collection.key, data: checked.data })
    .select("id, data, created_at")
    .single();
  if (error || !saved) {
    logApiError("/api/app/[slug]/records", error, { stage: "insert" });
    return NextResponse.json({ ok: false, code: "not_saved" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, record: saved, visitorKey: newKey });
}

export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  const app = await opened(context);
  if (!app) return notFound();
  const collection = findCollection(app.definition, new URL(request.url).searchParams.get("collection"));
  if (!collection || !visitorMayList(app.definition, collection.key)) return NextResponse.json({ ok: false, code: "invalid_request" }, { status: 400 });
  const visitorId = await findVisitor(app, request.headers.get("x-visitor-key"));
  // No key yet: nothing written yet. An empty list, not an error.
  if (!visitorId) return NextResponse.json({ ok: true, records: [] });
  const { data: rows, error } = await createAdminClient()
    .from("app_records")
    .select("id, data, created_at")
    .eq("app_id", app.id)
    .eq("visitor_id", visitorId)
    .eq("collection", collection.key)
    .order("created_at", { ascending: false })
    .limit(RECORDS_PAGE);
  if (error) {
    logApiError("/api/app/[slug]/records", error, { stage: "list" });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, records: rows ?? [] });
}

export async function DELETE(request: Request, context: { params: Promise<{ slug: string }> }) {
  const app = await opened(context);
  if (!app) return notFound();
  const record = new URL(request.url).searchParams.get("record") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(record)) return NextResponse.json({ ok: false, code: "invalid_request" }, { status: 400 });
  const visitorId = await findVisitor(app, request.headers.get("x-visitor-key"));
  if (!visitorId) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
  const { error } = await createAdminClient().from("app_records").delete().eq("id", record).eq("app_id", app.id).eq("visitor_id", visitorId);
  if (error) {
    logApiError("/api/app/[slug]/records", error, { stage: "delete" });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
