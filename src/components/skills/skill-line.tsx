"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ListChecks, X } from "lucide-react";
import type { SkillUsed } from "@/lib/skills/use";

/** «Με μία γραμμή ποια χρησιμοποίησε» (the owner's «29. SKILLS», part 4): under an answer that followed one. */
export function SkillLine({ skill }: { skill: SkillUsed | null | undefined }) {
  const t = useTranslations("dashboard.skills");
  if (!skill) return null;
  return (
    <p data-testid="skill-used" className="mt-1 flex items-center gap-1.5 text-[12px] text-muted">
      <ListChecks className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <Link href={`/dashboard/skills?record=${encodeURIComponent(skill.id)}`} className="inline-flex min-h-[44px] items-center underline-offset-4 hover:text-foreground hover:underline">{t("stage.used", { name: skill.name })}</Link>
    </p>
  );
}

const KEY = "ionexa.skills.no";
/** The third conversation that asks for the same work: an offer, said once. «Όχι» is remembered on this device for a month. */
export function SkillOffer({ conversationId }: { conversationId: string }) {
  const t = useTranslations("dashboard.skills"), [gone, setGone] = useState(true);
  useEffect(() => { try { setGone(Date.now() - Number(localStorage.getItem(KEY) ?? 0) < 30 * 86_400_000); } catch { setGone(false); } }, []);
  if (gone) return null;
  return (
    <div data-testid="skill-offer" className="surface-tight mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-foreground">
      <span className="min-w-0 flex-1">{t("stage.offer")}</span>
      <Link href={`/dashboard/skills?talk=${encodeURIComponent(conversationId)}`} data-testid="skill-offer-yes" className="inline-flex min-h-[44px] items-center rounded-item bg-panel-hover px-3">{t("stage.offerYes")}</Link>
      <button type="button" onClick={() => { setGone(true); try { localStorage.setItem(KEY, String(Date.now())); } catch { /* asked again next time */ } }} aria-label={t("stage.offerNo")} data-testid="skill-offer-no" className="flex h-11 w-11 items-center justify-center rounded-item text-muted hover:text-foreground"><X className="h-4 w-4" aria-hidden="true" /></button>
    </div>
  );
}
