"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Square, Volume2 } from "lucide-react";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useToast } from "@/components/toast/toast-context";
import { useCredits } from "@/components/credits/credits-context";
import { useReading } from "@/components/voice/read-aloud";
import { useVoiceErrorText } from "@/components/voice/use-voice-error-text";
import { keepReading, readReading, type Reading } from "@/lib/voice/reading";
import { PLAYBACK_RATES, VOICES, type VoiceKey } from "@/lib/voice/voice-config";

/**
 * THE VOICE THAT READS, AND HOW FAST (docs/MASTER.md 13.3: «διαλέγει … με δείγμα για καθεμία, και
 * ταχύτητα ομιλίας»). Ready-made voices only. A sample is one short sentence said by the voice
 * itself and costs what such a sentence costs, which is why it is a button and not a hover.
 */
export function ReadingVoice({ credits }: { credits: number }) {
  const t = useTranslations("voice"), { addToast } = useToast(), { refresh } = useCredits(), say = useVoiceErrorText();
  const [kept, setKept] = useState<Reading | null>(null), [playing, setPlaying] = useState<VoiceKey | null>(null);
  const voice = useReading((body) => addToast(body ? say(body as Parameters<typeof say>[0]) : t("errors.failed"), "error"), refresh);
  useEffect(() => setKept(readReading()), []);
  if (!kept) return null;
  const names: Record<VoiceKey, string> = { neutral: t("voices.neutral"), warm: t("voices.warm"), deep: t("voices.deep"), bright: t("voices.bright") };
  const choose = (next: Reading) => { setKept(next); keepReading(next); };
  const hear = (key: VoiceKey) => {
    if (voice.state !== "off" && playing === key) return voice.stop();
    setPlaying(key);
    void voice.read([t("reading.sample")], key, kept.rate);
  };
  return (
    <div className="space-y-2" data-testid="reading-voice">
      <p className="text-sm text-foreground" id="reading-voice-title">{t("reading.title")}</p>
      <div role="radiogroup" aria-labelledby="reading-voice-title" className="grid gap-2 sm:grid-cols-2">
        {VOICES.map(({ key }) => {
          const on = kept.voice === key, name = names[key], now = voice.state !== "off" && playing === key;
          return (
            <div key={key} className={`flex items-center rounded-item ${on ? "bg-panel-hover" : "bg-input"}`}>
              <button type="button" role="radio" aria-checked={on} onClick={() => choose({ ...kept, voice: key })} data-testid={`reading-voice-${key}`} className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 px-3 text-start text-[13px] text-foreground">
                <span aria-hidden="true" className={`h-3 w-3 shrink-0 rounded-full border ${on ? "border-foreground bg-foreground" : "border-border"}`} />{name}
              </button>
              <button type="button" onClick={() => hear(key)} aria-label={now ? t("reading.stop") : t("reading.hear", { name })} data-testid={`reading-hear-${key}`} className="flex h-11 items-center gap-1.5 rounded-item px-3 text-[11px] tabular-nums text-muted transition-colors hover:text-foreground">
                {now ? (voice.state === "fetching" ? <ThinkingIndicator size="sm" /> : <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />) : <Volume2 className="h-4 w-4" aria-hidden="true" />}{!now && <span aria-hidden="true">{t("reading.price", { credits })}</span>}
              </button>
            </div>
          );
        })}
      </div>
      <label className="flex min-h-[44px] items-center gap-3 text-[13px] text-foreground">{t("speed")}
        <select value={kept.rate} onChange={(e) => choose({ ...kept, rate: Number(e.target.value) as Reading["rate"] })} data-testid="reading-rate" className="min-h-[44px] rounded-item bg-input px-2 text-foreground">{PLAYBACK_RATES.map((r) => <option key={r} value={r}>{r}×</option>)}</select>
      </label>
      <p className="text-[11px] leading-relaxed text-muted">{t("reading.hint")}</p>
    </div>
  );
}
