import { NextResponse } from "next/server";
import { callerOf } from "@/lib/api/keys-store";
import { stepFor } from "@/lib/api/answer";
import { readQuestion } from "@/lib/api/question";
import { refusal, refusalOf } from "@/lib/api/refusal";
import { chargedStep } from "@/lib/billing/charged-step";
import { logApiError } from "@/lib/log-error";

export const dynamic = "force-dynamic";
export const maxDuration = 120; // @function-limit 120 — one answer, with at most two searches
const MOST_BYTES = 400_000;

/** POST /api/v1/ask, with a key (docs/QUEUE.md PAR-28): { question } or { messages }, and { answer, complete, credits } back. */
export async function POST(request: Request) {
  try {
    const caller = await callerOf(request);
    if (!caller.ok) return refusal(caller.status, caller.code, caller.message);
    const raw = await request.text();
    if (raw.length > MOST_BYTES) return refusal(413, "too_long", "The request is too long.");
    let body: unknown;
    try { body = JSON.parse(raw); } catch { return refusal(400, "invalid_request", "The body is not JSON."); }
    const q = readQuestion(body);
    if (!q.ok) return refusal(400, "invalid_request", q.why);
    const step = await chargedStep(await stepFor(caller.user, caller.keyId, q.value));
    return step.ok ? NextResponse.json({ answer: step.value.text, complete: step.value.complete, credits: step.creditsCharged }, { headers: { "Cache-Control": "no-store" } }) : refusalOf(step.response);
  } catch (err) {
    logApiError("/api/v1/ask", err);
    return refusal(500, "failed");
  }
}
