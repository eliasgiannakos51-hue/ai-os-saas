"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Snail, Volume2 } from "lucide-react";
import { MAX_WORD_BUTTONS, SLOW_RATE, speakableWords, voiceFor } from "@/lib/translate/speak";

const BUTTON = "inline-flex min-h-[44px] items-center gap-1.5 rounded-item bg-panel px-3 text-xs text-foreground hover:bg-panel-hover";

/** Hear a translation, slowly, or word by word, with the device's own voice (lib/translate/speak.ts). */
export function Pronounce({ text, lang }: { text: string; lang: string }) {
  const t = useTranslations("dashboard.translateTool.speak");
  const [voice, setVoice] = useState<SpeechSynthesisVoice | null | undefined>(undefined);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setVoice(null);
      return;
    }
    // Chrome fills the list a moment after the page loads: an empty list is "not yet", and only
    // after it arrives, or 1.5 s of nothing, does the page say the device has no voice.
    const pick = () => {
      const voices = window.speechSynthesis.getVoices();
      if (voices.length) setVoice(voiceFor(voices, lang));
    };
    pick();
    const none = window.setTimeout(() => setVoice((v) => (v === undefined ? voiceFor(window.speechSynthesis.getVoices(), lang) : v)), 1500);
    window.speechSynthesis.addEventListener("voiceschanged", pick);
    return () => {
      window.clearTimeout(none);
      window.speechSynthesis.removeEventListener("voiceschanged", pick);
    };
  }, [lang]);

  function say(what: string, rate = 1) {
    if (!voice) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(what);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = rate;
    window.speechSynthesis.speak(u);
  }

  if (voice === undefined) return null;
  if (voice === null) return <p className="text-[11px] text-muted" data-testid="translate-speak-none">{t("noVoice")}</p>;
  const words = speakableWords(text, lang);
  return (
    <div className="space-y-1.5" data-testid="translate-speak">
      <div className="flex flex-wrap gap-1">
        <button type="button" onClick={() => say(text)} className={BUTTON} data-testid="translate-speak-play">
          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
          {t("listen")}
        </button>
        <button type="button" onClick={() => say(text, SLOW_RATE)} className={BUTTON} data-testid="translate-speak-slow">
          <Snail className="h-3.5 w-3.5" aria-hidden="true" />
          {t("slow")}
        </button>
      </div>
      {words.length > 1 && words.length <= MAX_WORD_BUTTONS ? (
        <div className="flex flex-wrap gap-1" dir="auto" aria-label={t("words")}>
          {words.map((w, i) => (
            <button key={i} type="button" onClick={() => say(w, SLOW_RATE)} className="min-h-[44px] rounded-item bg-panel px-2 text-xs text-foreground hover:bg-panel-hover" data-testid="translate-speak-word">
              {w}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
