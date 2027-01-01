"use client";

import { isOwnStorage } from "@/lib/video/own-storage";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Download, Film, Pause, Play } from "lucide-react";
import { ToolShell, OPTION, type ShellTurn } from "@/components/shell/tool-shell";
import { CostEstimateHint } from "@/components/credits/cost-estimate";
import { useCredits } from "@/components/credits/credits-context";
import { WorkController, stopWork } from "@/lib/work/client";
import { estimateForAction } from "@/lib/billing/estimate";
import { DEFAULTS } from "@/lib/billing/pricing-config";
import { ASPECTS, MAX_PHOTOS, VIDEO_MODEL, boardSeconds, storyboardMessage, storyboardSystemPrompt, type Storyboard, type VideoAspect } from "@/lib/video/storyboard";
import { drawFrame, loadAssets, recordVideo, recordingType, sizeOf, type Assets } from "@/lib/video/render";

/** The preview is drawn at a third of the file's size: the same picture, lighter on a phone. */
const PREVIEW_SCALE = 1 / 3;

/**
 * VIDEO (2026-12-19, the owner's list of 510 and «δρόμος χωρίς κλειδί»).
 * Words (and the person's photos, which stay on the device) go to
 * api/video/compose; a storyboard comes back (lib/video/storyboard.ts);
 * this page plays it on a canvas and, on «Φτιάξε το αρχείο», records the
 * same drawing with its music into a video file (lib/video/render.ts).
 * The next message changes the same storyboard.
 */
