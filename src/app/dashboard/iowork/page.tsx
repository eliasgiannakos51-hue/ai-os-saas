import { pageTitle } from "@/lib/page-title";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/auth/current-user";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { PilotShell } from "@/components/pilot/pilot-shell";
import { ComingSoonShell } from "@/components/tools/coming-soon-shell";
import { isDeviceIdle, MAX_DEVICES_PER_USER, PAIRING_TTL_MINUTES } from "@/lib/iowork/pairing";
import { IoworkDevices, type IoworkDevice } from "@/components/iowork/iowork-devices";

export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("dashboard.tools.names.iowork");
}

type Row = Omit<IoworkDevice, "idle">;

/**
 * IOWORK (the owner's "IOWORK: ΛΕΙΤΟΥΡΓΙΚΟ, ΚΟΜΜΑΤΙ ΚΟΜΜΑΤΙ", 2026-10-25),
 * Φάση 1 κομμάτι 2, behind the switch "iowork-tool".
 *
 * SINCE 2026-12-03 THIS IS ALSO PILOT. The owner merged the two tiles:
 * the screen is components/pilot/pilot-shell.tsx, titled IOWork, and the
 * account's side of §3 of the approved docs/IOWORK-SECURITY-PLAN.md — type
 * the code a computer is showing, see what is connected, disconnect one —
 * sits behind its «Υπολογιστές» button. /dashboard/pilot redirects here.
 * The desktop app's checks live in apps/iowork (core, agent).
 *
 * THE SWITCH STAYS NARROWER HERE THAN ANYWHERE ELSE, by the owner's own
 * instruction: «Ανοίγει πρώτα ΜΟΝΟ για μένα». The tile's «Σύντομα» mark came
 * off on 2026-12-30 (ready:true in src/lib/nav/all-tools.ts, the owner's
 * instruction), but the "iowork-tool" switch STILL opens only to the owner
 * and the test account, and apps-public stays closed — no unsigned build
 * reaches a customer. The grid mark and who the tool opens to are separate
 * decisions on purpose, and this page reads only the switch.
 */
export default async function IoworkPage({ searchParams }: { searchParams: Promise<{ pair?: string | string[] }> }) {
  // The desktop app's «Σύνδεση» opens this page with its code (?pair=…),
  // so nothing is typed: the code shows for one press (iowork-devices.tsx).
  const pairRaw = (await searchParams).pair;
  const pairCode = typeof pairRaw === "string" && /^[A-Za-z0-9-]{4,16}$/.test(pairRaw) ? pairRaw : undefined;
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const t = await getTranslations();

  if (!(await isFeatureOn("iowork-tool", user))) {
    return (
      <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
        <ComingSoonShell toolKey="iowork" name={t("dashboard.tools.names.iowork")} examples={[]} />
      </div>
    );
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("iowork_devices")
    .select("id, label, platform, created_at, last_seen_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });
  // A failed read still renders — the person should not see a broken page
  // over this — but it renders as an EMPTY list, which looks identical to
  // "no computer is connected yet". Logging here is the only thing that
  // keeps the two apart for anyone who goes looking afterwards; the
  // client-side refresh in iowork-devices.tsx already does this correctly
  // on its own fetch, this was only ever missing on first paint.
  if (error) logApiError("/dashboard/iowork", error, { stage: "initial_list" });
  const devices: IoworkDevice[] = ((data as Row[] | null) ?? []).map((d) => ({
    ...d,
    idle: isDeviceIdle(d.last_seen_at),
  }));

  // ONE TILE, THE PILOT'S SCREEN (the owner, 2026-12-03: «βγάλε το
  // τετραγωνάκι του pilot, κράτα του iowork, σε design σαν το pilot»):
  // permission, then a chat that opens pages and apps and, on a connected
  // computer, works on it. The computers are one press away in its header.
  return (
    <PilotShell
      title={t("dashboard.tools.names.iowork")}
      computers={<IoworkDevices initialDevices={devices} max={MAX_DEVICES_PER_USER} maxWaitMinutes={PAIRING_TTL_MINUTES} initialCode={pairCode} />}
      openComputers={!!pairCode}
    />
  );
}
