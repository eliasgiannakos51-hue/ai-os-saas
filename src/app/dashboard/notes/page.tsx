import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/auth/current-user";
import { pageTitle } from "@/lib/page-title";
import { isFeatureOn } from "@/lib/flags/flags";
import { ComingSoonShell } from "@/components/tools/coming-soon-shell";
import { NotesShell } from "@/components/notes/notes-shell";

export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("dashboard.tools.names.notes");
}

/**
 * NOTES — the person's own notes (owner, 2026-12-03), a tile in All tools
 * (src/lib/nav/all-tools.ts) next to My stuff.
 *
 * Run: node scripts/tests/user-notes.test.mjs
 * Component: src/components/notes/notes-shell.tsx
 * Switch: user-notes (lib/flags/flags.ts)
 * Table: supabase/migrations/20261203000000_user_notes.sql
 *
 * Anyone the switch is not open to gets the Coming Soon screen the way
 * 3D and Pilot do — a tile never leads to a 404.
 */
export default async function NotesPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  if (!(await isFeatureOn("user-notes", user))) {
    const t = await getTranslations();
    return (
      <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
        <ComingSoonShell
          toolKey="notes"
          name={t("dashboard.tools.names.notes")}
          examples={[t("dashboard.comingSoon.examples.notes.a"), t("dashboard.comingSoon.examples.notes.b"), t("dashboard.comingSoon.examples.notes.c")]}
        />
      </div>
    );
  }

  // Said instead of typed (docs/QUEUE.md GO45.6): the same words as the Chat's own field, behind its switch.
  return <NotesShell voice={await isFeatureOn("chat-stage", user)} />;
}
