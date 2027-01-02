import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { isUuid } from "@/lib/projects/project";
import { parseXlsx } from "@/lib/data-analysis/xlsx";
import { looksLikeXlsx } from "@/lib/data-analysis/store";
import { detectDateOrder, type DateOrder } from "@/lib/import/coerce";
import { buildRows, type BuiltRow } from "@/lib/import/build-rows";
import { validateMapping } from "@/lib/import/map-columns";
import { decode, fileTarget, finish, gridOfCsv, gridOfHtml, guess, isFileTarget, sameness, tableOf, type FileTarget, type Grid, type Mapping } from "@/lib/import/file-read";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // @function-limit 60

const MAX_BYTES = 4_000_000, MOST = 5_000, CHUNK = 500;
const ORDERS: readonly DateOrder[] = ["dmy", "mdy", "ymd"];

/**
 * A FILE BROUGHT INTO FINANCES, SALES OR TRADING (lib/import/file-read.ts), behind "import-file". POST (the file, where it goes,
 * and once the person has seen it the columns as they left them): what was understood of it, and nothing is written; with
 * `write`, the rows that are not there already. DELETE { id }: everything that one file brought. No model and no charge: the
 * file is read here, and what it says goes nowhere else.
 */
const no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
const failed = (err: unknown) => { logApiError("/api/import/file", err); return no("failed", 500); };
const TABLE: Record<FileTarget, string> = { finance: "finance_entries", sales: "leads", trading: "trades" };
const LOOK: Record<FileTarget, string> = { finance: "description, occurred_at, amount, type", sales: "lead_name", trading: "symbol, occurred_at, pnl, size" };

async function who(most: number) {
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("unauthenticated", 401);
  if (!(await isFeatureOn("import-file", user))) return no("not_enabled", 404);
  const { allowed } = await checkRateLimit({ scope: "import_file", identifier: user.id, maxAttempts: most, windowMinutes: 60 });
  return allowed ? { supabase, user } : no("rate_limited", 429);
}
/** What is there already, by what makes two rows the same one: the newest twenty thousand, which is more than one file brings. */
async function there(supabase: SupabaseClient, userId: string, slug: FileTarget): Promise<Set<string>> {
  const seen = new Set<string>();
  for (let page = 0; page < 20; page++) {
    const { data, error } = await supabase.from(TABLE[slug]).select(LOOK[slug]).eq("user_id", userId).order("created_at", { ascending: false }).range(page * 1_000, page * 1_000 + 999);
    if (error) throw error;
    for (const r of data ?? []) seen.add(sameness(r as unknown as Record<string, unknown>, slug));
    if ((data ?? []).length < 1_000) break;
  }
  return seen;
}
function gridOf(bytes: Buffer, name: string): Grid | null {
  if (looksLikeXlsx(bytes)) { const x = parseXlsx(bytes); return x.ok ? [x.headers, ...x.rows] : null; }
  const words = decode(bytes);
  // A page or a program by another name is not a file of values.
  if (words.includes("\u0000")) return null;
  return /\.html?$/i.test(name) || /^\s*(<!doctype html|<html)/i.test(words) ? gridOfHtml(words) : gridOfCsv(words);
}

