"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Wand2 } from "lucide-react";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useCostEstimate } from "@/components/credits/use-cost-estimate";
import { ApiError } from "@/lib/errors/api-error";
import { useErrorText } from "@/lib/errors/use-error-text";
import { fetchWithAuthRetry } from "@/lib/fetch-with-auth-retry";
import { flaggedFindings, readFindings } from "@/lib/websites/flagged-notice";
import type { UserWebsite } from "@/types/user-website";

/**
 * A SITE THAT THE SAFETY REVIEW HELD, where it is opened: what happened in the reader's language, what was found behind one press,
 * and the same brief made again at the price on the button. The Site page had this until it moved to the shared shell
 * (components/website-builder/website-shell.tsx), which said the first line and offered nothing to do: found by
 * scripts/tests/security-open-edges.prodtest.mjs on 2027-01-02.
 *
 * NEVER THE STORED SENTENCE (lib/websites/flagged-notice.ts): rows from before 2026-10-05 promise a free regeneration in English.
 */
export function FlaggedSite({ site, onStarted }: { site: UserWebsite; /** The row is waiting again, and is to be followed. */ onStarted: () => void }) {
  const t = useTranslations("dashboard.websiteBuilder"), tCommon = useTranslations("common"), describe = useErrorText();
  const [busy, setBusy] = useState(false), [said, setSaid] = useState<string | null>(null);
  const price = useCostEstimate("websiteGenerate", { inputChars: site.description?.length ?? 0, imageCount: 0 }).credits, found = flaggedFindings(site.error_message);

  const kinds = { script: t("flaggedFound.script"), handler: t("flaggedFound.handler"), form: t("flaggedFound.form"), frame: t("flaggedFound.frame"), code: t("flaggedFound.code"), password: t("flaggedFound.password") };

  async function again() {
    setBusy(true); setSaid(null);
    try {
      const res = await fetchWithAuthRetry(`/api/websites/${site.id}/regenerate`, { method: "POST" }), data = await res.json();
      if (data?.code === "insufficient_credits") return setSaid(t("regenerateNoCredits", { needed: data.needed, available: data.available }));
      if (!res.ok || !data?.ok) return setSaid(describe(new ApiError(res.status, data)).text);
      // The same two requests as a first making: one that works, and the page asking how it goes.
      void fetch("/api/websites/generate/process", { method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true, body: JSON.stringify({ websiteId: data.websiteId, description: data.description, referenceImagePaths: data.referenceImagePaths ?? [] }) }).catch(() => undefined);
      onStarted();
    } catch {
      setSaid(tCommon("networkError"));
    } finally { setBusy(false); }
  }

  return (
    <section aria-labelledby="flagged-site" data-testid="flagged-site" className="surface max-w-xl">
      <h3 id="flagged-site" className="text-sm font-semibold text-foreground">{t("flaggedTitle")}</h3>
      <p data-testid="flagged-body" className="mt-1 text-sm text-body">{t("flaggedBody")}</p>
      {found && (
        <details className="mt-1 text-sm text-body">
          <summary className="flex min-h-[44px] cursor-pointer items-center underline underline-offset-4">{t("flaggedDetails")}</summary>
          <ul className="space-y-1">{readFindings(found).map((f, i) => <li key={i} className="break-words">{f.kind === "other" ? f.detail : <>{kinds[f.kind]}{f.detail && <>: <code dir="ltr" className="text-xs text-muted">{f.detail}</code></>}</>}</li>)}</ul>
        </details>
      )}
      {site.description ? (
        <button type="button" data-testid="flagged-again" disabled={busy} onClick={() => void again()} className="btn-outline mt-3">
          {busy ? <ThinkingIndicator size="sm" /> : <Wand2 className="h-4 w-4" aria-hidden="true" />}
          {t("regeneratePaid", { count: price })}
        </button>
      ) : <p className="mt-2 text-sm text-body">{t("regenerateNoBrief")}</p>}
      {said && <p role="alert" data-testid="flagged-said" className="mt-2 text-sm text-foreground">{said}</p>}
    </section>
  );
}
