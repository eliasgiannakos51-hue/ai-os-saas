import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/auth/current-user";
import { pageTitle } from "@/lib/page-title";
import { isFeatureOn } from "@/lib/flags/flags";
import { ComingSoonShell } from "@/components/tools/coming-soon-shell";
import { PilotShell } from "@/components/pilot/pilot-shell";

export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("dashboard.tools.names.pilot");
}

/**
 * IONEXA Pilot — the 26th All tools tile (src/lib/nav/all-tools.ts).
 *
 * Run: node scripts/tests/pilot-intent.test.mjs
 * Component: src/components/pilot/pilot-shell.tsx
 * Switch: pilot-device-agent (lib/flags/flags.ts)
 *
 * A command becomes an address (lib/pilot/intent.ts) that opens in a new
 * tab after Confirm. Control of other apps on the computer is not part of it.
 * Anyone the switch is not open to gets the Coming Soon screen the way 3D
 * does (src/app/dashboard/3d/page.tsx) — a tile never leads to a 404.
 */
export default async function PilotPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  if (!(await isFeatureOn("pilot-device-agent", user))) {
    const t = await getTranslations();
    return (
      <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
        <ComingSoonShell
          toolKey="pilot"
          name={t("dashboard.tools.names.pilot")}
          examples={[t("dashboard.comingSoon.examples.pilot.a"), t("dashboard.comingSoon.examples.pilot.b"), t("dashboard.comingSoon.examples.pilot.c")]}
        />
      </div>
    );
  }

  return <PilotShell />;
}
