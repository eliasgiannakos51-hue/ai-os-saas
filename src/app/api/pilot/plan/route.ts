import { NextResponse } from "next/server";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { createClient } from "@/lib/supabase/server";
import { logApiError } from "@/lib/log-error";
import { isFeatureOn } from "@/lib/flags/flags";
import { safeWebUrl } from "@/lib/pilot/ai-plan";
import { planWords } from "@/lib/pilot/plan-words";
import { buildUsageReceipt } from "@/lib/billing/usage-receipt";
import { isDeviceIdle } from "@/lib/iowork/pairing";

export const dynamic = "force-dynamic";
// 60, not 30 (2026-12-04): a paragraph of sixteen computer steps, in Greek,
// is one long tool call; at 30 s the platform cut it off and the owner saw
// «Pilot could not find an answer» on his first real test.
/** The desktop app asks for work every few seconds while it runs; this is "listening". */
const LISTENING_WITHIN_MS = 90_000;

export const maxDuration = 300; // @function-limit 300

/**
 * PILOT'S FALLBACK: a command the rules (lib/pilot/intent.ts) do not know
 * becomes one address, found by a model (lib/pilot/ai-plan.ts narrows what
 * it may return). Called by components/pilot/pilot-shell.tsx only after
 * the rules said "unsupported", so every command the rules know stays free.
 *
 * Pilot lives inside IOWork since 2026-12-03 (the owner: one tile, IOWork,
 * «σαν το Pilot»), so it reads IOWork's switch. When the account has a
 * connected computer, the model may also answer with one named operation
 * for it, which the screen sends through api/iowork/commands on Confirm.
 *
 * Charged like api/text-actions: reserved on an estimate, settled on the
 * measured usage, released when nothing usable came back
 * (lib/pilot/plan-words.ts). Behind the switch "iowork-tool", like the page.
 *
 * Answers carry a `code` and no prose: the screen says it in the reader's
 * language (dashboard.pilot.*).
 */
export const MAX_COMMAND = 8000;

export async function POST(request: Request) {
  try {
    if (!anyProviderConfigured(process.env)) return NextResponse.json({ ok: false, code: "no_provider" }, { status: 500 });

    let command = "";
    let previous: { appLabel: string; url: string } | null = null;
    try {
      const body = await request.json();
      command = typeof body?.command === "string" ? body.command.trim() : "";
      const prevUrl = safeWebUrl(body?.previous?.url);
      if (prevUrl && typeof body?.previous?.appLabel === "string") previous = { appLabel: body.previous.appLabel.slice(0, 60), url: prevUrl };
    } catch {
      return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });
    }
    if (!command) return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });
    if (command.length > MAX_COMMAND) return NextResponse.json({ ok: false, code: "too_long", max: MAX_COMMAND }, { status: 413 });

    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
    if (!(await isFeatureOn("iowork-tool", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 });

    // The computer Pilot may act on: the most recently seen one that is not
    // past its 30 idle days. The person's own RLS-scoped read.
    const { data: devices } = await supabase
      .from("iowork_devices")
      .select("id, label, last_seen_at")
      .eq("user_id", user.id)
      .order("last_seen_at", { ascending: false })
      .limit(5);
    const device = ((devices ?? []) as { id: string; label: string; last_seen_at: string }[]).find((d) => !isDeviceIdle(d.last_seen_at)) ?? null;

    const planned = await planWords({ user, command, previous, device, route: "/api/pilot/plan" });
    if (!planned.ok) return NextResponse.json({ ok: false, ...planned.body }, { status: planned.status });
    const { plan: aiPlan, settlement, bypass } = planned;
    return NextResponse.json({
      ok: true,
      plan: aiPlan,
      // Only a computer that is LISTENING (asked for work in the last
      // LISTENING_WITHIN_MS): a plan handed a computer last heard from
      // days ago sat untaken for ten minutes, five times (2026-12-07…12).
      // null keeps the plan and tells the page how to connect.
      device: aiPlan.kind === "computer" && device && Date.now() - Date.parse(device.last_seen_at) < LISTENING_WITHIN_MS ? { id: device.id, label: device.label } : null,
      usage: buildUsageReceipt({ creditsCharged: settlement.creditsCharged, bypass, wouldHaveCharged: null }),
    });
  } catch (err) {
    logApiError("/api/pilot/plan", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
