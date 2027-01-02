import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { isUuid } from "@/lib/projects/project";
import { callMcpTool, McpError } from "@/lib/mcp/client";
import { getMcpServerForUse, recordMcpUse } from "@/lib/mcp/store";
import { MOST_RESULT, readAsk, stillAsks, type AppAsk } from "@/lib/mcp/chat-app";

export const dynamic = "force-dynamic";
export const maxDuration = 30; // @function-limit 30

/**
 * THE PRESS ON A CARD THAT THE CHAT MADE (lib/mcp/chat-app.ts), behind "chat-apps". POST { message }: what would be done is read
 * from the answer's own row, where the server wrote it, and from nothing that the browser sends. Done once: the row is
 * marked before the app is called, so that two presses, two tabs or a press and a retry are one. When the app does not answer the
 * card says that it is not known whether it was done, and offers no second try. No model, no charge.
 */
export async function POST(request: Request) {
  const no = (code: string, status: number, ask?: AppAsk) => NextResponse.json({ ok: false, code, ...(ask ? { ask } : {}) }, { status });
  const body = (await request.json().catch(() => null)) as { message?: unknown } | null, supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("not_authenticated", 401);
  if (!(await isFeatureOn("chat-apps", user))) return no("not_enabled", 404);
  if (!isUuid(body?.message)) return no("invalid", 400);
  const { allowed } = await checkRateLimit({ scope: "mcp_call", identifier: user.id, maxAttempts: 60, windowMinutes: 60 });
  if (!allowed) return no("rate_limited", 429);
  try {
    const row = () => supabase.from("chat_messages");
    const { data, error } = await row().select("id, provenance").eq("id", body.message).eq("user_id", user.id).eq("role", "assistant").maybeSingle();
    if (error) throw error;
    const kept = (data?.provenance ?? {}) as Record<string, unknown>, ask = readAsk(kept.app);
    if (!ask) return no("not_found", 404);
    if (kept.app_pressed) return no("done", 409, ask);
    if (!stillAsks(ask, Date.now())) return no("old", 409);
    const found = await getMcpServerForUse(user.id, ask.server), tool = found.ok ? found.summary.tools.find((t) => t.name === ask.tool) : null;
    if (!found.ok || !tool) return no("gone", 409);
    const at = new Date().toISOString(), write = (app: AppAsk) => row().update({ provenance: { ...kept, app, app_pressed: at } }).eq("id", body.message as string).eq("user_id", user.id);
    // TAKEN BEFORE IT IS DONE: whoever finds it unmarked marks it, in one statement, and the other is told that it was pressed.
    const { data: mine, error: taken } = await write({ ...ask, done: { at, ok: null, text: "" } }).is("provenance->>app_pressed", null).select("id");
    if (taken) throw taken;
    if (!mine?.length) return no("done", 409);
    let done: NonNullable<AppAsk["done"]>;
    try {
      const result = await callMcpTool(found.summary.url, found.token, ask.tool, ask.arguments);
      done = { at, ok: !result.isError, text: result.text.slice(0, MOST_RESULT) };
    } catch (err) {
      if (!(err instanceof McpError)) logApiError("/api/chat/app", err, { userId: user.id });
      done = { at, ok: null, text: "" };
    }
    await recordMcpUse(user.id, ask.server, { at, tool: ask.tool, pressed: true, ok: done.ok === true });
    const after = { ...ask, done }, { error: unsaved } = await write(after);
    if (unsaved) logApiError("/api/chat/app", unsaved, { userId: user.id, stage: "result" });
    return NextResponse.json({ ok: true, ask: after });
  } catch (err) {
    logApiError("/api/chat/app", err, { userId: user.id });
    return no("failed", 500);
  }
}
