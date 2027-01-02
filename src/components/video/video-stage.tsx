"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { arrived } from "@/lib/origin/carry";
import { useTranslations } from "next-intl";
import { ArrowDownToLine, ArrowLeft, ArrowRight, ChevronDown, CircleAlert, Minus, Music, Plus, Scissors, Trash2, X } from "lucide-react";
import type { ChatComposerHandle } from "@/components/chat/chat-composer";
import { LargeActionConfirm } from "@/components/credits/cost-estimate";
import { useCredits } from "@/components/credits/credits-context";
import { PanelGroup, PanelPrice } from "@/components/shell/editor-shell";
import { FieldCost, useEditorShell } from "@/components/shell/editor-shell-context";
import { MoreMenu } from "@/components/shell/more-menu";
import { ShellHistoryColumn } from "@/components/shell/shell-history-column";
import { ChosenBox, OPTION, ToolShell } from "@/components/shell/tool-shell";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { SceneStrip } from "@/components/video/scene-strip";
import { SequencePlayer, type SequencePlayerHandle } from "@/components/video/sequence-player";
import { useFootage, type FootagePrices, type Listed } from "@/components/video/use-footage";
import { VideoShell } from "@/components/video/video-shell";
import { estimateForAction } from "@/lib/billing/estimate";
import { DEFAULTS } from "@/lib/billing/pricing-config";
import { cheaperThan } from "@/lib/footage/clip-models";
import { CLIP_MODES, CLIP_SIZES, LOOKS, MAX_OWN_PHOTOS, MAX_SCENE_SECONDS, MAX_VIDEO_LENGTH, MIN_SCENE_SECONDS, RATIOS, VIDEO_LENGTHS, affordable, clock, planSeconds, sceneLengths, wordsOn, type ClipMode, type Look, type Ratio } from "@/lib/footage/plan";
import { WRITER_MODEL, askMessage, changeMessage, changeSystem, videoSystem } from "@/lib/footage/words";
import { useFormatRelativeTime } from "@/lib/use-relative-time";
import { isOwnStorage } from "@/lib/video/own-storage";

/**
 * VIDEO ON THE APPROVED SCREEN (docs/design/approved/15-Video.png), behind the switch
 * "video-stage": what you say becomes scenes, each drawn at once; they play as one, and
 * the white button sets them moving for the price it says. A scene is changed by choosing
 * it and saying what; the others stay as they are.
 *
 * Moving graphics with no camera and no provider, the Video of before
 * (components/video/video-shell.tsx), is the other kind.
 */
type Quality = "draft" | ClipMode;

/** A photo of the person's own, small enough to send: the server makes its own check of it. */
async function smaller(blob: Blob): Promise<string> {
  const bitmap = await createImageBitmap(blob);
  const k = Math.min(1, 1536 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * k));
  canvas.height = Math.max(1, Math.round(bitmap.height * k));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.88);
}

