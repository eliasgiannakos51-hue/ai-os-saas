import { pageTitle } from "@/lib/page-title";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/auth/current-user";
import { ComingSoonShell } from "@/components/tools/coming-soon-shell";
import { AvatarsShell } from "@/components/avatars/avatars-shell";
import { AudioStage } from "@/components/audio/audio-stage";
import { isFeatureOn } from "@/lib/flags/flags";
import { avatarStart } from "@/lib/footage/page-data";
import { readRequestedId } from "@/lib/library/requested";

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
 *
 * THE APPROVED SCREEN (docs/design/approved/18-Avatars.png) for whoever "avatar-stage" is
 * open to, once there are the keys of the voices and of the clips and their table: an
 * invented presenter, filmed line by line, with the drawn one as the other kind.
 */
export default async function AvatarsPage(props: { searchParams: Promise<{ record?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (await isFeatureOn("avatars-tool", user)) {
    const [stage, params] = await Promise.all([isFeatureOn("avatar-stage", user), props.searchParams]);
    const start = stage ? await avatarStart(user) : null;
    if (start) {
      return (
        <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
          <AudioStage rate={start.rate} avatar={start.clips} initialList={start.list} initialId={readRequestedId(params.record)} />
        </div>
      );
    }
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
