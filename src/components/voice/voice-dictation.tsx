"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Mic, Square } from "lucide-react";
import { useToast } from "@/components/toast/toast-context";
import { useCredits } from "@/components/credits/credits-context";
import { useDictation } from "@/components/voice/use-dictation";
import { useVoiceAvailability } from "@/components/voice/voice-availability";
import { useVoiceErrorText } from "@/components/voice/use-voice-error-text";
import { contextOf } from "@/lib/voice/dictation";

/**
 * THE MICROPHONE OF EVERY FIELD, WRITING WHILE THE PERSON TALKS (docs/MASTER.md 13.1, the switch
 * "chat-stage"; components/voice/voice-input.tsx is the one before it). Press: it listens, and the
 * button says so. Each sentence appears in the field as it ends. Press again: it stops, and the
 * text stays there to be read and changed. It is never sent by it.
 *
 * Nothing covers the page: what is being written is the thing to look at. The browser's own
 * question comes after a sentence that says what happens to the sound, the first time only.
 */
export type DictationHandle = { finish: () => Promise<void> };

export const VoiceDictation = forwardRef<DictationHandle, { onText: (text: string) => void; /** What is in the field now. */ field: () => string; disabled?: boolean; /** Listening, or still writing what it heard. */ onBusy?: (busy: boolean) => void }>(function VoiceDictation({ onText, field, disabled, onBusy }, ref) {
  const t = useTranslations("voice"), locale = useLocale();
  const { addToast } = useToast(), { reportUsage } = useCredits(), availability = useVoiceAvailability(), say = useVoiceErrorText();
  const [asking, setAsking] = useState(false), agreed = useRef(false);
  const mic = useDictation({
    onText,
    onProblem: (problem) => addToast(problem === "denied" ? t("dictate.denied") : t(problem === "unsupported" ? "errors.unsupported" : "errors.failed"), "error"),
    write: async (audio, seconds) => {
      const form = new FormData();
      form.append("audio", audio, "piece"); form.append("seconds", String(seconds)); form.append("locale", locale); form.append("before", contextOf(field()));
      const response = await fetch("/api/voice/transcribe?piece=1", { method: "POST", body: form }).catch(() => null);
      const body = response ? await response.json().catch(() => null) : null;
      if (body?.ok) { if (body.usage) void reportUsage(body); return String(body.text ?? "").trim() || null; }
      // A breath taken for a word is not a fault, and the microphone stays open.
      if (body?.code === "empty") return null;
      addToast(body ? say(body) : t("errors.failed"), "error");
      throw new Error("said");
    },
  });
  const busy = mic.on || mic.writing;
  useImperativeHandle(ref, () => ({ finish: mic.finish }), [mic.finish]);
  const tell = useRef(onBusy);
  tell.current = onBusy;
  useEffect(() => { tell.current?.(busy); }, [busy]);
  if (!availability.transcribeAvailable || !availability.hasMinutes) return null;

  const press = () => {
    if (mic.on) { mic.stop(); availability.refresh(); return; }
    if (agreed.current) return void mic.start();
    setAsking(true);
  };
  return (
    <>
      <button
        type="button"
        onClick={press}
        disabled={disabled && !mic.on}
        aria-pressed={mic.on}
        aria-label={mic.on ? t("stopListening") : t("startListening")}
        title={t("costPerMinute", { credits: availability.creditsPerMinute.transcribe })}
        data-testid="dictation"
        data-state={mic.on ? "listening" : mic.writing ? "writing" : "off"}
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-item transition-colors duration-150 disabled:opacity-40 ${mic.on ? "bg-foreground/20 text-foreground" : "text-muted hover:bg-panel-hover hover:text-foreground"}`}
      >
        {mic.on ? <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" /> : <Mic className="h-4 w-4" aria-hidden="true" />}
      </button>
      {busy && (
        <span role="status" data-testid="dictation-status" className="inline-flex min-w-0 items-center gap-2 px-1 text-xs text-muted">
          <span aria-hidden="true" className="flex h-4 items-center gap-0.5">
            {[0.5, 1, 0.7].map((k, i) => <i key={i} className="w-0.5 rounded-full bg-foreground transition-[height] duration-100" style={{ height: `${Math.round(3 + (mic.on ? mic.level : 0) * k * 13)}px` }} />)}
          </span>
          <span className="truncate max-sm:hidden">{mic.on ? t("dictate.listening") : t("dictate.writing")}</span>
          <span className="truncate sm:hidden">{mic.on ? t("dictate.short") : t("dictate.writing")}</span>
        </span>
      )}
      {asking && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center px-4">
          <div className="fixed inset-0 bg-background/60 backdrop-blur-sm" onClick={() => setAsking(false)} aria-hidden="true" />
          <div role="dialog" aria-modal="true" aria-label={t("permission.title")} onKeyDown={(e) => { if (e.key === "Escape") setAsking(false); }} className="surface relative w-full max-w-sm">
            <p className="text-sm font-semibold text-foreground">{t("permission.title")}</p>
            <ul className="mt-3 list-disc space-y-2 ps-4 text-[13px] leading-relaxed text-muted">
              <li>{t("dictate.writes")}</li>
              <li>{t("permission.notStored")}</li>
              <li>{t("dictate.cost", { credits: availability.creditsPerMinute.transcribe })}</li>
            </ul>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" autoFocus data-testid="dictation-allow" onClick={() => { agreed.current = true; setAsking(false); void mic.start(); }} className="min-h-[44px] rounded-item bg-button px-4 text-xs font-semibold text-button-ink transition-opacity hover:opacity-90">{t("permission.allow")}</button>
              <button type="button" onClick={() => setAsking(false)} className="min-h-[44px] rounded-item bg-panel-hover px-4 text-xs text-foreground transition-opacity hover:opacity-80">{t("permission.cancel")}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
});
