"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Captions as CaptionsIcon, ChevronDown, ChevronLeft, ChevronRight, FileText, FilmIcon, History, MousePointer2, Music, Palette, Pause, Play, Scissors, Trash2, Type, Undo2, type LucideIcon } from "lucide-react";
import { bringSpeech } from "@/components/audio/bring-speech";
import type { ChatComposerHandle } from "@/components/chat/chat-composer";
import { useCredits } from "@/components/credits/credits-context";
import { CutPlayer, type CutPlayerHandle } from "@/components/editing/cut-player";
import { CutTimeline } from "@/components/editing/cut-timeline";
import { EditingShell } from "@/components/editing/editing-shell";
import { useCut } from "@/components/editing/use-cut";
import { PanelGroup } from "@/components/shell/editor-shell";
import { FieldCost } from "@/components/shell/editor-shell-context";
import { MoreMenu } from "@/components/shell/more-menu";
import { ShellHistoryColumn } from "@/components/shell/shell-history-column";
import { ACTION, ChosenBox, OPTION, ToolShell } from "@/components/shell/tool-shell";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import type { Project } from "@/components/video/use-footage";
import { creditsForRealCostOnRate, usdToEur } from "@/lib/billing/credit-formula";
import { estimateForAction } from "@/lib/billing/estimate";
import { DEFAULTS } from "@/lib/billing/pricing-config";
import { AUDIO_MODEL } from "@/lib/audio/score";
import { FILTERS, type ClipFilter } from "@/lib/editing/clips";
import { MEDIA_ACCEPT } from "@/lib/editing/cut-media";
import { CAPTIONS, CUT_RATIOS, CUT_SIZES, PLACES, SPEEDS, ZOOMS, layout, shotAt, srtOf, totalOf, type Captions, type CutRatio, type CutSize, type Place, type Zoom } from "@/lib/editing/cut-plan";
import { CUT_MODEL, chaptersText, cutMessage, cutSystem, frameTimes } from "@/lib/editing/cut-words";
import { clock, stateOf } from "@/lib/footage/plan";
import { useFormatRelativeTime } from "@/lib/use-relative-time";

/**
 * EDITING ON THE APPROVED SCREEN (docs/design/approved/17-Editing.png), behind the switch
 * "edit-stage": six tools at the side, the frame in the middle, the time and what the open
 * tool asks beside it, the field, and under it the timeline. What is done by hand is free;
 * what is said in the field is a charged call that answers with a list of cuts.
 *
 * The cutting of one video into clips, and the Auto Edit, are the tool's other kind
 * (components/editing/editing-shell.tsx), as before.
 */
type Tool = "select" | "cut" | "text" | "subtitles" | "music" | "color";
type Typing = "title" | "sub" | "music" | null;
/** `listen`: the account's rate for subtitles (lib/editing/page-data.ts); null where nothing can listen. */
type Rate = { margin: number; creditPriceEur: number; usdToEurRate: number };
/** A frame that is looked at, in the characters that cost the same (lib/editing/cut-write.ts FRAME_CHARS). */
const FRAME_CHARS = 1400;
const LISTEN_USD_PER_HOUR = 0.22;
const PIECE_SECONDS = 600;

