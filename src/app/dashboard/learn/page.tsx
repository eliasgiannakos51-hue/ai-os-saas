import { pageTitle } from "@/lib/page-title";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/auth/current-user";
import { ComingSoonShell } from "@/components/tools/coming-soon-shell";
import { LearnShell } from "@/components/learn/learn-shell";
import { isFeatureOn } from "@/lib/flags/flags";

export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("dashboard.tools.names.learn");
}

/**
 * LEARN (2026-12-20): a lesson, a test, flashcards or a study plan, graded
 * on the device (components/learn/learn-shell.tsx). Behind the switch
 * "learn-tool"; anyone it is not open to gets the Coming Soon screen, and
 * the All tools tile follows the same switch (src/lib/nav/all-tools.ts).
 */
export default async function LearnPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (await isFeatureOn("learn-tool", user)) {
    return (
      <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
        <LearnShell />
      </div>
    );
  }
  const t = await getTranslations();
  return (
    <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
      <ComingSoonShell
        toolKey="learn"
        name={t("dashboard.tools.names.learn")}
        examples={[t("dashboard.comingSoon.examples.learn.a"), t("dashboard.comingSoon.examples.learn.b"), t("dashboard.comingSoon.examples.learn.c")]}
      />
    </div>
  );
}
