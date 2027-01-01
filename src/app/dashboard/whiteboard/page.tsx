import { pageTitle } from "@/lib/page-title";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/auth/current-user";
import { ComingSoonShell } from "@/components/tools/coming-soon-shell";
import { WhiteboardShell } from "@/components/whiteboard/whiteboard-shell";
import { isFeatureOn } from "@/lib/flags/flags";
import { readRequestedId } from "@/lib/library/requested";

export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("dashboard.tools.names.whiteboard");
}

/**
 * WHITEBOARD (2026-12-23): a board drawn from words and edited by hand (components/whiteboard/whiteboard-shell.tsx). Behind the switch "whiteboard-tool"; anyone it is not open to gets the
 * Coming Soon screen, and the All tools tile follows the same switch
 * (src/lib/nav/all-tools.ts).
 */
export default async function WhiteboardPage(props: { searchParams: Promise<{ record?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (await isFeatureOn("whiteboard-tool", user)) {
    return (
      <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
        <WhiteboardShell openId={readRequestedId((await props.searchParams).record)} out={await isFeatureOn("board-out", user)} />
      </div>
    );
  }
  const t = await getTranslations();
  return (
    <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
      <ComingSoonShell
        toolKey="whiteboard"
        name={t("dashboard.tools.names.whiteboard")}
        examples={[t("dashboard.comingSoon.examples.whiteboard.a"), t("dashboard.comingSoon.examples.whiteboard.b"), t("dashboard.comingSoon.examples.whiteboard.c")]}
      />
    </div>
  );
}