export function CutStage({ listen, cine }: { listen: Rate | null; cine: { auto: boolean; open: boolean; fromComputer: boolean } }) {
  const c = useCut();
  const { t, project, busy } = c;
  const tEditing = useTranslations("dashboard.editing");
  const tNames = useTranslations("dashboard.tools.names");
  const tShell = useTranslations("dashboard.toolShell");
  const tEstimate = useTranslations("credits.estimate");
  const relative = useFormatRelativeTime();
  const { planSlug, accountCreditPriceEur } = useCredits();
  const composer = useRef<ChatComposerHandle>(null);
  const player = useRef<CutPlayerHandle>(null);
  const picker = useRef<HTMLInputElement>(null);
  const musicPicker = useRef<HTMLInputElement>(null);

  const [kind, setKind] = useState<"montage" | "clips">(cine.open ? "clips" : "montage");
  const [ratio, setRatio] = useState<CutRatio>("9:16");
  const [tool, setTool] = useState<Tool>("select");
  const [chosen, setChosen] = useState<string | null>(null);
  const [typing, setTyping] = useState<Typing>(null);
  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [length, setLength] = useState(0);
  const [historyOpen, setHistoryOpen] = useState(false);

  const cut = project?.cut ?? null, media = project?.media ?? [];
  const total = cut ? totalOf(cut) : 0;
  const shot = cut?.shots.find((s) => s.id === chosen) ?? null;
  const title = cut?.titles.find((s) => s.id === chosen) ?? null;
  const sub = cut?.subs.find((s) => s.id === chosen) ?? null;
  const sound = cut?.sounds.find((s) => s.id === chosen) ?? null;
  const nameOf = (id: string) => media.find((m) => m.id === id)?.name ?? "";
  const chosenName = shot ? (media.find((m) => m.id === shot.media)?.kind === "photo" ? t("chosen.photo", { name: nameOf(shot.media) }) : t("chosen.video", { name: nameOf(shot.media) })) : title ? t("chosen.title", { name: title.text }) : sub ? t("chosen.sub", { name: sub.text }) : sound ? t("chosen.sound", { name: nameOf(sound.media) }) : null;
  useEffect(() => { setChosen(null); setTyping(null); setNow(0); setPlaying(false); }, [project?.id]);
  const lastSaid = c.turns.findLast((x) => x.role === "tool" && x.text)?.text ?? null;
  const open = (next: Tool) => { setTool(next); setTyping(null); };

  // «SEND TO EDITING»: what Video, Films and Audio made, asked for as the person's own and
  // put on the timeline scene by scene, each still to be cut and moved by itself.
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const footage = query.get("footage"), speech = query.get("speech");
    if (!footage && !speech) return;
    window.history.replaceState(null, "", window.location.pathname);
    void (async () => {
      try {
        if (speech) {
          const file = await bringSpeech(speech);
          if (!file) throw new Error("not found");
          await c.add([file], { voice: true });
          return;
        }
        const data = (await fetch(`/api/footage/${encodeURIComponent(footage!)}`).then((r) => r.json())) as { ok?: boolean; project?: Project };
        if (!data.ok || !data.project) throw new Error("not found");
        const { plan, takes, title } = data.project;
        const files: File[] = [];
        for (const s of plan.scenes.filter((x) => !x.off)) {
          const state = stateOf(s, takes), from = state.clip?.url ?? state.picture?.url;
          if (!from) continue;
          const blob = await (await fetch(from)).blob();
          files.push(new File([blob], `${s.title}.${state.clip ? "mp4" : "png"}`, { type: state.clip ? "video/mp4" : blob.type || "image/png" }));
        }
        await c.add(files, { ratio: plan.ratio, title });
      } catch {
        c.say("tool", t("errors.bring"));
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the address it was opened with
  }, []);

  const creditsText = (n: number) => t("credits", { count: n });
  const listenPrice = (seconds: number) => {
    if (!listen) return 0;
    const config = { ...DEFAULTS, usdToEurRate: listen.usdToEurRate };
    let sum = 0;
    // Each piece that is sent is paid on its own, as the server does.
    for (let left = seconds; left > 0; left -= PIECE_SECONDS) sum += creditsForRealCostOnRate(usdToEur((Math.min(left, PIECE_SECONDS) / 3600) * LISTEN_USD_PER_HOUR, config), listen.creditPriceEur, config, listen.margin);
    return sum;
  };
  const askPrice = (() => {
    if (!project || !cut || typing === "title" || typing === "sub") return null;
    if (typing === "music") return estimateForAction("audioCompose", { model: AUDIO_MODEL, inputChars: 3000 + length, planSlug }, DEFAULTS, accountCreditPriceEur ?? undefined).estimatedCredits;
    const seen = chosen ? media.filter((m) => m.id === shot?.media) : media;
    const frames = frameTimes(seen, chosen ? 3 : undefined).reduce((n, f) => n + f.times.length, 0);
    const chars = cutSystem({ language: "en", only: chosen }).length + cutMessage({ said: "x".repeat(length), cut, media, now }).length + frames * FRAME_CHARS;
    return estimateForAction("videoCut", { model: CUT_MODEL, inputChars: chars, planSlug }, DEFAULTS, accountCreditPriceEur ?? undefined).estimatedCredits;
  })();

  async function take(files: File[]) {
    const first = !project;
    const added = await c.add(files, first ? { ratio } : {});
    if (added.length > 0 && first) c.say("tool", t("added"));
  }
  function send(text: string) {
    if (busy) return;
    if (typing === "title") { c.edit(title ? { what: "title", id: title.id, set: { text } } : { what: "title", set: { text, at: now, seconds: Math.min(3, Math.max(1, total - now)) } }); setTyping(null); return; }
    if (typing === "sub" && sub) { c.edit({ what: "sub", id: sub.id, text }); setTyping(null); return; }
    c.say("user", text);
    if (typing === "music") { setTyping(null); void c.compose(text); return; }
    if (!project || media.length === 0) { c.say("tool", t("addFirst")); picker.current?.click(); return; }
    void c.ask(text, chosen, now);
  }

  if (kind === "clips") return <EditingShell cineAuto={cine.auto} cineOpen={cine.open} cineFromComputer={cine.fromComputer} leading={<button type="button" onClick={() => setKind("montage")} className={OPTION} data-testid="editing-montage">{t("kind.montage")}</button>} />;

  const pill = (on: boolean, label: ReactNode, press: () => void, testId: string, value: string, disabled = false) => (
    <button key={value} type="button" aria-pressed={on} disabled={busy !== null || disabled} onClick={press} data-testid={testId} data-value={value} className="editor-pill">{label}</button>
  );
  const action = (label: ReactNode, press: () => void, testId: string, disabled = false) => (
    <button key={testId} type="button" disabled={busy !== null || disabled} onClick={press} data-testid={testId} className="btn-outline w-full justify-start text-start text-[13px] disabled:opacity-40">{label}</button>
  );
  const slider = (label: string, value: number, most: number, press: (v: number) => void, testId: string) => (
    <label className="flex w-full items-center gap-3 text-[13px] text-body">
      <span className="w-20 shrink-0 text-muted">{label}</span>
      <input type="range" min={0} max={most} step={0.05} value={value} disabled={busy !== null} onChange={(e) => press(Number(e.target.value))} data-testid={testId} className="footage-seek" />
    </label>
  );
  const choice = (id: string, label: string, value: string, all: [string, string][], press: (v: string) => void) => (
    <label key={id} className={`${OPTION} relative`}>
      <span className="max-sm:sr-only">{label}</span>
      <select value={value} onChange={(e) => press(e.target.value)} data-testid={`cut-pick-${id}`} className="pick-select">
        {all.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
      </select>
      <ChevronDown className="pointer-events-none absolute end-2.5 h-3.5 w-3.5" aria-hidden="true" />
    </label>
  );
  const looks: Record<ClipFilter, string> = { none: tEditing("clips.filter.none"), bw: tEditing("clips.filter.bw"), vivid: tEditing("clips.filter.vivid"), bright: tEditing("clips.filter.bright"), warm: tEditing("clips.filter.warm"), cool: tEditing("clips.filter.cool") };
  const zooms: Record<Zoom, string> = { none: t("zoom.none"), in: t("zoom.in"), out: t("zoom.out") };
  const captionNames: Record<Captions, string> = { off: t("captions.off"), box: t("captions.box"), plain: t("captions.plain"), big: t("captions.big") };
  const places: Record<Place, string> = { top: t("place.top"), middle: t("place.middle"), bottom: t("place.bottom") };
  const laid = cut ? layout(cut) : [];
  const under = shotAt(laid, now);
  const removeChosen = (label: string) => chosen && action(<><Trash2 className="h-3.5 w-3.5" aria-hidden="true" />{label}</>, () => { const id = chosen; setChosen(null); c.edit({ what: "remove", id }); }, "cut-remove", Boolean(shot && cut && cut.shots.length === 1));

  /** What the open tool asks, beside the frame. */
  const asks = cut && (
    <div className="flex flex-col gap-4" data-testid="cut-asks" data-tool={tool}>
      {tool === "select" && (shot ? (
        <>
          <PanelGroup label={t("speed")}>{SPEEDS.map((s) => pill(shot.speed === s, `${s}×`, () => c.edit({ what: "shot", id: shot.id, set: { speed: s } }), "cut-speed", String(s), media.find((m) => m.id === shot.media)?.kind === "photo"))}</PanelGroup>
          <PanelGroup label={t("zoom.title")}>{ZOOMS.map((z) => pill(shot.zoom === z, zooms[z], () => c.edit({ what: "shot", id: shot.id, set: { zoom: z } }), "cut-zoom", z))}</PanelGroup>
          {media.find((m) => m.id === shot.media)?.sound && slider(t("volume"), shot.volume, 1, (v) => c.edit({ what: "shot", id: shot.id, set: { volume: v } }), "cut-volume")}
          {slider(t("focus"), shot.focus, 1, (v) => c.edit({ what: "shot", id: shot.id, set: { focus: v } }), "cut-focus")}
          <div className="flex gap-2">
            <button type="button" aria-label={t("earlier")} disabled={busy !== null || cut.shots[0].id === shot.id} onClick={() => c.edit({ what: "move", id: shot.id, to: cut.shots.indexOf(shot) - 1 })} data-testid="cut-earlier" className="editor-pill"><ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" /></button>
            <button type="button" aria-label={t("later")} disabled={busy !== null || cut.shots.at(-1)!.id === shot.id} onClick={() => c.edit({ what: "move", id: shot.id, to: cut.shots.indexOf(shot) + 1 })} data-testid="cut-later" className="editor-pill"><ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" /></button>
          </div>
          {removeChosen(t("remove"))}
        </>
      ) : title ? (
        <>
          <PanelGroup label={t("place.title")}>{PLACES.map((p) => pill(title.place === p, places[p], () => c.edit({ what: "title", id: title.id, set: { place: p } }), "cut-place", p))}</PanelGroup>
          {action(<><Type className="h-3.5 w-3.5" aria-hidden="true" />{t("retype")}</>, () => { setTyping("title"); composer.current?.focus(); }, "cut-retype")}
          {removeChosen(t("remove"))}
        </>
      ) : sub ? (
        <>
          {action(<><Type className="h-3.5 w-3.5" aria-hidden="true" />{t("retype")}</>, () => { setTyping("sub"); composer.current?.focus(); }, "cut-retype")}
          {removeChosen(t("remove"))}
        </>
      ) : sound ? (
        <>
          {slider(t("volume"), sound.volume, 1, (v) => c.edit({ what: "sound", id: sound.id, set: { volume: v } }), "cut-volume")}
          {sound.role === "music" && <label className="flex items-center gap-2 text-[13px] text-body"><input type="checkbox" checked={sound.duck} disabled={busy !== null} onChange={(e) => c.edit({ what: "sound", id: sound.id, set: { duck: e.target.checked } })} data-testid="cut-duck" className="editor-switch-input" />{t("duck")}</label>}
          {removeChosen(t("remove"))}
        </>
      ) : <p className="text-[13px] leading-relaxed text-muted">{t("choose")}</p>)}
      {tool === "cut" && (
        <>
          {action(<><Scissors className="h-3.5 w-3.5" aria-hidden="true" />{t("cutHere", { time: clock(now) })}</>, () => { if (under) c.edit({ what: "split", id: under.shot.id, at: now - under.at }); }, "cut-split", !under)}
          {action(t("noSilences"), () => void c.tighten(), "cut-tighten", !media.some((m) => m.kind === "video" && m.sound))}
          <p className="text-[13px] leading-relaxed text-muted">{t("cutHint")}</p>
        </>
      )}
      {tool === "text" && (
        <>
          {action(<><Type className="h-3.5 w-3.5" aria-hidden="true" />{t("textHere", { time: clock(now) })}</>, () => { setChosen(null); setTyping("title"); composer.current?.focus(); }, "cut-add-title", total === 0)}
          <p className="text-[13px] leading-relaxed text-muted">{t("textHint")}</p>
        </>
      )}
      {tool === "subtitles" && (
        <>
          {listen && c.unheard.length > 0 && action(t("listen", { price: creditsText(c.unheard.reduce((n, m) => n + listenPrice(m.seconds), 0)) }), () => void c.subtitle(), "cut-listen")}
          {!listen && <p className="text-[13px] leading-relaxed text-muted">{t("errors.notConfigured")}</p>}
          <PanelGroup label={t("captions.title")}>{CAPTIONS.map((x) => pill(cut.captions === x, captionNames[x], () => c.edit({ what: "frame", captions: x }), "cut-captions", x, cut.subs.length === 0))}</PanelGroup>
          <p className="text-[13px] leading-relaxed text-muted">{cut.subs.length > 0 ? t("subtitleHint") : t("listenHint")}</p>
        </>
      )}
      {tool === "music" && (
        <>
          {action(<><Music className="h-3.5 w-3.5" aria-hidden="true" />{t("musicFile")}</>, () => musicPicker.current?.click(), "cut-music-file")}
          {action(t("musicMake"), () => { setTyping("music"); composer.current?.focus(); }, "cut-music-make")}
          <p className="text-[13px] leading-relaxed text-muted">{t("musicHint")}</p>
        </>
      )}
      {tool === "color" && (
        <PanelGroup label={shot ? t("lookOne") : t("lookAll")}>{FILTERS.map((f) => pill(shot ? shot.look === f : cut.shots.length > 0 && cut.shots.every((s) => s.look === f), looks[f], () => c.edit(shot ? { what: "shot", id: shot.id, set: { look: f } } : { what: "look", look: f }), "cut-look", f))}</PanelGroup>
      )}
    </div>
  );
  const TOOLS: [Tool, string, LucideIcon][] = [["select", t("tools.select"), MousePointer2], ["cut", t("tools.cut"), Scissors], ["text", t("tools.text"), Type], ["subtitles", t("tools.subtitles"), CaptionsIcon], ["music", t("tools.music"), Music], ["color", t("tools.color"), Palette]];
  const working = busy && (
    <p role="status" className="flex items-center gap-2 text-[13px] text-muted" data-testid="cut-working">
      <ThinkingIndicator size="sm" />
      {busy.what === "add" ? t("working.add") : busy.what === "think" ? t("working.think") : busy.what === "listen" ? t("working.listen", { percent: Math.round((busy.share ?? 0) * 100) }) : busy.what === "quiet" ? t("working.quiet") : busy.what === "music" ? t("working.music") : t("working.export", { percent: Math.round((busy.share ?? 0) * 100) })}
    </p>
  );

  const work = project && cut ? {
    title: cut.title || tNames("editing"),
    status: t("facts", { time: clock(total) }),
    primary: { label: busy?.what === "export" ? t("working.export", { percent: Math.round((busy.share ?? 0) * 100) }) : t("export", { size: cut.size }), disabled: busy !== null || total === 0, busy: busy?.what === "export", onClick: () => { player.current?.pause(); void c.exportVideo(); } },
    actions: (
      <>
        <button type="button" aria-label={t("undo")} disabled={c.past.length === 0 || busy !== null} onClick={c.undo} data-testid="cut-undo" className={`${ACTION} disabled:opacity-40`}><Undo2 className="h-4 w-4" aria-hidden="true" /></button>
        <MoreMenu
          label={t("versions.title")}
          backLabel={tShell("editor.more")}
          testId="cut-versions"
          icon={<History className="h-4 w-4" aria-hidden="true" />}
          items={project.versions.length === 0 ? [{ id: "none", label: t("versions.none"), disabled: true }] : project.versions.map((v, i) => ({ id: `${v.at}.${i}`, label: t("versions.before", { when: relative(v.at), what: v.why }), onSelect: () => c.restore(i), testId: "cut-version" }))}
        />
        <MoreMenu
          label={tShell("editor.more")}
          backLabel={tShell("editor.more")}
          testId="cut-more"
          items={[
            { id: "add", label: t("addFiles"), icon: <FilmIcon className="h-4 w-4" aria-hidden="true" />, onSelect: () => picker.current?.click(), testId: "cut-add-more" },
            ...(cut.subs.length > 0 ? [{ id: "srt", label: t("srt"), icon: <FileText className="h-4 w-4" aria-hidden="true" />, onSelect: () => c.save(new Blob([srtOf(cut)], { type: "application/x-subrip" }), "srt"), testId: "cut-srt" }] : []),
            ...(cut.chapters.length > 0 ? [{ id: "chapters", label: t("chapters"), icon: <FileText className="h-4 w-4" aria-hidden="true" />, onSelect: () => void navigator.clipboard.writeText(chaptersText(cut)).then(() => c.say("tool", t("copied")), () => c.say("tool", chaptersText(cut))), testId: "cut-chapters" }] : []),
            { id: "delete", label: t("delete"), icon: <Trash2 className="h-4 w-4" aria-hidden="true" />, onSelect: () => { if (window.confirm(t("deleteConfirm"))) void c.remove(project.id); }, testId: "cut-delete" },
          ]}
        />
      </>
    ),
    body: (
      <div className="flex w-full flex-1 flex-col gap-4 lg:flex-row lg:gap-6" data-testid="cut-stage">
        <div className="cut-rail max-lg:order-2" role="toolbar" aria-label={t("tools.title")}>
          {TOOLS.map(([id, label, Icon]) => (
            <button key={id} type="button" aria-pressed={tool === id} onClick={() => open(id)} data-testid="cut-tool" data-value={id} className="image-rail-tool"><Icon className="h-5 w-5" aria-hidden="true" />{label}</button>
          ))}
        </div>
        <div className="min-w-0 flex-1 max-lg:order-1">
          <CutPlayer ref={player} cut={cut} media={media} url={c.url} label={cut.title} onNow={setNow} onPlaying={setPlaying} />
        </div>
        <div className="cut-side max-lg:order-3">
          <div className="flex flex-col gap-3 max-lg:flex-row max-lg:items-center">
            <button type="button" onClick={() => player.current?.toggle()} disabled={total === 0} aria-label={playing ? t("pause") : t("play")} data-testid="cut-play" data-playing={playing} className="btn-outline justify-start gap-2.5 text-[13px] tabular-nums">
              {playing ? <Pause className="h-4 w-4 fill-current" aria-hidden="true" /> : <Play className="h-4 w-4 fill-current" aria-hidden="true" />}
              <span dir="ltr">{`${clock(now)} / ${clock(total)}`}</span>
            </button>
            <span className="editor-tag w-fit">{t("fast")}</span>
          </div>
          <p className="text-[13px] leading-relaxed text-muted max-lg:hidden">{t("onDevice")}</p>
          {working}
          {/* On a phone the conversation is its own view: what was said last is told here too. */}
          {!busy && lastSaid && <p className="text-[13px] leading-relaxed text-body lg:hidden" data-testid="cut-said">{lastSaid}</p>}
          {asks}
          <div className="cut-rest">
            <PanelGroup label={t("ratio")}>{CUT_RATIOS.map((r) => pill(cut.ratio === r, r, () => c.edit({ what: "frame", ratio: r }), "cut-ratio", r))}</PanelGroup>
            <PanelGroup label={t("size")}>{CUT_SIZES.map((s) => pill(cut.size === s, s, () => c.edit({ what: "frame", size: s as CutSize }), "cut-size", s))}</PanelGroup>
          </div>
        </div>
      </div>
    ),
    dock: (
      <CutTimeline
        cut={cut}
        media={media}
        now={now}
        chosen={chosen}
        disabled={busy !== null}
        onChoose={(id) => { setChosen((was) => (was === id ? null : id)); setTyping(null); setTool("select"); const l = laid.find((x) => x.shot.id === id); if (l && (now < l.at || now >= l.at + l.seconds)) player.current?.seek(l.at + 0.01); }}
        onSeek={(s) => player.current?.seek(s)}
        onEdit={(e) => c.edit(e)}
      />
    ),
  } : null;

  return (
    <>
      <input ref={picker} type="file" multiple accept={MEDIA_ACCEPT} className="sr-only" tabIndex={-1} aria-hidden="true" data-testid="cut-files" onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; if (files.length > 0) void take(files); }} />
      <input ref={musicPicker} type="file" accept="audio/*" className="sr-only" tabIndex={-1} aria-hidden="true" data-testid="cut-music" onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; if (files.length > 0) void c.add(files); }} />
      <ToolShell
        ref={composer}
        name={tNames("editing")}
        turns={c.turns}
        working={busy && !work ? working : null}
        placeholder={typing === "title" ? t("sayTitle") : typing === "sub" ? t("saySub") : typing === "music" ? t("sayMusic") : chosen ? tShell("editor.changeThis") : project ? t("change") : t("placeholder")}
        sending={busy !== null && busy.what !== "add"}
        onSend={send}
        onStop={c.stop}
        onLengthChange={setLength}
        attach={{ accept: MEDIA_ACCEPT, label: t("addFiles"), onFiles: (files) => void take(files) }}
        options={work ? [] : [
          choice("kind", t("kind.title"), kind, [["montage", t("kind.montage")], ["clips", t("kind.clips")]], (v) => setKind(v as "montage" | "clips")),
          choice("ratio", t("ratio"), ratio, CUT_RATIOS.map((r) => [r, r]), (v) => setRatio(v as CutRatio)),
        ]}
        empty={{
          heading: t("heading"),
          why: t("why"),
          examples: [],
          below: <button type="button" onClick={() => picker.current?.click()} data-testid="cut-add" className="btn-outline"><FilmIcon className="h-4 w-4" aria-hidden="true" />{t("addFiles")}</button>,
        }}
        footer={
          <>
            {(chosenName || typing) && <ChosenBox label={typing === "title" && !title ? t("textHere", { time: clock(now) }) : typing === "music" ? t("tools.music") : (chosenName ?? "")} onClear={() => { if (typing) setTyping(null); else setChosen(null); }} />}
            {busy === null && askPrice !== null && <FieldCost text={tEstimate("approx", { count: askPrice })}><span className="text-xs text-muted">{creditsText(askPrice)}</span></FieldCost>}
          </>
        }
        history={{
          open: historyOpen,
          onToggle: () => setHistoryOpen((v) => !v),
          onNew: () => { c.close(); c.setTurns([]); composer.current?.focus(); },
          newLabel: t("new"),
          column: <ShellHistoryColumn rows={c.list.map((x) => ({ id: x.id, title: x.cut.title || "·", status: relative(x.updatedAt) }))} activeId={project?.id ?? null} onOpen={(id) => { void c.openProject(id); if (window.innerWidth < 768) setHistoryOpen(false); }} onDelete={c.remove} onNavigate={() => { if (window.innerWidth < 768) setHistoryOpen(false); }} />,
        }}
        work={work}
        onCloseWork={c.close}
      />
    </>
  );
}
