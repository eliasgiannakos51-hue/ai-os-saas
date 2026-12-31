"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Check, Volume2 } from "lucide-react";
import { CoreView } from "@/components/assistant/core-view";
import { Card, Chip, Page } from "@/components/assistant/jarvis-ui";
import { useWords } from "@/components/assistant/words";
import type { Brain } from "@/components/assistant/use-brain";
import { cleanAssistantName } from "@/lib/assistant/decide";
import { ACCENTS, CALL_ME_MAX, CORES, PITCH, RATE, STYLES, TALK_LANGS, cleanCallMe, type AssistantPrefs } from "@/lib/assistant/prefs";
import { PALETTES } from "@/lib/assistant/theme";
import { BIG_TEAM, TEAM_LIMITS } from "@/lib/assistant/team";
import { ASSISTANT_TIERS, MAKER_TIER, makerVisible } from "@/lib/assistant/tiers";

/** Every language by its own name, so a person finds theirs. */
const LANG_NAMES: Record<(typeof TALK_LANGS)[number], string> = { el: "Ελληνικά", en: "English", de: "Deutsch", fr: "Français", es: "Español", it: "Italiano", pt: "Português", nl: "Nederlands", tr: "Türkçe", ar: "العربية", ja: "日本語", zh: "中文" };