export function VideoStage({ prices, initialList, initialId = null, initialText }: { prices: FootagePrices; initialList: Listed[]; initialId?: string | null; initialText?: string }) {
  const f = useFootage("video", initialList, initialId);
  const { t, project, busy, making, say } = f;
  const tNames = useTranslations("dashboard.tools.names");
  const tOld = useTranslations("dashboard.video");
  const tShell = useTranslations("dashboard.toolShell");
  const tCommon = useTranslations("common");
  const tEstimate = useTranslations("credits.estimate");
  const tImages = useTranslations("dashboard.images");
  const editor = useEditorShell();
  const relative = useFormatRelativeTime();
  const { credits, isAdmin, planSlug, accountCreditPriceEur } = useCredits();
  const composer = useRef<ChatComposerHandle>(null);
  const player = useRef<SequencePlayerHandle>(null);

  const [kind, setKind] = useState<"filmed" | "graphics">("filmed");
  const [ratio, setRatio] = useState<Ratio>("16:9");
  const [look, setLook] = useState<Look>("realistic");
  const [seconds, setSeconds] = useState<number>(30);
  const [photos, setPhotos] = useState<string[]>([]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [at, setAt] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [quality, setQuality] = useState<Quality>("normal");
  const [length, setLength] = useState(0);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [more, setMore] = useState(false);

  // A PICTURE HANDED OVER BY IMAGE («Animate»): only an address on this project's own storage is fetched.
  useEffect(() => {
    const url = new URLSearchParams(window.location.search).get("photo");
    if (!url) return;
    window.history.replaceState(null, "", window.location.pathname);
    if (!isOwnStorage(url)) return;
    void fetch(url).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status))))).then(smaller).then((p) => setPhotos([p])).catch(() => {});
  }, []);

  const plan = project?.plan ?? null;
  const scenes = plan?.scenes ?? [];
  const scene = scenes.find((s) => s.id === chosen) ?? null;
  const inIt = scenes.filter((s) => !s.off);
  const mode: ClipMode = quality === "draft" ? (plan?.mode ?? "normal") : quality;
  const starts = new Map(inIt.map((s, i) => [s.id, inIt.slice(0, i).reduce((n, x) => n + x.seconds, 0)]));
  const clipPrice = (s: { seconds: number }, m: ClipMode, size = plan?.size ?? "720p") => prices.clips?.[m][size][s.seconds] ?? 0;
  const creditsText = (n: number | null) => (n === null ? t("notHere") : t("credits", { count: n }));
  const have = isAdmin ? Infinity : (credits ?? Infinity);

  const undrawn = inIt.filter((s) => !f.stateFor(s).picture && !f.stateFor(s).busy);
  const unfilmed = inIt.filter((s) => { const n = f.stateFor(s); return n.picture && !n.clip && n.busy?.kind !== "clip"; });
  const wanted = scene && !scene.off && unfilmed.includes(scene) ? [scene] : unfilmed;
  const reach = affordable(wanted.map((s) => ({ id: s.id, credits: clipPrice(s, mode) })), have);
  const filming = wanted.filter((s) => reach.includes(s.id));
  const filmPrice = (filming.length > 0 ? filming : wanted).reduce((n, s) => n + clipPrice(s, mode), 0);
  const drawPrice = undrawn.reduce((n, s) => n + (s.photo !== null ? 0 : (prices.picture ?? 0)), 0);
  /** The dearest way in which all of them are within reach, when what is picked is not. */
  const instead = plan && wanted.length > reach.length ? cheaperThan(mode, plan.size).find((x) => wanted.reduce((n, s) => n + clipPrice(s, x.mode, x.size), 0) <= have) ?? null : null;

  // -- what the field costs --
  const lengths = sceneLengths(seconds);
  const estimate = (action: "footageVideo" | "footageChange", chars: number) => estimateForAction(action, { model: WRITER_MODEL, inputChars: chars, planSlug }, DEFAULTS, accountCreditPriceEur ?? undefined).estimatedCredits;
  const words = "x".repeat(length);
  const price = typing
    ? null
    : plan
      ? estimate("footageChange", changeSystem("en", scene).length + changeMessage(plan, words).length) + (scene && scene.photo === null ? (prices.picture ?? 0) : 0)
      : estimate("footageVideo", videoSystem({ language: "en", ratio, lengths, photos: photos.length }).length + askMessage(words).length + photos.length * 6400) + lengths.length * (prices.picture ?? 0);

  async function write(said: string) {
    const data = await f.call("/api/footage", { kind: "video", said, ratio, look, seconds, photos }, { what: "write" });
    if (!data) return;
    f.setProject(data.project as typeof project);
    if (photos.length > 0) arrived({ kind: "video", id: String((data.project as { id: string }).id) });
    setChosen(null);
    setAt(null);
    setPhotos([]);
    say("tool", String(data.reply ?? "") || t("video.written", { count: lengths.length }));
    if (Number(data.people ?? 0) > 0) say("tool", t("video.photoOfPerson"));
  }
  async function change(said: string) {
    if (!project) return;
    const data = await f.call(`/api/footage/${project.id}/change`, { said, scene: scene?.id }, { what: "change" });
    if (!data) return;
    const changed = Array.isArray(data.changed) ? data.changed.length : 0;
    say("tool", `${String(data.reply ?? "")}${!scene && changed > 0 ? ` ${t("video.drawChanged", { count: changed })}` : ""}`.trim());
  }
  function send(text: string) {
    if (busy) return;
    if (typing && scene) {
      void f.edit({ what: "scene", id: scene.id, words: text }, (p) => ({ ...p, scenes: p.scenes.map((s) => (s.id === scene.id ? { ...s, words: text.slice(0, 120) } : s)) }));
      setTyping(false);
      return;
    }
    say("user", text);
    if (plan) return f.withConfirm(price ?? 0, () => void change(text));
    if (prices.picture === null) return say("tool", t("errors.notConfigured"));
    f.withConfirm(price ?? 0, () => void write(text));
  }
  async function addPhotos(files: readonly Blob[]) {
    const room = MAX_OWN_PHOTOS - photos.length;
    const good = (await Promise.all(files.slice(0, room).map((x) => smaller(x).catch(() => null)))).filter((x): x is string => x !== null);
    if (good.length < Math.min(files.length, room)) say("tool", t("errors.picture"));
    setPhotos((was) => [...was, ...good].slice(0, MAX_OWN_PHOTOS));
  }
  function close() {
    f.setProject(null);
    setChosen(null);
    setAt(null);
    setTyping(false);
  }

  if (kind === "graphics") return <VideoShell leading={<button type="button" onClick={() => setKind("filmed")} className={OPTION} data-testid="video-filmed">{t("video.kind.filmed")}</button>} />;

  const looks: Record<Look, string> = { realistic: t("look.realistic"), cinema: t("look.cinema"), animation: t("look.animation"), drawing: t("look.drawing") };
  const qualities: Record<Quality, string> = { draft: t("quality.draft"), normal: t("quality.normal"), high: t("quality.high") };
  const pill = (on: boolean, label: ReactNode, press: () => void, testId: string, value: string, disabled = false) => (
    <button key={value} type="button" aria-pressed={on} disabled={busy !== null || disabled} onClick={press} data-testid={testId} data-value={value} className="editor-pill disabled:opacity-40">{label}</button>
  );
  const choice = (id: string, label: string, value: string, all: [string, string][], press: (v: string) => void) => (
    <label key={id} className={`${OPTION} relative`}>
      <span>{label}</span>
      <select value={value} onChange={(e) => press(e.target.value)} data-testid={`video-pick-${id}`} className="pick-select">
        {all.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
      </select>
      <ChevronDown className="pointer-events-none absolute end-2.5 h-3.5 w-3.5" aria-hidden="true" />
    </label>
  );
  const lengthName = (s: number) => (s % 60 === 0 ? t("minutes", { count: s / 60 }) : t("seconds", { count: s }));
  const step = (n: number, label: string, icon: ReactNode) => scene && (
    <button type="button" aria-label={label} disabled={busy !== null || scene.seconds + n < MIN_SCENE_SECONDS || scene.seconds + n > MAX_SCENE_SECONDS} onClick={() => void f.edit({ what: "scene", id: scene.id, seconds: scene.seconds + n }, (p) => ({ ...p, scenes: p.scenes.map((s) => (s.id === scene.id ? { ...s, seconds: s.seconds + n } : s)) }))} data-testid={n > 0 ? "video-longer" : "video-shorter"} className="editor-pill disabled:opacity-40">{icon}</button>
  );

  const panel = plan && (
    <>
      <PanelGroup label={t("quality.title")} hint={quality === "draft" ? t("quality.draftNote") : undefined}>{(["draft", ...CLIP_MODES] as Quality[]).map((q) => pill(quality === q, qualities[q], () => { setQuality(q); if (q !== "draft") void f.edit({ what: "settings", mode: q }); }, "video-quality", q, q !== "draft" && prices.clips === null))}</PanelGroup>
      <PanelGroup label={t("size")} hint={plan.size === "720p" ? undefined : t("sizeNote")}>{CLIP_SIZES.map((s) => pill(plan.size === s, s, () => void f.edit({ what: "settings", size: s }, (p) => ({ ...p, size: s })), "video-size", s, prices.clips === null))}</PanelGroup>
      <PanelGroup label={t("ratio")}>{RATIOS.map((r) => pill(plan.ratio === r, r, () => { if (r !== plan.ratio && window.confirm(t("redrawAll", { count: scenes.length }))) void f.edit({ what: "settings", ratio: r }); }, "video-ratio", r, making))}</PanelGroup>
      <PanelGroup label={`${t("length")} · ${clock(planSeconds({ scenes: inIt }))}`} hint={scene ? undefined : t("video.lengthHow")}>
        {scene && <>{step(-1, t("shorter"), <Minus className="h-3.5 w-3.5" aria-hidden="true" />)}<span className="inline-flex min-h-[36px] items-center px-1 text-[13px] text-foreground" data-testid="video-seconds">{t("seconds", { count: scene.seconds })}</span>{step(1, t("longer"), <Plus className="h-3.5 w-3.5" aria-hidden="true" />)}</>}
      </PanelGroup>
      <PanelGroup label={t("soundAndLook")}>
        {pill(plan.sound, t("withSound"), () => void f.edit({ what: "settings", sound: !plan.sound }, (p) => ({ ...p, sound: !p.sound })), "video-sound", "sound")}
        {scenes.some((s) => s.says) && pill(plan.subtitles, t("subtitles"), () => void f.edit({ what: "settings", subtitles: !plan.subtitles }, (p) => ({ ...p, subtitles: !p.subtitles })), "video-subtitles", "subtitles")}
        {plan.music
          ? pill(true, <span className="inline-flex items-center gap-1.5"><Music className="h-3.5 w-3.5" aria-hidden="true" />{t("music.on")}<X className="h-3.5 w-3.5" aria-hidden="true" /></span>, () => void f.edit({ what: "music", score: null }, (p) => ({ ...p, music: null })), "video-music", "music")
          : pill(false, t("music.add"), () => void f.addMusic(t("music.ask", { title: project!.title, seconds: planSeconds({ scenes: inIt }) })), "video-music", "music")}
        {LOOKS.map((l) => pill(plan.look === l, looks[l], () => { if (l !== plan.look && window.confirm(t("redrawAll", { count: scenes.length }))) void f.edit({ what: "settings", look: l }); }, "video-look", l, making))}
      </PanelGroup>
      {reach.length < wanted.length && quality !== "draft" ? (
        <div className="mt-auto flex flex-col gap-3 rounded-card p-4 text-[13px] editor-warning" role="status" data-testid="video-short">
          <p className="flex gap-2 text-body"><CircleAlert className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />{t("short", { have: Number.isFinite(have) ? have : 0, count: wanted.length, need: wanted.reduce((n, s) => n + clipPrice(s, mode), 0), reach: reach.length })}</p>
          {instead && <button type="button" disabled={busy !== null} onClick={() => { setQuality(instead.mode); void f.edit({ what: "settings", mode: instead.mode, size: instead.size }); }} data-testid="video-instead" className={`${OPTION} self-start`}>{t("useInstead", { quality: qualities[instead.mode], size: instead.size, count: wanted.length })}</button>}
        </div>
      ) : (
        <PanelPrice
          rows={[
            { label: t("priceDraft"), value: creditsText(prices.picture) },
            { label: t("priceFinal", { quality: qualities[mode], size: plan.size }), value: creditsText(prices.clips ? clipPrice({ seconds: 10 }, mode) : null) },
            { label: tImages("panel.have"), value: isAdmin ? tCommon("creditsUnlimited") : credits === null ? "…" : creditsText(credits) },
          ]}
          note={t("marked")}
        />
      )}
    </>
  );

  const working = busy && (
    <p role="status" className="flex items-center justify-center gap-2 text-sm text-muted" data-testid="video-working">
      <ThinkingIndicator size="sm" />
      {busy.what === "write" ? t("working.write") : busy.what === "change" ? t("working.change") : busy.what === "draw" ? t("working.draw") : busy.what === "music" ? t("working.music") : busy.what === "join" ? t("working.join", { percent: Math.round((busy.share ?? 0) * 100) }) : t("working.film")}
    </p>
  );
  const allFilmed = inIt.length > 0 && inIt.every((s) => f.stateFor(s).clip);
  const canDownload = inIt.length > 0 && inIt.every((s) => f.stateFor(s).picture || f.stateFor(s).clip);
  const primary = !plan ? null
    : undrawn.length > 0 && !making
      ? { label: drawPrice > 0 ? t("draw", { count: undrawn.length, price: creditsText(drawPrice) }) : t("drawFree", { count: undrawn.length }), busy: busy?.what === "draw", disabled: busy !== null || prices.picture === null, onClick: () => f.shoot("picture", undrawn.map((s) => s.id), drawPrice) }
      : quality === "draft" || allFilmed || wanted.length === 0
        ? { label: allFilmed ? t("download", { size: plan.size }) : t("downloadDraft"), icon: <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />, busy: busy?.what === "join", disabled: busy !== null || !canDownload, onClick: () => void f.download() }
        : { label: prices.clips === null ? t("finalNot") : filming.length === 0 ? t("finalShort") : t("final", { count: filming.length, price: creditsText(filmPrice) }), busy: busy?.what === "shoot", disabled: busy !== null || prices.clips === null || filming.length === 0, onClick: () => f.shoot("clip", filming.map((s) => s.id), filmPrice) };

  const move = (by: number) => {
    if (!scene) return;
    const from = scenes.findIndex((s) => s.id === scene.id);
    void f.edit({ what: "move", id: scene.id, to: from + by }, (p) => { const next = [...p.scenes]; const [one] = next.splice(from, 1); next.splice(from + by, 0, one); return { ...p, scenes: next }; });
  };
  const place = scene ? scenes.findIndex((s) => s.id === scene.id) : -1;
  const toolbox = scene && (
    <div className="image-toolbox" role="toolbar" aria-label={t("scene", { n: place + 1 })} data-testid="video-toolbox">
      <button type="button" aria-pressed={typing} onClick={() => { setTyping((v) => !v); composer.current?.focus(); }} data-testid="video-words" className={OPTION}>{scene.words ? t("wordsChange") : t("wordsAdd")}</button>
      {scene.words && <button type="button" onClick={() => void f.edit({ what: "scene", id: scene.id, words: "" }, (p) => ({ ...p, scenes: p.scenes.map((s) => (s.id === scene.id ? { ...s, words: "" } : s)) }))} data-testid="video-words-off" className={OPTION}>{t("wordsOff")}</button>}
      {scene.photo === null && <button type="button" disabled={busy !== null || prices.picture === null || f.stateFor(scene).busy !== null} onClick={() => f.shoot("picture", [scene.id], prices.picture ?? 0)} data-testid="video-redraw" className={OPTION}>{t("drawAgain", { price: creditsText(prices.picture) })}</button>}
      {f.stateFor(scene).clip && <button type="button" disabled={busy !== null || prices.clips === null || f.stateFor(scene).busy !== null} onClick={() => f.shoot("clip", [scene.id], clipPrice(scene, mode))} data-testid="video-refilm" className={OPTION}>{t("filmAgain", { price: creditsText(clipPrice(scene, mode)) })}</button>}
      <button type="button" aria-label={t("earlier")} disabled={busy !== null || place <= 0} onClick={() => move(-1)} data-testid="video-earlier" className={OPTION}><ArrowLeft className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden="true" /></button>
      <button type="button" aria-label={t("later")} disabled={busy !== null || place >= scenes.length - 1} onClick={() => move(1)} data-testid="video-later" className={OPTION}><ArrowRight className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden="true" /></button>
      <button type="button" aria-pressed={scene.off} disabled={busy !== null || (!scene.off && inIt.length === 1)} onClick={() => void f.edit({ what: "scene", id: scene.id, off: !scene.off }, (p) => ({ ...p, scenes: p.scenes.map((s) => (s.id === scene.id ? { ...s, off: !s.off } : s)) }))} data-testid="video-off" className={OPTION}>{scene.off ? t("putBack") : t("leaveOut")}</button>
    </div>
  );

  const filmed = inIt.filter((s) => f.stateFor(s).clip).length;
  const work = project && plan ? {
    title: project.title,
    status: filmed === 0 ? t("video.drafts", { count: inIt.length }) : t("video.finals", { done: filmed, count: inIt.length }),
    primary,
    actions: (
      <>
      {filmed > 0 && <button type="button" onClick={() => window.location.assign(`/dashboard/editing?footage=${project.id}`)} data-testid="video-editing" className="btn-outline max-lg:hidden">{t("toEditing")}</button>}
      <MoreMenu
        label={tShell("editor.more")}
        backLabel={tShell("editor.more")}
        testId="video-more"
        items={[
          ...(filmed > 0 ? [{ id: "editing", label: t("toEditing"), icon: <Scissors className="h-4 w-4" aria-hidden="true" />, onSelect: () => window.location.assign(`/dashboard/editing?footage=${project.id}`), testId: "video-to-editing" }] : []),
          { id: "download", label: allFilmed ? t("download", { size: plan.size }) : t("downloadDraft"), icon: <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />, onSelect: () => void f.download(), disabled: busy !== null || !canDownload, testId: "video-download" },
          ...(making ? [{ id: "stop", label: t("stopAll"), icon: <X className="h-4 w-4" aria-hidden="true" />, onSelect: () => void f.stop(), testId: "video-stop" }] : []),
          { id: "delete", label: t("delete"), icon: <Trash2 className="h-4 w-4" aria-hidden="true" />, onSelect: () => { if (window.confirm(t("deleteConfirm"))) void f.remove(project.id).then(() => setChosen(null)); }, testId: "video-delete" },
        ]}
      />
      </>
    ),
    panel,
    body: (
      <div className="flex w-full flex-1 flex-col items-center gap-5" data-testid="video-stage">
        {toolbox}
        <SequencePlayer
          ref={player}
          label={project.title}
          ratio={plan.ratio}
          sound={plan.sound}
          at={at ?? inIt[0]?.id ?? null}
          onAt={setAt}
          scenes={inIt.map((s) => { const n = f.stateFor(s); return { id: s.id, title: s.title, seconds: s.seconds, picture: n.picture?.url ?? null, clip: n.clip?.url ?? null, words: wordsOn(plan, s), note: f.noteFor(s) }; })}
        />
        {working}
        <SceneStrip scenes={scenes} states={f.stateFor} chosen={chosen ?? null} onChoose={(id) => { setChosen((was) => (was === id ? null : id)); setAt(id); setTyping(false); }} when={(s) => (starts.has(s.id) ? `${clock(starts.get(s.id)!)}–${clock(starts.get(s.id)! + s.seconds)}` : "–")} noteFor={f.noteFor} t={t} />
        {!editor && <div className="flex w-full max-w-md flex-col gap-4">{panel}</div>}
      </div>
    ),
  } : null;

  return (
    <ToolShell
      ref={composer}
      name={tNames("video")}
      turns={f.turns}
      initialText={initialText}
      working={busy && !work ? working : null}
      placeholder={!plan ? t("video.placeholder") : typing ? t("wordsSay") : scene ? tShell("editor.changeThis") : t("video.change")}
      sending={busy !== null}
      onSend={send}
      onStop={() => void f.stop()}
      onLengthChange={setLength}
      attach={plan ? undefined : { accept: "image/png,image/jpeg,image/webp", label: tOld("photos.attach"), onFiles: (files) => void addPhotos(files) }}
      tray={photos.length > 0 && !plan ? (
        <div className="flex flex-wrap gap-2" data-testid="video-photos">
          {photos.map((p, i) => (
            <span key={p.slice(-40)} className="relative h-14 w-14 overflow-hidden rounded-item bg-panel">
              {/* eslint-disable-next-line @next/next/no-img-element -- the person's own photo, held in this page */}
              <img src={p} alt="" className="h-full w-full object-cover" />
              <button type="button" aria-label={tImages("tools.removeReference")} onClick={() => setPhotos((was) => was.filter((_, n) => n !== i))} className="absolute end-0.5 top-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-background/70 text-foreground"><X className="h-3.5 w-3.5" aria-hidden="true" /></button>
            </span>
          ))}
        </div>
      ) : undefined}
      options={work ? [] : [
        choice("kind", tImages("design.kind"), kind, [["filmed", t("video.kind.filmed")], ["graphics", t("video.kind.graphics")]], (v) => setKind(v as "filmed" | "graphics")),
        choice("length", t("length"), String(seconds), [...new Set<number>([...VIDEO_LENGTHS, seconds])].sort((a, b) => a - b).map((s) => [String(s), lengthName(s)]), (v) => setSeconds(Number(v))),
        choice("ratio", t("ratio"), ratio, RATIOS.map((r) => [r, r]), (v) => setRatio(v as Ratio)),
        <button key="more" type="button" aria-expanded={more} onClick={() => setMore((v) => !v)} data-testid="video-start-more" className={OPTION}>{tShell("editor.more")}<ChevronDown className={`h-3.5 w-3.5 transition-transform duration-150 ${more ? "rotate-180" : ""}`} aria-hidden="true" /></button>,
      ]}
      empty={{
        heading: t("video.heading"),
        why: prices.picture === null ? t("errors.notConfigured") : t("video.why"),
        examples: [{ key: "a", label: t("video.examples.a") }, { key: "b", label: t("video.examples.b") }, { key: "c", label: t("video.examples.c") }],
        ...(more ? { below: (
          <div className="flex w-full flex-col gap-4 text-start" data-testid="video-start-settings">
            <PanelGroup label={t("look.title")}>{LOOKS.map((l) => pill(look === l, looks[l], () => setLook(l), "video-start-look", l))}</PanelGroup>
            <PanelGroup label={t("ownLength")}>
              <input type="number" inputMode="numeric" min={MIN_SCENE_SECONDS} max={MAX_VIDEO_LENGTH} value={seconds} onChange={(e) => setSeconds(Math.round(Number(e.target.value)) || 0)} onBlur={() => setSeconds((s) => Math.min(MAX_VIDEO_LENGTH, Math.max(MIN_SCENE_SECONDS, s)))} aria-label={t("ownLength")} data-testid="video-own-length" className="editor-pill w-24 text-center text-foreground" />
            </PanelGroup>
          </div>
        ) } : {}),
      }}
      footer={
        <>
          {scene && <ChosenBox label={typing ? t("wordsOn", { n: place + 1 }) : t("scene", { n: place + 1 })} onClear={() => { if (typing) setTyping(false); else setChosen(null); }} />}
          {busy === null && price !== null && <FieldCost text={tEstimate("approx", { count: price })}><span className="text-xs text-muted">{creditsText(price)}</span></FieldCost>}
          {f.confirming && <LargeActionConfirm credits={f.confirming.credits} onConfirm={() => { const { go } = f.confirming!; f.setConfirming(null); go(); }} onCancel={() => f.setConfirming(null)} />}
        </>
      }
      history={{
        open: historyOpen,
        onToggle: () => setHistoryOpen((v) => !v),
        onNew: () => { close(); f.setTurns([]); composer.current?.focus(); },
        newLabel: t("video.new"),
        column: <ShellHistoryColumn rows={f.list.map((x) => ({ id: x.id, title: x.title, status: relative(x.updatedAt) }))} activeId={project?.id ?? null} onOpen={(id) => { setChosen(null); setAt(null); void f.open(id); if (window.innerWidth < 768) setHistoryOpen(false); }} onDelete={f.remove} onNavigate={() => { if (window.innerWidth < 768) setHistoryOpen(false); }} />,
      }}
      work={work}
      onCloseWork={close}
    />
  );
}
