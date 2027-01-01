import { pageTitle } from "@/lib/page-title";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/auth/current-user";
import { ComingSoonShell } from "@/components/tools/coming-soon-shell";
import { VideoShell } from "@/components/video/video-shell";
import { VideoStage } from "@/components/video/video-stage";
import { isFeatureOn } from "@/lib/flags/flags";
import { footageStart } from "@/lib/footage/page-data";
import { readRequestedId } from "@/lib/library/requested";
import { readExampleParam } from "@/lib/overview/first-screen-examples";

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
 *
 * THE APPROVED SCREEN (docs/design/approved/15-Video.png) for whoever "video-stage" is
 * open to, once there is a provider's key and its table: a video that is filmed, scene by
 * scene, with the one above as its other kind (components/video/video-stage.tsx).
 */
export default async function VideoStudioPage(props: { searchParams: Promise<{ record?: string; ask?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const [tool, stage] = await Promise.all([isFeatureOn("video-tool", user), isFeatureOn("video-stage", user)]);
  if (tool) {
    const start = stage ? await footageStart(user, "video") : null;
    if (start) {
      const params = await props.searchParams;
      return (
        <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
          <VideoStage prices={start.prices} initialList={start.list} initialId={readRequestedId(params.record)} initialText={readExampleParam(params.ask)} />
        </div>
      );
    }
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