function Row({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <div className="space-y-2"><p className="text-sm font-medium">{label}</p>{children}{hint && <p className="jv-soft text-xs">{hint}</p>}</div>;
}

/** YOUR OWN ASSISTANT: its name, look, voice and manner, and what each package adds. */
export function JarvisSettings({ brain }: { brain: Brain }) {
  const t = useTranslations("dashboard.assistant");
  const say = useWords();
  const names = useTranslations("dashboard.tools.names");
  const { prefs } = brain;
  const [name, setName] = useState(brain.name);
  const [callMe, setCallMe] = useState(prefs.callMe);
  const [note, setNote] = useState<string | null>(null);
  const save = async (next: Partial<AssistantPrefs>, newName?: string) => {
    const ok = await brain.savePrefs(next, newName);
    setNote(ok ? (newName ? t("nameSaved", { name: newName }) : t("set.saved")) : t("set.notSaved"));
  };
  const saveNames = () => {
    const clean = cleanAssistantName(name);
    if (!clean) return setNote(t("nameBad"));
    void save({ callMe: cleanCallMe(callMe) }, clean);
  };
  const manner = { butler: t("set.manner.butler"), friendly: t("set.manner.friendly"), brief: t("set.manner.brief"), expert: t("set.manner.expert") };
  const tierName = { basic: t("hud.tierBasic"), premium: t("hud.tierPremium"), ultimate: t("hud.tierUltimate") };
  return (
    <Page title={t("set.title")} aside={<p className="jv-main text-sm" role="status" data-testid="assistant-settings-note">{note}</p>}>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]" data-testid="assistant-settings-page">
        <Card className="space-y-6">
          <form onSubmit={(e) => { e.preventDefault(); saveNames(); }} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]" data-testid="assistant-name-form">
            <Row label={t("nameLabel")}><input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} placeholder={t("namePlaceholder")} aria-label={t("nameLabel")} data-testid="assistant-name" className="jv-field min-h-[46px] w-full px-3 text-[15px]" /></Row>
            <Row label={t("set.callMe")}><input value={callMe} maxLength={CALL_ME_MAX} onChange={(e) => setCallMe(e.target.value)} aria-label={t("set.callMe")} data-testid="assistant-callme" className="jv-field min-h-[46px] w-full px-3 text-[15px]" /></Row>
            <button type="submit" className="jv-go min-h-[46px] rounded-item px-5 text-sm" data-testid="assistant-name-save">{t("nameSave")}</button>
          </form>
          <Row label={t("set.color")}>
            <div className="flex flex-wrap gap-2">
              {ACCENTS.map((a) => <button key={a} type="button" onClick={() => void save({ accent: a })} aria-label={say.accent[a]} title={say.accent[a]} aria-pressed={prefs.accent === a} data-testid={`assistant-accent-${a}`} className="jv-press flex h-12 w-12 items-center justify-center rounded-full"><span className="flex h-9 w-9 items-center justify-center rounded-full" style={{ backgroundColor: PALETTES[a].main, color: PALETTES[a].ink }}>{prefs.accent === a && <Check className="h-4 w-4" aria-hidden="true" />}</span></button>)}
            </div>
          </Row>
          <Row label={t("set.core")}><div className="flex flex-wrap gap-2">{CORES.map((c) => <Chip key={c} active={prefs.core === c} onClick={() => void save({ core: c })} testid={`assistant-shape-${c}`}>{say.shape[c]}</Chip>)}</div></Row>
          <Row label={t("set.style")}><div className="flex flex-wrap gap-2">{STYLES.map((s) => <Chip key={s} active={prefs.style === s} onClick={() => void save({ style: s })} testid={`assistant-style-${s}`}>{manner[s]}</Chip>)}</div></Row>
          <div className="grid gap-5 sm:grid-cols-3">
            <Row label={t("set.lang")}>
              <select value={prefs.lang} onChange={(e) => void save({ lang: e.target.value as AssistantPrefs["lang"] })} aria-label={t("set.lang")} data-testid="assistant-lang" className="jv-field min-h-[46px] w-full px-3 text-[15px]">
                <option value="auto">{t("set.auto")}</option>{TALK_LANGS.map((l) => <option key={l} value={l}>{LANG_NAMES[l]}</option>)}
              </select>
            </Row>
            {([["rate", t("set.rate"), RATE], ["pitch", t("set.pitch"), PITCH]] as const).map(([key, label, range]) => (
              <Row key={key} label={`${label} ${prefs[key].toFixed(2)}`}><input type="range" min={range.min} max={range.max} step={0.05} defaultValue={prefs[key]} aria-label={label} onPointerUp={(e) => void save({ [key]: Number(e.currentTarget.value) })} onKeyUp={(e) => void save({ [key]: Number(e.currentTarget.value) })} className="jv-main h-11 w-full accent-current" /></Row>
            ))}
          </div>
          <div className="grid gap-5 sm:grid-cols-3">
            {([["handsFree", t("set.handsFree"), t("set.handsFreeWhy"), "assistant-handsfree"], ["interrupt", t("set.interrupt"), t("set.interruptWhy"), "assistant-interrupt"], ["suggests", t("set.suggests"), t("set.suggestsWhy"), "assistant-suggests"]] as const).map(([key, label, why, testid]) => (
              <Row key={key} label={label} hint={why}>
                <button type="button" role="switch" aria-checked={prefs[key]} aria-label={label} onClick={() => void save({ [key]: !prefs[key] })} data-testid={testid} className="flex h-11 w-16 items-center"><span className={`flex h-7 w-12 items-center rounded-full px-1 ${prefs[key] ? "jv-go justify-end" : "jv-raised justify-start"}`}><span className="h-5 w-5 rounded-full bg-current" /></span></button>
              </Row>
            ))}
          </div>
        </Card>
        <Card className="flex flex-col items-center gap-4 text-center lg:self-start">
          <div className="relative h-[230px] w-full"><CoreView drive={brain.drive} phase={brain.phase} prefs={prefs} still /></div>
          <p className="text-lg font-semibold">{brain.name}</p>
          <button type="button" onClick={() => void brain.hear()} data-testid="assistant-hear" className="jv-raised jv-press inline-flex min-h-[44px] items-center gap-2 rounded-item px-5 text-sm"><Volume2 className="h-4 w-4" aria-hidden="true" />{t("set.test")}</button>
        </Card>
      </div>
      <h2 className="pt-2 text-lg font-bold">{t("pack.title")}</h2>
      <div className="grid gap-4 md:grid-cols-3" data-testid="assistant-packages">
        {ASSISTANT_TIERS.map((tier) => {
          const mine = tier === brain.tier, limits = TEAM_LIMITS[tier];
          return (
            <article key={tier} className={`jv-card p-5 ${mine ? "jv-on" : ""}`} data-testid={`assistant-package-${tier}`} data-mine={mine}>
              <header className="mb-3 flex items-center justify-between"><h3 className="text-lg font-bold">{tierName[tier]}</h3>{mine && <span className="jv-go rounded-full px-3 py-1 text-xs">{t("pack.yours")}</span>}</header>
              <ul className="space-y-2.5 text-sm">
                {[t("pack.agents", { count: limits.agents }), ...(tier === "ultimate" ? [t("pack.big", { count: BIG_TEAM.agents })] : []), t("pack.searches", { count: limits.searches }), limits.model.includes("haiku") ? t("pack.fast") : t("pack.strong"), t("pack.makes", { list: Object.keys(MAKER_TIER).filter((k) => makerVisible(k, tier)).map((k) => names(k)).join(", ") })].map((x) => <li key={x} className="flex gap-2.5"><Check className="jv-main mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{x}</li>)}
              </ul>
            </article>
          );
        })}
      </div>
      <Link href="/pricing" className="jv-main inline-block text-sm underline-offset-4 hover:underline">{t("pack.change")}</Link>
    </Page>
  );
}
