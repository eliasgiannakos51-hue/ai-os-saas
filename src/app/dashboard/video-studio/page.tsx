import { pageTitle } from "@/lib/page-title";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/auth/current-user";
import { ComingSoonShell } from "@/components/tools/coming-soon-shell";
import { VideoShell } from "@/components/video/video-shell";
import { isFeatureOn } from "@/lib/flags/flags";

export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("dashboard.tools.names.video");
}

/**
 * VIDEO (2026-12-19): motion-graphics videos from words and the person's
 * photos, drawn and recorded in the browser, without a video provider
 * (components/video/video-shell.tsx). Behind the switch "video-tool";
 * anyone it is not open to gets the Coming Soon screen, and the All tools
 * tile follows the same switch (src/lib/nav/all-tools.ts).
 */
export default async function VideoStudioPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (await isFeatureOn("video-tool", user)) {
    return (
      <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
        <VideoShell />
      </div>
    );
  }
  const t = await getTranslations();
  return (
    <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
      <ComingSoonShell
        toolKey="video"
        name={t("dashboard.tools.names.video")}
        examples={[t("dashboard.comingSoon.examples.video.a"), t("dashboard.comingSoon.examples.video.b"), t("dashboard.comingSoon.examples.video.c")]}
      />
    </div>
  );
}
