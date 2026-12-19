"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Download, Flag, Scissors, Trash2 } from "lucide-react";
import { FILTERS, FILTER_CSS, MAX_CLIPS, clampClip, editFromWords, formatTime, type Clip, type ClipFilter } from "@/lib/editing/clips";
import { recordClip } from "@/lib/editing/record";

export type ClipEditorHandle = { applyWords: (text: string) => "done" | "unknown" };
type Made = { url: string; name: string };

/**
 * THE PERSON'S VIDEO, CUT INTO CLIPS ON THE DEVICE (2026-12-19;
 * lib/editing/clips.ts and lib/editing/record.ts). Mark a start and an
 * end while it plays, or say it in the field («0:30-1:10», «4 κομμάτια»,
 * «ανά 60 δευτερόλεπτα», «κάθετο για Shorts», «ασπρόμαυρο»,
 * «λεζάντα: …»). Each clip is recorded again with the look, the 9:16
 * cut and the caption, and downloaded. Nothing is uploaded.
 */
export const ClipEditor = forwardRef<ClipEditorHandle, { file: File; onSay: (text: string) => void }>(function ClipEditor({ file, onSay }, ref) {
  const t = useTranslations("dashboard.editing.clips");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [src, setSrc] = useState("");
  const [duration, setDuration] = useState(0);
  const [mark, setMark] = useState<number | null>(null);
  const [clips, setClips] = useState<Clip[]>([]);
  const [vertical, setVertical] = useState(false);
  const [filter, setFilter] = useState<ClipFilter>("none");
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const [progress, setProgress] = useState(0);
  const [made, setMade] = useState<Record<number, Made>>({});
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    setClips([]);
    setMade({});
    return () => URL.revokeObjectURL(url);
  }, [file]);
  useEffect(() => () => Object.values(made).forEach((m) => URL.revokeObjectURL(m.url)), [made]);

  const add = (list: Clip[]) => {
    setClips((current) => [...current, ...list].slice(0, MAX_CLIPS));
    setMade({});
  };

  function markHere() {
    const now = videoRef.current?.currentTime ?? 0;
    if (mark === null) {
      setMark(now);
      onSay(t("markedStart", { at: formatTime(now) }));
      return;
    }
    const clip = clampClip({ start: mark, end: now }, duration);
    setMark(null);
    if (!clip) return onSay(t("tooShort"));
    add([clip]);
    onSay(t("added", { from: formatTime(clip.start), to: formatTime(clip.end) }));
  }

  useImperativeHandle(ref, () => ({
    applyWords(text: string) {
      const edit = editFromWords(text, duration);
      if (!edit) return "unknown";
      if (edit.kind === "cut") add([edit.clip]);
      else if (edit.kind === "parts") add(edit.clips);
      else if (edit.kind === "vertical") setVertical(edit.on);
      else if (edit.kind === "filter") setFilter(edit.filter);
      else setCaption(edit.text);
      setMade({});
      return "done";
    },
  }));

  async function make(index: number) {
    const clip = clips[index];
    if (!clip || busy !== null) return;
    setBusy(index);
    setProgress(0);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const out = await recordClip(src, clip, { vertical, filter, caption }, setProgress, controller.signal);
      const base = file.name.replace(/\.[^.]+$/, "") || "video";
      setMade((m) => ({ ...m, [index]: { url: URL.createObjectURL(out.blob), name: `${base}-${index + 1}${vertical ? "-9x16" : ""}.${out.ext}` } }));
      onSay(t("made", { n: index + 1, format: out.ext.toUpperCase() }));
    } catch (err) {
      onSay(controller.signal.aborted ? t("stopped") : (err as Error).message === "no_recorder" ? t("unsupported") : t("failed"));
    } finally {
      setBusy(null);
      abortRef.current = null;
    }
  }

  const filterName: Record<ClipFilter, string> = { none: t("filter.none"), bw: t("filter.bw"), vivid: t("filter.vivid"), bright: t("filter.bright"), warm: t("filter.warm"), cool: t("filter.cool") };
  const chip = "chip-link min-h-[44px] gap-1.5 text-xs disabled:opacity-50";

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 lg:flex-row" data-testid="clip-editor">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
        <video
          ref={videoRef}
          src={src}
          controls
          playsInline
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
          className="max-h-[55vh] w-full rounded-item bg-panel-hover"
          style={{ filter: FILTER_CSS[filter] }}
          data-testid="clip-video"
        />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={markHere} className={chip} data-testid="clip-mark">
            {mark === null ? <Flag className="h-3.5 w-3.5" aria-hidden="true" /> : <Scissors className="h-3.5 w-3.5" aria-hidden="true" />}
            {mark === null ? t("markStart") : t("markEnd", { from: formatTime(mark) })}
          </button>
          <span className="text-xs text-muted">{t("length", { length: formatTime(duration) })}</span>
        </div>
        <p className="text-[11px] text-muted">{t("how")}</p>
      </div>
      <div className="w-full shrink-0 space-y-4 overflow-y-auto lg:w-72">
        <section className="space-y-2">
          <p className="text-xs font-semibold text-foreground">{t("look")}</p>
          <label className="flex min-h-[44px] items-center gap-2 text-xs text-foreground">
            <input type="checkbox" checked={vertical} onChange={(e) => { setVertical(e.target.checked); setMade({}); }} data-testid="clip-vertical" className="accent-foreground" />
            {t("vertical")}
          </label>
          <div className="flex flex-wrap gap-1">
            {FILTERS.map((f) => (
              <button key={f} type="button" aria-pressed={filter === f} onClick={() => { setFilter(f); setMade({}); }} className={`${chip} ${filter === f ? "ring-1 ring-foreground" : ""}`}>
                {filterName[f]}
              </button>
            ))}
          </div>
          <label className="block text-xs text-muted">
            {t("caption")}
            <input value={caption} maxLength={120} onChange={(e) => { setCaption(e.target.value); setMade({}); }} className="input mt-1 min-h-[44px] w-full" data-testid="clip-caption" />
          </label>
        </section>
        <section className="space-y-2">
          <p className="text-xs font-semibold text-foreground">{t("list", { count: clips.length })}</p>
          {clips.length === 0 ? <p className="text-[11px] text-muted">{t("none")}</p> : null}
          <ol className="space-y-1">
            {clips.map((c, i) => (
              <li key={`${c.start}-${c.end}-${i}`} className="flex flex-wrap items-center gap-1 rounded-item bg-panel px-2 py-1" data-testid="clip-row">
                <button type="button" onClick={() => { if (videoRef.current) videoRef.current.currentTime = c.start; }} className="min-h-[44px] flex-1 text-start text-xs text-foreground">
                  {i + 1}. {formatTime(c.start)}–{formatTime(c.end)}
                </button>
                {made[i] ? (
                  <a href={made[i].url} download={made[i].name} className={chip} data-testid="clip-download">
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("download")}
                  </a>
                ) : (
                  <button type="button" disabled={busy !== null} onClick={() => void make(i)} className={chip} data-testid="clip-make">
                    {busy === i ? t("working", { percent: Math.round(progress * 100) }) : t("make")}
                  </button>
                )}
                <button type="button" disabled={busy !== null} onClick={() => { setClips((list) => list.filter((_, j) => j !== i)); setMade({}); }} aria-label={t("remove")} title={t("remove")} className={chip}>
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ol>
          {busy !== null ? (
            <button type="button" onClick={() => abortRef.current?.abort()} className={chip}>
              {t("stop")}
            </button>
          ) : null}
        </section>
      </div>
    </div>
  );
});
