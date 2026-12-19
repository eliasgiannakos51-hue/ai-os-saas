import { pageTitle } from "@/lib/page-title";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/auth/current-user";
import { ComingSoonShell } from "@/components/tools/coming-soon-shell";
import { AudioShell } from "@/components/audio/audio-shell";
import { isFeatureOn } from "@/lib/flags/flags";

export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("dashboard.tools.names.audio");
}

/**
 * AUDIO (2026-12-19): music, effects, reading aloud and cleaning a
 * recording, without an audio provider (components/audio/audio-shell.tsx).
 * Behind the switch "audio-tool"; anyone it is not open to gets the
 * Coming Soon screen, and the All tools tile follows the same switch
 * (src/lib/nav/all-tools.ts).
 */
export default async function AudioPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (await isFeatureOn("audio-tool", user)) {
    return (
      <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
        <AudioShell />
      </div>
    );
  }
  const t = await getTranslations();
  return (
    <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
      <ComingSoonShell
        toolKey="audio"
        name={t("dashboard.tools.names.audio")}
        examples={[t("dashboard.comingSoon.examples.audio.a"), t("dashboard.comingSoon.examples.audio.b"), t("dashboard.comingSoon.examples.audio.c")]}
      />
    </div>
  );
}
