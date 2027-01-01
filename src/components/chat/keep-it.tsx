"use client";

import { useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowUpRight, FileText, Presentation, Table2, type LucideIcon } from "lucide-react";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useToast } from "@/components/toast/toast-context";
import type { KeepAs, Kept } from "@/lib/chat/keep-block";

/**
 * «ΚΡΑΤΑ ΤΟ» under a drawing, a card or a chart (the owner's «30. CHAT…», part 4): a document,
 * a presentation or a sheet made out of it by code (api/chat/keep), at no charge. Kept once in
 * each: a second press opens what the first one made.
 */
const AS: { as: KeepAs; icon: LucideIcon }[] = [{ as: "document", icon: FileText }, { as: "slides", icon: Presentation }, { as: "sheet", icon: Table2 }];

export function KeepIt({ what }: { what: Kept }) {
  const t = useTranslations("dashboard.chat.keep"), locale = useLocale(), { addToast } = useToast();
  const [busy, setBusy] = useState<KeepAs | null>(null), [made, setMade] = useState<Partial<Record<KeepAs, string>>>({});
  const name: Record<KeepAs, string> = { document: t("document"), slides: t("slides"), sheet: t("sheet") };
  const keep = async (as: KeepAs) => {
    setBusy(as);
    const answer = await fetch("/api/chat/keep", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ as, ...what, locale }) }).then((r) => r.json()).catch(() => null);
    setBusy(null);
    if (answer?.ok && typeof answer.href === "string") setMade((was) => ({ ...was, [as]: answer.href }));
    else addToast(answer?.code === "rate_limited" ? t("tooMany") : t("failed"), "error");
  };
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-1 gap-y-1" data-testid="keep-it">
      <span className="me-1 text-xs text-muted">{t("label")}</span>
      {AS.map(({ as, icon: Icon }) => made[as] ? (
        <Link key={as} href={made[as]!} data-testid={`kept-${as}`} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-item px-2 text-[13px] text-foreground underline underline-offset-4">{t("open", { name: name[as] })}<ArrowUpRight className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden="true" /></Link>
      ) : (
        <button key={as} type="button" onClick={() => void keep(as)} disabled={busy !== null} data-testid={`keep-${as}`} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-item px-2 text-[13px] text-foreground transition-colors max-sm:px-1.5 hover:bg-panel-hover disabled:opacity-50">
          {busy === as ? <ThinkingIndicator size="sm" /> : <Icon className="h-4 w-4 text-muted max-sm:hidden" aria-hidden="true" />}{name[as]}
        </button>
      ))}
    </div>
  );
}
