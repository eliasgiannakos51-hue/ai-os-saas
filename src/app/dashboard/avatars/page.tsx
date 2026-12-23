import { pageTitle } from "@/lib/page-title";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/auth/current-user";
import { ComingSoonShell } from "@/components/tools/coming-soon-shell";
import { AvatarsShell } from "@/components/avatars/avatars-shell";
import { isFeatureOn } from "@/lib/flags/flags";

export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("dashboard.tools.names.avatars");
}

/**
 * AVATARS (2026-12-23): a drawn presenter that speaks with a real sound and
 * is recorded into a video on the device (components/avatars/avatars-shell.tsx,
 * lib/avatars/presenter.ts). Behind the switch "avatars-tool"; anyone it is
 * not open to gets the Coming Soon screen, and the All tools tile follows
 * the same switch (src/lib/nav/all-tools.ts).
 */
export default async function AvatarsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (await isFeatureOn("avatars-tool", user)) {
    return (
      <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
        <AvatarsShell />
      </div>
    );
  }
  const t = await getTranslations();
  return (
    <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
      <ComingSoonShell
        toolKey="avatars"
        name={t("dashboard.tools.names.avatars")}
        examples={[t("dashboard.comingSoon.examples.avatars.a"), t("dashboard.comingSoon.examples.avatars.b")]}
      />
    </div>
  );
}
