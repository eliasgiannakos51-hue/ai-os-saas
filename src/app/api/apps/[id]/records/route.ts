import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logApiError } from "@/lib/log-error";
import { isFeatureOn } from "@/lib/flags/flags";
import { appGate } from "@/lib/apps/app-access";
import { readDefinition } from "@/lib/apps/app-plan";
import { MAX_RECORDS_PER_APP, RECORDS_PAGE, findCollection, readRecord, recordCells } from "@/lib/apps/app-records";
import { toCSV } from "@/lib/download/table-csv";
import { allowExport } from "@/lib/export-guard";
import { checkRateLimit } from "@/lib/rate-limit";
import { appSheets } from "@/lib/apps/app-workbook";
import { buildXlsx } from "@/lib/sheets/xlsx";
import { safeFilename } from "@/lib/pdf/blocks";
import { emailTranslator } from "@/lib/email/email-locale";

export const dynamic = "force-dynamic";

/**
 * THE ROWS AN APP KEEPS, for the person who owns the app (the owner's
 * list of 510: 163-165, 170, 171; 2026-12-19). Behind "apps-tool" and the
 * Site's plan, like every apps route, and only for an APPROVED plan:
 * nothing is kept by an app whose plan nobody said yes to.
 *
 * GET    ?collection=key           the newest rows of one collection
 * GET    ?counts=1                 how many rows each collection has
 * GET    ?collection=key&format=csv the whole collection, as a defused CSV
 * GET    ?format=xlsx              everything, a sheet for each collection
 * POST   { collection, data }      one row, checked against the definition
 * DELETE ?record=id                one row
 *
 * The app is read with the caller's own client, so RLS answers "is this
 * yours" (select_own_user_apps); rows are read and deleted the same way
 * (select_own_app_records, delete_own_app_records). Only the insert uses
 * the service role, because the account may not write app_records at
 * all — and it writes user_id and app_id from the session and the row
 * just read, never from the body
 * (supabase/migrations/20261220000000_app_records.sql).
 */
