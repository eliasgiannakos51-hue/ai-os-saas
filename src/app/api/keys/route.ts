import { NextResponse } from "next/server";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { keysOf, makeKey, mayHaveKeys, revokeKey } from "@/lib/api/keys-store";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";

export const dynamic = "force-dynamic";

/** THE KEYS OF AN ACCOUNT, in Settings (docs/QUEUE.md PAR-28). GET: what there is. POST { name }: a new one, whose key is in this answer and never again. DELETE ?id=: it stops working. */
async function asked(change: boolean): Promise<{ ok: true; user: User } | { ok: false; response: NextResponse }> {
  const no = (code: string, status: number) => ({ ok: false as const, response: NextResponse.json({ ok: false, code }, { status }) });
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return no("not_authenticated", 401);
  const may = await mayHaveKeys(user);
  if (may === "not_enabled") return no("not_enabled", 404);
  if (may === "plan") return no("plan_required", 403);
  if (change && !(await checkRateLimit({ scope: "api_keys", identifier: user.id, maxAttempts: 30, windowMinutes: 60 })).allowed) return no("rate_limited", 429);
  return { ok: true, user };
}
const failed = (err: unknown, userId: string) => { logApiError("/api/keys", err, { userId }); return NextResponse.json({ ok: false, code: "failed" }, { status: 500 }); };

export async function GET() {
  const who = await asked(false);
  if (!who.ok) return who.response;
  const { user } = who;
  try {
    const keys = await keysOf(user.id);
    return NextResponse.json(keys === "not_ready" ? { ok: true, ready: false, keys: [] } : { ok: true, ready: true, keys });
  } catch (err) { return failed(err, user.id); }
}
export async function POST(request: Request) {
  const who = await asked(true);
  if (!who.ok) return who.response;
  const { user } = who;
  const body = (await request.json().catch(() => null)) as { name?: unknown } | null, name = typeof body?.name === "string" ? body.name.replace(/\s+/g, " ").trim() : "";
  if (!name || name.length > 60) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  try {
    const made = await makeKey(user.id, name);
    if (made === "not_ready") return NextResponse.json({ ok: false, code: "not_ready" }, { status: 503 });
    if (made === "full") return NextResponse.json({ ok: false, code: "full" }, { status: 409 });
    return NextResponse.json({ ok: true, key: made.key, line: made.line }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) { return failed(err, user.id); }
}
export async function DELETE(request: Request) {
  const who = await asked(true);
  if (!who.ok) return who.response;
  const { user } = who;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  try {
    return (await revokeKey(user.id, id)) ? NextResponse.json({ ok: true }) : NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
  } catch (err) { return failed(err, user.id); }
}
