import { NextResponse } from "next/server";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { isFeatureOn } from "@/lib/flags/flags";
import { authenticateDevice } from "@/lib/iowork/device-auth";
import { logApiError } from "@/lib/log-error";
import { readFileNames } from "@/lib/pilot/ai-plan";
import { planWords } from "@/lib/pilot/plan-words";
import { checkRateLimit } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // @function-limit 300

// @service-role-justified token-auth — the desktop app has no session; its
// device token (src/lib/iowork/device-auth.ts) is the authorisation, every
// row written is bound to that one device and its own account, and the
// account charged is the device's own.
//
// ASKED FROM THE COMPUTER ITSELF («Ask iowork to do something with your
// files…», docs/design/approved/23-iowork.png). The same planner as the page's
// (lib/pilot/plan-words.ts), with the names of what is in the folders the
// person allowed, so «the invoices of September» can become those files.
// NOTHING RUNS FROM HERE: the plan is stored for this computer with `press`
// in its args, and the app then waits for a press on it even where its trust
// switch is on (Agent::auto_approves, apps/iowork/agent): these words were
// never confirmed anywhere else.
/** A plan's own room: the words of one request, as the page allows. */
const MAX_WORDS = 8000;

export async function POST(request: Request) {
  try {
    if (!anyProviderConfigured(process.env)) return NextResponse.json({ ok: false, code: "no_provider" }, { status: 500 });
    const admin = createAdminClient();
    const device = await authenticateDevice(admin, request);
    if (!device) return NextResponse.json({ ok: false, code: "not_paired" }, { status: 401 });
    const body = (await request.json().catch(() => null)) as { words?: unknown; files?: unknown } | null;
    const words = typeof body?.words === "string" ? body.words.trim() : "";
    if (!words || words.length > MAX_WORDS) return NextResponse.json({ ok: false, code: words ? "too_long" : "bad_request" }, { status: words ? 413 : 400 });
    const { data: owner } = await admin.auth.admin.getUserById(device.user_id);
    const user = owner?.user;
    if (!user || !(await isFeatureOn("iowork-tool", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 });
    const { allowed } = await checkRateLimit({ scope: "iowork_device_ask", identifier: device.id, maxAttempts: 60, windowMinutes: 60 });
    if (!allowed) return NextResponse.json({ ok: false, code: "rateLimited" }, { status: 429 });

    const planned = await planWords({ user, command: words, device, files: readFileNames(body?.files), route: "/api/iowork/device/ask" });
    if (!planned.ok) return NextResponse.json({ ok: false, ...planned.body }, { status: planned.status });
    const { plan } = planned;
    if (plan.kind !== "computer") return NextResponse.json({ ok: true, queued: false, say: plan.kind === "note" ? plan.body : (plan.note ?? ""), url: plan.kind === "open" ? plan.url : null });

    const { data, error } = await admin
      .from("iowork_commands")
      .insert({ user_id: device.user_id, device_id: device.id, kind: plan.command.kind, args: { ...plan.command.args, press: true }, summary: plan.command.summary })
      .select("id")
      .single();
    if (error || !data) {
      logApiError("/api/iowork/device/ask", error, { stage: "insert" });
      return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
    }
    return NextResponse.json({ ok: true, queued: true, id: data.id, say: plan.note ?? "", lines: plan.stepText });
  } catch (err) {
    logApiError("/api/iowork/device/ask", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