export async function POST(request: Request) {
  try {
    const a = await who(240);
    if (a instanceof NextResponse) return a;
    const { supabase, user } = a, form = await request.formData().catch(() => null), file = form?.get("file"), slug = form?.get("into");
    if (!(file instanceof File) || !isFileTarget(slug)) return no("invalid", 400);
    if (file.size > MAX_BYTES) return no("too_large", 413);
    const grid = gridOf(Buffer.from(await file.arrayBuffer()), file.name), table = grid && tableOf(grid, slug);
    if (!table || table.rows.length === 0) return no(grid ? "no_table" : "unreadable", 422);
    if (table.rows.length > MOST) return no("too_many", 422);
    // A contact's worth, where its column is there (20270130000000_lead_board.sql).
    const worth = slug === "sales" && !(await supabase.from("leads").select("value").limit(1)).error, target = fileTarget(slug, worth);
    const sent = form?.get("columns"), asked = typeof sent === "string" ? ((() => { try { return JSON.parse(sent) as unknown; } catch { return null; } })()) : null;
    const mapping: Mapping = Array.isArray(asked) ? table.headers.map((column) => ({ column, field: (asked.find((m) => (m as { column?: unknown } | null)?.column === column) as { field?: string | null } | undefined)?.field ?? null })) : guess(table, slug, target);
    const dates = mapping.flatMap((m, i) => (["occurred_at", "entered_at", "exited_at"].includes(m.field ?? "") ? table.rows.slice(0, 2_000).map((r) => r[i] ?? "") : [])), found = detectDateOrder(dates.filter(Boolean)), typed = form?.get("dates"), dateOrder = ORDERS.find((o) => o === typed) ?? found.order;
    const view = { columns: mapping.map((m, i) => ({ ...m, like: table.rows.slice(0, 40).map((r) => r[i] ?? "").find((c) => c.trim() !== "")?.slice(0, 60) ?? "" })), fields: target.fields.map((f) => ({ key: f.key, required: Boolean(f.required) })), program: table.program, dates: dateOrder, unsure: found.ambiguous && !typed, lines: table.rows.length };
    // No way to tell in from out, or nothing that says what it is: the person says which column it is.
    const checked = validateMapping({ target, summary: "", columns: mapping.map((m) => ({ column: m.column, field: m.field ?? "" })), headers: table.headers }), has = (f: string) => mapping.some((m) => m.field === f);
    const short = slug === "finance" ? !has("description") || !has("amount") : !checked.ok;
    if (short) return form?.get("write") ? no("missing_column", 422) : NextResponse.json({ ok: true, ...view, missing: target.fields.filter((f) => f.required && f.key !== "type" && !has(f.key)).map((f) => f.key), rows: [], ready: 0, already: 0, left: table.rows.length });
    const built = buildRows({ target, headers: table.headers, rows: table.rows, mappings: mapping, dateOrder }), rows = finish(built.rows, slug, table.program), seen = await there(supabase, user.id, slug), fresh: BuiltRow[] = [];
    for (const r of rows) { const same = sameness(r, slug); if (!seen.has(same)) { seen.add(same); fresh.push(r as BuiltRow); } }
    if (!form?.get("write")) return NextResponse.json({ ok: true, ...view, missing: [], rows: fresh.slice(0, 5), ready: fresh.length, already: rows.length - fresh.length, left: table.rows.length - rows.length });
    if (fresh.length === 0) return no("nothing_new", 422);

    const { data: kept, error } = await supabase.from("user_imports").insert({ user_id: user.id, source: "csv", filename: file.name.replace(/[\u0000-\u001f]/g, "").slice(0, 200), mapping: { targetSlug: slug, mappings: mapping, dateOrder } }).select("id").single();
    if (error || !kept) throw error ?? new Error("no row");
    let written = 0;
    for (let i = 0; i < fresh.length; i += CHUNK) {
      const { error: writeError } = await supabase.from(TABLE[slug]).insert(fresh.slice(i, i + CHUNK).map((r) => ({ ...r, user_id: user.id, import_id: kept.id })));
      if (writeError) {
        // ALL OF A FILE OR NONE OF IT: half a statement is worse than none, for nobody sees which half.
        await takeBack(supabase, user.id, slug, String(kept.id));
        throw writeError;
      }
      written += Math.min(CHUNK, fresh.length - i);
    }
    await supabase.from("user_imports").update({ rows_imported: written, rows_rejected: table.rows.length - written, modules: { [TABLE[slug]]: written } }).eq("id", kept.id).eq("user_id", user.id);
    return NextResponse.json({ ok: true, id: kept.id, written, already: rows.length - fresh.length });
  } catch (err) { return failed(err); }
}

async function takeBack(supabase: SupabaseClient, userId: string, slug: FileTarget, id: string): Promise<void> {
  const { error } = await supabase.from(TABLE[slug]).delete().eq("import_id", id).eq("user_id", userId);
  if (error) throw error;
  await supabase.from("user_imports").delete().eq("id", id).eq("user_id", userId);
}

export async function DELETE(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as { id?: unknown } | null, a = await who(60);
    if (a instanceof NextResponse) return a;
    if (!isUuid(body?.id)) return no("invalid", 400);
    const { data, error } = await a.supabase.from("user_imports").select("id, mapping").eq("id", body!.id as string).eq("user_id", a.user.id).maybeSingle();
    if (error) throw error;
    const slug = (data?.mapping as { targetSlug?: unknown } | null)?.targetSlug;
    if (!data || !isFileTarget(slug)) return no("not_found", 404);
    await takeBack(a.supabase, a.user.id, slug, String(data.id));
    return NextResponse.json({ ok: true });
  } catch (err) { return failed(err); }
}
