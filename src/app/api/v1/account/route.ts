import { NextResponse } from "next/server";
import { callerOf } from "@/lib/api/keys-store";
import { refusal } from "@/lib/api/refusal";
import { getOrInitCredits, resolveEffectivePlan } from "@/lib/billing/credits";
import { logApiError } from "@/lib/log-error";

export const dynamic = "force-dynamic";

/** GET /api/v1/account, with a key: the plan and the credits that are left, so that a program can stop before it is stopped. Nobody's name or address. */
export async function GET(request: Request) {
  try {
    const caller = await callerOf(request);
    if (!caller.ok) return refusal(caller.status, caller.code, caller.message);
    const plan = await resolveEffectivePlan(caller.user);
    return NextResponse.json({ plan: plan?.slug ?? null, credits: plan ? (await getOrInitCredits(caller.user.id, plan)).credits_remaining : 0 }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    logApiError("/api/v1/account", err);
    return refusal(500, "failed");
  }
}