export function VideoShell({ leading }: { /** The way back to the other kind, on the approved screen (components/video/video-stage.tsx). */ leading?: ReactNode } = {}) {
  const t = useTranslations("dashboard.video");
  const tNames = useTranslations("dashboard.tools.names");
  const locale = useLocale();
  const { accountCreditPriceEur, planSlug, refresh: refreshCredits } = useCredits();
  const [turns, setTurns] = useState<ShellTurn[]>([]);
  const [running, setRunning] = useState(false);
  const [length, setLength] = useState(0);
  const [aspect, setAspect] = useState<VideoAspect>("16:9");
  const [photos, setPhotos] = useState<ImageBitmap[]>([]);

  // A PICTURE HANDED OVER FROM IMAGE (2026-12-25): its Animate button opens
  // this page with ?photo=<the picture's address>. Only an address on this
  // project's own storage (NEXT_PUBLIC_SUPABASE_URL) is fetched, so a link
  // built elsewhere cannot make the page load pictures from anywhere.
  useEffect(() => {
    const url = new URLSearchParams(window.location.search).get("photo");
    if (!url) return;
    window.history.replaceState(null, "", window.location.pathname);
    if (!isOwnStorage(url)) return;
    void fetch(url)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then((b) => createImageBitmap(b))
      .then((bitmap) => setPhotos((p) => [...p, bitmap].slice(0, MAX_PHOTOS)))
      .catch(() => {});
  }, []);
  const [board, setBoard] = useState<Storyboard | null>(null);
  const [assets, setAssets] = useState<Assets | null>(null);
  const [playing, setPlaying] = useState(true);
  const [progress, setProgress] = useState<number | null>(null);
  const [file, setFile] = useState<{ url: string; name: string } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const clockRef = useRef(0);

  const say = (role: "user" | "tool", text: string) => setTurns((list) => [...list, { id: `${role}${list.length}`, role, text }]);

  // THE PREVIEW: the storyboard drawn in a loop, from where it was paused.
  useEffect(() => {
    if (!board || !assets || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const { w, h } = sizeOf(aspect, PREVIEW_SCALE);
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d")!;
    const total = boardSeconds(board);
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      if (playing) clockRef.current = (clockRef.current + (now - last) / 1000) % total;
      last = now;
      drawFrame(ctx, board, clockRef.current, assets, w, h);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [board, assets, aspect, playing]);

  useEffect(() => () => {
    if (file) URL.revokeObjectURL(file.url);
  }, [file]);

  async function compose(said: string) {
    setRunning(true);
    const controller = new WorkController();
    abortRef.current = controller;
    try {
      const response = await fetch("/api/video/compose", {
        method: "POST",
        headers: controller.headers({ "Content-Type": "application/json" }),
        signal: controller.signal,
        body: JSON.stringify({ said, storyboard: board, aspect, photos: photos.length, locale }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; code?: string; storyboard?: Storyboard } | null;
      if (!response.ok || !data?.ok || !data.storyboard) {
        const code = data?.code ?? "";
        say("tool", code === "insufficient_credits" ? t("errors.credits") : code === "stopped" ? t("errors.stopped") : response.status === 429 ? t("errors.busy") : t("errors.failed"));
        return;
      }
      setAssets(await loadAssets(data.storyboard, photos));
      setBoard(data.storyboard);
      setFile(null);
      clockRef.current = 0;
      setPlaying(true);
      say("tool", data.storyboard.reply || t("done", { scenes: data.storyboard.scenes.length, seconds: Math.round(boardSeconds(data.storyboard)) }));
    } catch {
      say("tool", controller.signal.aborted ? t("errors.stopped") : t("errors.failed"));
    } finally {
      setRunning(false);
      abortRef.current = null;
      void refreshCredits();
    }
  }

  async function makeFile() {
    if (!board || !assets) return;
    if (!recordingType()) {
      say("tool", t("record.unsupported"));
      return;
    }
    setRunning(true);
    setProgress(0);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const out = await recordVideo(board, assets, aspect, setProgress, controller.signal);
      setFile({ url: URL.createObjectURL(out.blob), name: `${board.title.replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "video"}.${out.ext}` });
      say("tool", t("record.done", { format: out.ext.toUpperCase() }));
    } catch {
      say("tool", controller.signal.aborted ? t("errors.stopped") : t("record.failed"));
    } finally {
      setProgress(null);
      setRunning(false);
      abortRef.current = null;
    }
  }

  function send(text: string) {
    const said = text.trim();
    if (!said || running) return;
    say("user", said);
    void compose(said);
  }

  const estimate = useMemo(
    () => estimateForAction("videoCompose", { model: VIDEO_MODEL, inputChars: storyboardSystemPrompt("en", aspect, photos.length).length + storyboardMessage("x".repeat(length), board).length, planSlug }, DEFAULTS, accountCreditPriceEur ?? undefined),
    [length, board, aspect, photos.length, planSlug, accountCreditPriceEur]
  );

  const work = board
    ? {
        title: board.title,
        actions: file ? (
          <a href={file.url} download={file.name} className={OPTION} data-testid="video-download">
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {t("record.download")}
          </a>
        ) : (
          <button type="button" disabled={running} onClick={() => void makeFile()} className={OPTION} data-testid="video-record">
            <Film className="h-3.5 w-3.5" aria-hidden="true" />
            {t("record.make")}
          </button>
        ),
        body: (
          <div className="flex h-full min-h-0 flex-col items-center gap-3" data-testid="video-work">
            <canvas ref={canvasRef} className="max-h-[60vh] max-w-full rounded-card bg-panel" data-testid="video-preview" aria-label={board.title} />
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button type="button" onClick={() => setPlaying((p) => !p)} className={OPTION} aria-label={playing ? t("pause") : t("play")} data-testid="video-play">
                {playing ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}
                {playing ? t("pause") : t("play")}
              </button>
              <span className="text-xs text-muted">
                {t("facts", { scenes: board.scenes.length, seconds: Math.round(boardSeconds(board)) })}
                {board.music ? ` · ${t("withMusic")}` : ""}
              </span>
            </div>
            {progress !== null ? (
              <div className="w-full max-w-sm" data-testid="video-progress">
                <div className="h-1.5 overflow-hidden rounded-full bg-panel">
                  <div className="h-full bg-foreground" style={{ width: `${Math.round(progress * 100)}%` }} />
                </div>
                <p className="mt-1 text-center text-[11px] text-muted">{t("record.working", { percent: Math.round(progress * 100) })}</p>
              </div>
            ) : null}
            <p className="max-w-md text-center text-[11px] text-muted">{t("note")}</p>
          </div>
        ),
      }
    : null;

  return (
    <ToolShell
      name={tNames("video")}
      turns={turns}
      placeholder={board ? t("placeholderChange") : t("placeholder")}
      sending={running}
      onSend={send}
      onStop={() => stopWork(abortRef.current)}
      onLengthChange={setLength}
      options={[...(leading ? [leading] : []), ...(Object.keys(ASPECTS) as VideoAspect[]).map((a) => (
        <button key={a} type="button" aria-pressed={aspect === a} onClick={() => setAspect(a)} data-testid="video-aspect" className={`${OPTION} ${aspect === a ? "ring-1 ring-foreground" : ""}`}>
          {a === "16:9" ? t("aspect.wide") : a === "9:16" ? t("aspect.tall") : t("aspect.square")}
        </button>
      ))]}
      attach={{
        accept: "image/png,image/jpeg,image/webp",
        label: t("photos.attach"),
        onFiles: (files) => {
          const chosen = files.slice(0, MAX_PHOTOS - photos.length);
          void Promise.all(chosen.map((f) => createImageBitmap(f).catch(() => null))).then((bitmaps) => {
            const ok = bitmaps.filter((b): b is ImageBitmap => b !== null);
            setPhotos((p) => [...p, ...ok].slice(0, MAX_PHOTOS));
            say("tool", t("photos.added", { count: photos.length + ok.length }));
          });
        },
      }}
      empty={{
        heading: t("empty.heading"),
        why: t("empty.why"),
        examples: [
          { key: "ad", label: t("empty.examples.ad") },
          { key: "explain", label: t("empty.examples.explain") },
          { key: "reel", label: t("empty.examples.reel") },
        ],
      }}
      footer={!running && length > 0 ? <CostEstimateHint credits={estimate.estimatedCredits} /> : null}
      work={work}
      onCloseWork={() => setBoard(null)}
    />
  );
}
