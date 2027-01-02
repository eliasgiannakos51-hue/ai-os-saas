"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";

/** «Κάν' το δικό μου» (app/api/team/copy/route.ts): the copy opens in its own tool. */
export function TeamCopy({ id, thing = null }: { id: string; /** One thing of a common project. */ thing?: string | null }) {
  const t = useTranslations("teamSpace"), router = useRouter(), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  async function copy() {
    setBusy(true); setFailed(false);
    const d = await fetch("/api/team/copy", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, ...(thing ? { thing } : {}) }) }).then((r) => r.json()).catch(() => null);
    if (d?.ok) return router.push(String(d.href));
    setBusy(false); setFailed(true);
  }
  return (
    <div className="mt-3">
      <button type="button" disabled={busy} onClick={() => void copy()} data-testid="team-copy" className="btn-outline">{busy && <ThinkingIndicator size="sm" />}{t("copy")}</button>
      <p className="mt-1.5 text-[13px] text-muted">{failed ? t("failed") : t("copyWhy")}</p>
    </div>
  );
}
