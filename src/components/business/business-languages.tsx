"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Printer } from "lucide-react";
import { INPUT } from "@/components/business/business-parts";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useCostEstimate } from "@/components/credits/use-cost-estimate";
import { useCredits } from "@/components/credits/credits-context";
import { useToast } from "@/components/toast/toast-context";
import { CARD_LANGUAGES, MOST_LANGUAGES, missingIn, phrasesOf, spoken, type Others } from "@/lib/business/other-languages";
import { menuChars } from "@/lib/business/menu-words";
import { cleanProfile, type Profile } from "@/lib/business/profile";

/**
 * «ΣΕ ΑΛΛΕΣ ΓΛΩΣΣΕΣ» (docs/MASTER.md, Part 18 §5.7): the languages of a business, what is still without a
 * translation in them and what it costs, each phrase beside its translation to be corrected, and the
 * price list in all of them as a document to print. The card shows each visitor their own.
 */
export function BusinessLanguages({ profile: p, onChange, onFail, save }: { profile: Profile; onChange: (other: Others) => void; onFail: (code: unknown) => void; /** Before the sign is made: it is made of what is stored. */ save: () => Promise<void> }) {
  const t = useTranslations("business.languages"), locale = useLocale(), router = useRouter(), { addToast } = useToast(), { reportUsage } = useCredits();
  const [busy, setBusy] = useState<"translate" | "sign" | null>(null);
  const clean = cleanProfile(p), own = spoken(clean, locale), chosen = CARD_LANGUAGES.filter((l) => l !== own && p.other[l]), names = new Intl.DisplayNames([locale], { type: "language" });
  const missing = new Set(chosen.flatMap((l) => missingIn(clean, l))).size, all = phrasesOf(clean);
  const credits = useCostEstimate("documentTranslate", { inputChars: menuChars(clean, chosen), model: "claude-sonnet-4-6" }).credits;
  const put = (language: string, phrase: string, to: string) => onChange({ ...p.other, [language]: { ...p.other[language], [phrase]: to } });
  function toggle(language: string) {
    const next = { ...p.other };
    if (next[language]) delete next[language];
    else next[language] = {};
    onChange(next);
  }
  async function translate() {
    setBusy("translate");
    const d = await fetch("/api/business/translate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ profile: clean, languages: chosen }) }).then((r) => r.json()).catch(() => null);
    setBusy(null);
    if (d?.creditsCharged !== undefined) void reportUsage(d);
    if (!d?.ok) return onFail(d?.code);
    const got = d.other as Others, next = { ...p.other };
    for (const [l, g] of Object.entries(got)) next[l] = { ...next[l], ...g };
    onChange(next);
    addToast(t("done"), "success");
  }
  async function sign() {
    setBusy("sign");
    await save();
    const d = await fetch("/api/business/sign", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: t("signTitle", { name: clean.name || "Ionexa" }), locale }) }).then((r) => r.json()).catch(() => null);
    setBusy(null);
    if (!d?.ok) return onFail(d?.code);
    router.push(`/dashboard/documents?record=${d.id}`);
  }
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {CARD_LANGUAGES.filter((l) => l !== own).map((l) => (
          <label key={l} data-testid={`business-language-${l}`} className="inline-flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-item bg-panel px-3.5 text-sm text-foreground has-[:disabled]:opacity-40">
            <input type="checkbox" checked={Boolean(p.other[l])} disabled={busy !== null || (!p.other[l] && chosen.length >= MOST_LANGUAGES)} onChange={() => toggle(l)} className="h-4 w-4 accent-foreground" />
            {names.of(l)}
          </label>
        ))}
      </div>
      {chosen.length > 0 && all.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="status" data-testid="business-languages-state" className="text-[13px] text-muted">{missing > 0 ? t("missing", { count: missing }) : t("whole")}</p>
          {missing > 0 && <button type="button" data-testid="business-translate" disabled={busy !== null} onClick={() => void translate()} className="btn-outline disabled:opacity-40">{busy === "translate" && <ThinkingIndicator size="sm" />}{t("translate", { credits: credits ?? 0 })}</button>}
        </div>
      )}
      {chosen.map((l) => Object.keys(p.other[l]).length > 0 && (
        <details key={l} data-testid={`business-words-${l}`} className="rounded-card bg-panel px-4">
          <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-semibold text-foreground">{names.of(l)}</summary>
          <ul className="grid gap-3 pb-4">
            {all.map((s) => (
              <li key={s} className="grid gap-1 sm:grid-cols-2 sm:items-center sm:gap-3">
                <span className="break-words text-[13px] text-muted">{s}</span>
                <textarea rows={s.length > 60 ? 3 : 1} dir="auto" lang={l} value={p.other[l][s] ?? ""} maxLength={900} aria-label={t("wordsOf", { phrase: s, language: names.of(l) ?? l })} onChange={(e) => put(l, s, e.target.value)} className={`${INPUT} resize-y bg-panel-hover py-2.5`} />
              </li>
            ))}
          </ul>
        </details>
      ))}
      {p.products.length > 0 && <button type="button" data-testid="business-sign" disabled={busy !== null} onClick={() => void sign()} className="btn-quiet justify-self-start disabled:opacity-40">{busy === "sign" ? <ThinkingIndicator size="sm" /> : <Printer className="h-4 w-4" aria-hidden="true" />}{t("sign")}</button>}
    </>
  );
}
