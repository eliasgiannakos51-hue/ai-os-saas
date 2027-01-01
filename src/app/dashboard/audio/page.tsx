import { pageTitle } from "@/lib/page-title";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/auth/current-user";
import { ComingSoonShell } from "@/components/tools/coming-soon-shell";
import { AudioShell } from "@/components/audio/audio-shell";
import { AudioStage } from "@/components/audio/audio-stage";
import { createClient } from "@/lib/supabase/server";
import { loadSource } from "@/lib/footage/source";
import { isFeatureOn } from "@/lib/flags/flags";
import { speechStart } from "@/lib/footage/page-data";
import { readRequestedId } from "@/lib/library/requested";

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
 *
 * THE APPROVED SCREEN (docs/design/approved/19-Audio.png) for whoever "audio-stage" is
 * open to, once there is the voices' key and its table: a voice-over or a podcast, line by
 * line, with the one above as its other kind (components/audio/audio-stage.tsx).
 */
export default async function AudioPage(props: { searchParams: Promise<{ record?: string; from?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (await isFeatureOn("audio-tool", user)) {
    const [stage, params] = await Promise.all([isFeatureOn("audio-stage", user), props.searchParams]);
    const start = stage ? await speechStart(user) : null;
    if (start) {
      // A document opened here from Files or Documents, by its address: only its name and its length go to the page.
      const source = params.from && (await isFeatureOn("listen-doc", user)) ? await loadSource(await createClient(), user.id, params.from).catch(() => null) : null;
      return (
        <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
          <AudioStage rate={start.rate} initialList={start.list} initialId={readRequestedId(params.record)} from={source ? { key: String(params.from), title: source.title, chars: source.text.length, cut: source.cut } : null} />
        </div>
      );
    }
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
