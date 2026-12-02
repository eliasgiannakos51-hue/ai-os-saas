import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { pageTitle } from "@/lib/page-title";
import { isFeatureOn } from "@/lib/flags/flags";
import { PilotShell } from "@/components/pilot/pilot-shell";

export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("sidebar.pilot");
}

/**
 * IONEXA Pilot — device control agent.
 *
 * Run: src/app/dashboard/pilot/page.tsx
 * Component: src/components/pilot/pilot-shell.tsx
 * Feature flag: pilot-device-agent (lib/flags/flags.ts)
 *
 * A command becomes an address (lib/pilot/intent.ts) that opens in a new
 * tab after Confirm. Control of other apps on the computer is not part of it.
 */
export default async function PilotPage() {
  const user = await getCurrentUser();
  if (!user) return redirect("/login");
  if (!(await isFeatureOn("pilot-device-agent", user))) return notFound();

  return <PilotShell />;
}
