"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";

/** Somebody holds a link into a team (docs/QUEUE.md TM46.1): who asks them in, what they will see and what stays theirs, and one press. Nothing happens before it. */
export function TeamJoin({ token, name }: { token: string; name: string }) {
  const t = useTranslations("teamSpace"), router = useRouter(), [busy, setBusy] = useState(false), [said, setSaid] = useState<string | null>(null);
  async function join() {
    setBusy(true); setSaid(null);
    const d = await fetch("/api/team/join", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) }).then((r) => r.json()).catch(() => null);
    if (d?.ok || d?.code === "already") { router.replace("/dashboard/team"); return router.refresh(); }
    setBusy(false);
    setSaid(d?.code === "gone" ? t("linkGone") : d?.code === "no_seat" ? t("noSeat") : d?.code === "elsewhere" ? t("elsewhere") : d?.code === "yours" ? t("yours") : t("failed"));
  }
  return (
    <section data-testid="team-join" className="surface mb-6">
      <h2 dir="auto" className="text-base font-semibold text-foreground">{t("joinTitle", { name })}</h2>
      <p className="mt-1 text-sm text-body">{t("joinWhy")}</p>
      <button type="button" disabled={busy} onClick={() => void join()} data-testid="team-join-yes" className="btn-outline mt-4">{busy && <ThinkingIndicator size="sm" />}{t("join")}</button>
      {said && <p role="alert" data-testid="team-join-said" className="mt-3 text-sm text-body">{said}</p>}
    </section>
  );
}
