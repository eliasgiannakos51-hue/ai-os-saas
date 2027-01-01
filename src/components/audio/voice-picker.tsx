"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ChevronDown, Pause, Play } from "lucide-react";
import type { Voice } from "@/lib/footage/speech";

/** A voice, heard before it is taken (docs/design/approved/19-Audio.png, 18-Avatars.png): its name, a press that plays a few words of it, and the others under it. */
export type ListedVoice = Voice & { gender: string; age: string; about: string };

let asked: Promise<ListedVoice[]> | null = null;
/** The list is the same for every picker of the page, and is asked for once. */
export function useVoices(): ListedVoice[] | null {
  const [list, setList] = useState<ListedVoice[] | null>(null);
  useEffect(() => {
    let live = true;
    asked ??= fetch("/api/speech/voices").then((r) => r.json()).then((d) => (d?.ok ? (d.voices as ListedVoice[]) : [])).catch(() => { asked = null; return []; });
    void asked.then((v) => { if (live) setList(v); });
    return () => { live = false; };
  }, []);
  return list;
}

export function VoicePicker({ voices, value, onChange, disabled, label }: { voices: ListedVoice[] | null; value: Voice | null; onChange: (v: ListedVoice) => void; disabled?: boolean; label: string }) {
  const t = useTranslations("dashboard.speech");
  const locale = useLocale();
  const player = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => () => player.current?.pause(), []);
  const now = voices?.find((v) => v.id === value?.id) ?? null;
  const shown = now ?? value;
  function hear() {
    if (playing) { player.current?.pause(); setPlaying(false); return; }
    if (!shown) return;
    const a = new Audio(`/api/speech/voices/${shown.id}?lang=${locale}`);
    player.current?.pause();
    player.current = a;
    a.onended = a.onerror = () => setPlaying(false);
    setPlaying(true);
    void a.play().catch(() => setPlaying(false));
  }
  const kindOf = (v: ListedVoice) => (v.gender === "female" ? t("voices.female") : v.gender === "male" ? t("voices.male") : "");
  return (
    <div className="voice-row" data-testid="voice-row">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-tag text-xs font-medium text-foreground" aria-hidden="true">{(shown?.name ?? "·").slice(0, 1)}</span>
      <label className="relative min-w-0 flex-1">
        <span className="sr-only">{label}</span>
        <select value={shown?.id ?? ""} disabled={disabled || !voices} onChange={(e) => { const v = voices?.find((x) => x.id === e.target.value); if (v) { player.current?.pause(); setPlaying(false); onChange(v); } }} data-testid="voice-pick" className="w-full appearance-none truncate bg-transparent pe-5 text-[13px] text-foreground outline-none">
          {shown && !now && <option value={shown.id}>{shown.name}</option>}
          {(voices ?? []).map((v) => <option key={v.id} value={v.id}>{[v.name, kindOf(v)].filter(Boolean).join(" · ")}</option>)}
        </select>
        <ChevronDown className="pointer-events-none absolute end-0 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" aria-hidden="true" />
      </label>
      <button type="button" onClick={hear} disabled={!shown} aria-label={playing ? t("pause") : t("voices.hear", { name: shown?.name ?? "" })} data-testid="voice-hear" className="footage-press">
        {playing ? <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" /> : <Play className="h-3.5 w-3.5 fill-current rtl:-scale-x-100" aria-hidden="true" />}
      </button>
    </div>
  );
}
