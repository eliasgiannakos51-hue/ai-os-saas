import "server-only";
import { wrapUntrusted } from "@/lib/agents/agent-config";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { callMcpTool, McpError } from "@/lib/mcp/client";
import { getMcpServerForUse, recordMcpUse } from "@/lib/mcp/store";
import { MOST_RESULT, readCall, toolList, type AppAsk } from "@/lib/mcp/chat-app";
import type { McpServerSummary } from "@/lib/mcp/types";

/**
 * One use of a connected app inside an answer (lib/mcp/chat-app.ts). Reads at once; anything else comes back as a card for the
 * person, and is not done. Never throws: what went wrong is a sentence for the model to pass on, and the answer goes on.
 */
export async function askAppFromChat(o: { userId: string; input: unknown; servers: readonly McpServerSummary[]; asked: boolean }): Promise<{ content: string; ask?: AppAsk }> {
  const call = readCall(o.input, o.servers);
  if (call.kind === "wrong") return { content: call.why };
  if (call.kind === "list") return { content: toolList(call.server.tools) };
  if (call.kind === "ask") {
    if (o.asked) return { content: "NOT DONE. One proposal has been shown already in this answer. Tell the person to press or refuse it first." };
    return {
      content: "NOT DONE. It is shown to the person under your answer, with its exact values, and is done only if they press. Say in one sentence what it will do. Do not say that it was done.",
      ask: { server: call.server.id, app: call.app, tool: call.tool, arguments: call.arguments, say: call.say, at: new Date().toISOString() },
    };
  }
  const { allowed } = await checkRateLimit({ scope: "mcp_call", identifier: o.userId, maxAttempts: 60, windowMinutes: 60 });
  if (!allowed) return { content: "Too many calls to apps in the last hour. Say so, and that it can be tried again later." };
  const use = { at: new Date().toISOString(), tool: call.tool, pressed: false };
  try {
    const found = await getMcpServerForUse(o.userId, call.server.id);
    if (!found.ok) return { content: "The app cannot be reached with its stored sign-in. Say that it has to be connected again in Connect." };
    const result = await callMcpTool(found.summary.url, found.token, call.tool, call.arguments);
    await recordMcpUse(o.userId, call.server.id, { ...use, ok: !result.isError });
    return { content: `${result.isError ? "The app answered with an error.\n" : ""}${wrapUntrusted(result.text.slice(0, MOST_RESULT))}` };
  } catch (err) {
    await recordMcpUse(o.userId, call.server.id, { ...use, ok: false });
    if (!(err instanceof McpError)) logApiError("chat:app", err, { userId: o.userId });
    return { content: `The app did not answer (${err instanceof McpError ? err.kind : "failed"}). Say so; do not guess what it would have said.` };
  }
}