async function open(context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: NextResponse.json({ ok: false, code: "not_signed_in" }, { status: 401 }) } as const;
  if (!(await isFeatureOn("apps-tool", user))) return { error: NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 }) } as const;
  const gate = await appGate(user);
  if (!gate.ok) return { error: NextResponse.json({ ok: false, code: gate.code }, { status: 403 }) } as const;
  const { data: app } = await supabase.from("user_apps").select("id, title, definition, status, locale").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (!app) return { error: NextResponse.json({ ok: false, code: "not_found" }, { status: 404 }) } as const;
  const definition = readDefinition(app.definition);
  if (!definition) return { error: NextResponse.json({ ok: false, code: "unusable" }, { status: 422 }) } as const;
  if (app.status !== "approved") return { error: NextResponse.json({ ok: false, code: "not_approved" }, { status: 409 }) } as const;
  return { supabase, user, app, definition } as const;
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const opened = await open(context);
  if ("error" in opened) return opened.error;
  const { supabase, user, app, definition } = opened;
  const params = new URL(request.url).searchParams;
  // How many rows each collection has, for the builder's panel (components/app-builder/app-stage.tsx).
  if (params.get("counts") === "1") {
    const counted = await Promise.all(definition.collections.map(async (c) => {
      const { count, error } = await supabase.from("app_records").select("id", { count: "exact", head: true }).eq("app_id", app.id).eq("user_id", user.id).eq("collection", c.key);
      if (error) logApiError("/api/apps/[id]/records", error, { stage: "count" });
      return [c.key, error ? null : (count ?? 0)] as const;
    }));
    return NextResponse.json({ ok: true, counts: Object.fromEntries(counted) });
  }
  // Everything in one Excel file, a sheet for each collection (lib/apps/app-workbook.ts).
  if (params.get("format") === "xlsx") {
    if (!(await allowExport(user.id))) return NextResponse.json({ ok: false, code: "too_many_exports" }, { status: 429 });
    const { data: all, error } = await supabase.from("app_records").select("collection, data, created_at").eq("app_id", app.id).eq("user_id", user.id).order("created_at", { ascending: true }).limit(MAX_RECORDS_PER_APP);
    if (error) {
      logApiError("/api/apps/[id]/records", error, { stage: "xlsx" });
      return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
    }
    const rows: Record<string, { data: unknown; created_at: string }[]> = {};
    for (const r of all ?? []) (rows[String(r.collection)] ??= []).push({ data: r.data, created_at: String(r.created_at) });
    const bytes = buildXlsx(appSheets(definition, rows, emailTranslator(String(app.locale ?? "en"))("dashboard.appBuilder.stage.when")));
    return new NextResponse(new Uint8Array(bytes), {
      headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${safeFilename(String(app.title ?? ""), "app")}.xlsx"`, "Cache-Control": "private, no-store" },
    });
  }

  const collection = findCollection(definition, params.get("collection"));
  if (!collection) return NextResponse.json({ ok: false, code: "invalid_request" }, { status: 400 });

  if (params.get("format") === "csv") {
    if (!(await allowExport(user.id))) return NextResponse.json({ ok: false, code: "too_many_exports" }, { status: 429 });
    const { data: rows, error } = await supabase
      .from("app_records")
      .select("data, created_at")
      .eq("app_id", app.id)
      .eq("user_id", user.id)
      .eq("collection", collection.key)
      .order("created_at", { ascending: true })
      .limit(MAX_RECORDS_PER_APP);
    if (error) {
      logApiError("/api/apps/[id]/records", error, { stage: "csv" });
      return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
    }
    const csv = toCSV(
      [...collection.fields.map((f) => f.label), "created_at"],
      (rows ?? []).map((r) => [...recordCells(collection, r.data), String(r.created_at)])
    );
    const name = collection.key.replace(/[^a-z0-9_-]+/g, "-") || "records";
    return new NextResponse(csv, {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"` },
    });
  }

  const { data: rows, error } = await supabase
    .from("app_records")
    .select("id, data, created_at")
    .eq("app_id", app.id)
    .eq("user_id", user.id)
    .eq("collection", collection.key)
    .order("created_at", { ascending: false })
    .limit(RECORDS_PAGE);
  if (error) {
    logApiError("/api/apps/[id]/records", error, { stage: "list" });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, records: rows ?? [] });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, code: "invalid_body" }, { status: 400 });
  }
  const opened = await open(context);
  if ("error" in opened) return opened.error;
  const { supabase, user, app, definition } = opened;
  const collection = findCollection(definition, body.collection);
  if (!collection) return NextResponse.json({ ok: false, code: "invalid_request" }, { status: 400 });
  // Typed in by hand, so 600 an hour is far above a busy shop's day; the
  // ceiling on what is kept is MAX_RECORDS_PER_APP, counted below.
  const limited = await checkRateLimit({ scope: "app_records", identifier: user.id, maxAttempts: 600, windowMinutes: 60 });
  if (!limited.allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  const checked = readRecord(collection, body.data);
  if (!checked.ok) return NextResponse.json({ ok: false, code: checked.reason, field: checked.field }, { status: 400 });

  const { count } = await supabase.from("app_records").select("id", { count: "exact", head: true }).eq("app_id", app.id).eq("user_id", user.id);
  if ((count ?? 0) >= MAX_RECORDS_PER_APP) return NextResponse.json({ ok: false, code: "full", limit: MAX_RECORDS_PER_APP }, { status: 409 });

  const { data: saved, error } = await createAdminClient()
    .from("app_records")
    .insert({ app_id: app.id, user_id: user.id, collection: collection.key, data: checked.data })
    .select("id, data, created_at")
    .single();
  if (error || !saved) {
    logApiError("/api/apps/[id]/records", error, { stage: "insert" });
    return NextResponse.json({ ok: false, code: "not_saved" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, record: saved });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const opened = await open(context);
  if ("error" in opened) return opened.error;
  const { supabase, user, app } = opened;
  const record = new URL(request.url).searchParams.get("record") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(record)) return NextResponse.json({ ok: false, code: "invalid_request" }, { status: 400 });
  const { error } = await supabase.from("app_records").delete().eq("id", record).eq("app_id", app.id).eq("user_id", user.id);
  if (error) {
    logApiError("/api/apps/[id]/records", error, { stage: "delete" });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
