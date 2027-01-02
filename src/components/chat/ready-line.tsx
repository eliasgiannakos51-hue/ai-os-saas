"use client";

import { useTranslations } from "next-intl";
import { Zap } from "lucide-react";
import type { ReadyLine as Ready } from "@/lib/ready/line";

/** «Έτοιμη απάντηση» under one (docs/BUILD-SPECS.md 2.14 Ε): what it took, and a press that asks the model again, with what that takes said before it. */
export function ReadyLine({ ready, onAgain, busy }: { ready: Ready | null | undefined; /** Absent when the question above it is not there to be asked again. */ onAgain?: () => void; busy: boolean }) {
  const t = useTranslations("dashboard.chat.ready");
  if (!ready) return null;
  return (
    <div data-testid="ready-answer" className="mt-1 flex flex-wrap items-center gap-x-3 text-[12px] text-muted">
      <span className="inline-flex min-h-[44px] items-center gap-1.5"><Zap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{ready.charged > 0 ? t("said", { count: ready.charged }) : t("saidFree")}</span>
      {onAgain ? <button type="button" onClick={onAgain} disabled={busy} data-testid="ready-again" className="inline-flex min-h-[44px] items-center underline-offset-4 hover:text-foreground hover:underline disabled:opacity-50">{ready.credits > 0 ? t("again", { count: ready.credits }) : t("againFree")}</button> : null}
    </div>
  );
}
