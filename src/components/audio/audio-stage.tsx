"use client";

import { useNotAllowed } from "@/components/safety/use-not-allowed";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { arrived, tie } from "@/lib/origin/carry";
import { readThing } from "@/lib/origin/origin";
import { useLocale, useTranslations } from "next-intl";
import { ArrowDownToLine, ChevronDown, Scissors, Trash2, X } from "lucide-react";
import { AudioShell } from "@/components/audio/audio-shell";
import { AvatarsShell } from "@/components/avatars/avatars-shell";
import { SpeechPlayer } from "@/components/audio/speech-player";
import { VoicePicker, useVoices } from "@/components/audio/voice-picker";
import type { ChatComposerHandle } from "@/components/chat/chat-composer";
import { LargeActionConfirm } from "@/components/credits/cost-estimate";
import { useCredits } from "@/components/credits/credits-context";
import { PanelGroup, PanelPrice } from "@/components/shell/editor-shell";
import { FieldCost, useEditorShell } from "@/components/shell/editor-shell-context";
import { MoreMenu } from "@/components/shell/more-menu";
import { ShellHistoryColumn } from "@/components/shell/shell-history-column";
import { ChosenBox, OPTION, ToolShell, type ShellTurn } from "@/components/shell/tool-shell";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { SequencePlayer } from "@/components/video/sequence-player";
import { creditsForRealCostOnRate, needsLargeActionConfirmation, usdToEur } from "@/lib/billing/credit-formula";
import { SOURCE_WORDS, type SourceSeen } from "@/lib/footage/source-words";
import { estimateForAction } from "@/lib/billing/estimate";
import { DEFAULTS } from "@/lib/billing/pricing-config";
import { peaksOf, wavBytes } from "@/lib/audio/render";
import { joinScenes } from "@/lib/footage/join";
import { joinMp3 } from "@/lib/footage/mp3";
import { CLIP_MODES, CLIP_SIZES, clock, isBusy, type ClipMode, type ClipSize, type Take } from "@/lib/footage/plan";
import { AVATAR_RATIOS, AVATAR_SECONDS, BACKDROP_IDS, PODCAST_MINUTES, PRESENTER_IDS, SPEECH_STYLES, VOICE_SECONDS, clipRev, clipSeconds, gapAfter, speechChangeMessage, speechChangeSystem, speechSystem, speechUsd, spokenOf, timesOf, type Avatar, type Backdrop, type Presenter, type SpeechEdit, type SpeechKind, type SpeechPlan, type SpeechStyle, type Voice } from "@/lib/footage/speech";
import { WRITER_MODEL, askMessage } from "@/lib/footage/words";
import { useFormatRelativeTime } from "@/lib/use-relative-time";
import { WorkController, stopWork } from "@/lib/work/client";

/**
 * AUDIO ON THE APPROVED SCREEN (docs/design/approved/19-Audio.png), behind the switch
 * "audio-stage": a voice-over or a podcast for two, as lines that are read before they are
 * paid for. The sound plays as one; a line that is pressed plays from there and is what
 * the field changes; only that line is spoken again. The file is put together here, from
 * the lines as they came, with the label that says AI made it (lib/footage/mp3.ts).
 *
 * Cleaning a recording, music and sound effects are the tool's other kinds, as before
 * (components/audio/audio-shell.tsx).
 *
 * AND AVATARS (docs/design/approved/18-Avatars.png, "avatar-stage"), which is this screen
 * with somebody saying the lines: `avatar` carries what a second of them costs. The lines
 * are spoken first and can be heard; the white button then films each of them.
 */
export type SpeechProject = { id: string; kind: SpeechKind; title: string; plan: SpeechPlan; takes: Take[]; updatedAt: string };
/** The account's own rate, for the same sum the server does (lib/images/paid-picture.ts mediaCredits). */
export type SpeechRate = { margin: number; creditPriceEur: number; usdToEurRate: number };
type Kind = SpeechKind | "other";
/** In credits, on this account: one clip of a presenter of so many seconds, in each quality and size. */
export type TalkingPrices = Record<ClipMode, Record<ClipSize, number[]>>;
type Busy = "write" | "change" | "speak" | "film" | "file" | null;
type Sound = { key: string; bytes: Uint8Array<ArrayBuffer>; url: string; peaks: number[]; seconds: number };

/** Its shape, and not how loud it is: a quiet voice has one too. */
const loudest = (peaks: number[]) => { const most = Math.max(...peaks, 0.01); return peaks.map((p) => p / most); };

export function AudioStage({ rate, avatar: filmPrices = null, initialList, initialId = null, from: opened = null }: { /** A document of theirs to be said aloud in short (the switch "listen-doc"). */ from?: SourceSeen | null; rate: SpeechRate; avatar?: TalkingPrices | null; initialList: { id: string; title: string; updatedAt: string }[]; initialId?: string | null }) {
  const t = useTranslations("dashboard.speech");
  const tNames = useTranslations("dashboard.tools.names");
  const tImages = useTranslations("dashboard.images");
  const tShell = useTranslations("dashboard.toolShell");
  const tCommon = useTranslations("common");
  const tSteps = useTranslations("aiSteps");
  const tEstimate = useTranslations("credits.estimate");
  const locale = useLocale();
  const editor = useEditorShell();
  const relative = useFormatRelativeTime();
  const voices = useVoices();
  const { credits, isAdmin, planSlug, accountCreditPriceEur, refresh: refreshCredits } = useCredits();
  const composer = useRef<ChatComposerHandle>(null);
  const abort = useRef<AbortController | null>(null);

  const avatars = filmPrices !== null;
  const [kind, setKind] = useState<Kind>(avatars ? "avatar" : "voice");
  const [exact, setExact] = useState(false);
  const [seconds, setSeconds] = useState<number>(avatars ? 30 : 60);
  const [who, setWho] = useState<Pick<Avatar, "presenter" | "backdrop" | "ratio">>({ presenter: "p1", backdrop: "shop", ratio: "16:9" });
  const [at, setAt] = useState<string | null>(null);
  const [share, setShare] = useState(0);
  const [minutes, setMinutes] = useState<number>(5);
  const [style, setStyle] = useState<SpeechStyle>("calm");
  const [picked, setPicked] = useState<(Voice | null)[]>([null, null]);
  const [list, setList] = useState(initialList);
  const [project, setProject] = useState<SpeechProject | null>(null);
  const [turns, setTurns] = useState<ShellTurn[]>([]);
  const [busy, setBusy] = useState<Busy>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [format, setFormat] = useState<"mp3" | "wav">("mp3");
  const [sound, setSound] = useState<Sound | null>(null);
  const [now, setNow] = useState(0);
  const [seekTo, setSeekTo] = useState<{ at: number; n: number } | null>(null);
  const [confirming, setConfirming] = useState<{ credits: number; go: () => void } | null>(null);
  const [length, setLength] = useState(0);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [from, setFrom] = useState(opened);
  // What is usually wanted of it is already in the field, to be sent as it is or changed.
  useEffect(() => { if (opened) composer.current?.setText(t("from.ask")); /* eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the address it was opened with */ }, []);

  const say = (role: "user" | "tool", text: string) => { if (text) setTurns((all) => [...all, { id: `${role}${all.length}`, role, text }]); };
  const creditsText = (n: number) => t("credits", { count: n });
  const config = { ...DEFAULTS, usdToEurRate: rate.usdToEurRate };
  const speechPrice = (characters: number) => (characters === 0 ? 0 : creditsForRealCostOnRate(usdToEur(speechUsd(characters), config), rate.creditPriceEur, config, rate.margin));
  const withConfirm = (price: number, go: () => void) => { if (needsLargeActionConfirmation(price, DEFAULTS)) setConfirming({ credits: price, go }); else go(); };

  const plan = project?.plan ?? null;
  const spoken = useMemo(() => (plan && project ? spokenOf(plan, project.takes) : new Map<string, Take>()), [plan, project]);
  const times = plan ? timesOf(plan, spoken) : { starts: [], total: 0 };
  const line = plan?.lines.find((l) => l.id === chosen) ?? null;
  const left = plan ? plan.lines.filter((l) => !spoken.has(l.id)) : [];
  const price = speechPrice(left.reduce((n, l) => n + l.text.length, 0));
  // -- a presenter's clips: of this line, of this presenter --
  const cast = plan?.avatar ?? null;
  const clipOf = (l: { id: string }, test: (x: Take) => boolean): Take | null => { const full = plan?.lines.find((x) => x.id === l.id); return (cast && full && project?.takes.find((x) => x.kind === "clip" && x.scene === full.id && x.rev === clipRev(full, cast) && test(x))) || null; };
  const filmed = plan && cast ? plan.lines.filter((l) => clipOf(l, (x) => x.status === "ready")) : [];
  const unfilmed = plan && cast ? plan.lines.filter((l) => !clipOf(l, (x) => x.status === "ready" || isBusy(x))) : [];
  const filming = Boolean(cast && project?.takes.some((x) => x.kind === "clip" && isBusy(x)));
  const filmPrice = cast && filmPrices ? unfilmed.reduce((n, l) => n + (filmPrices[cast.mode][cast.size][clipSeconds(spoken.get(l.id)?.ms ?? 5000)] ?? 0), 0) : 0;

  // -- the sound of it, put together from the lines that have been spoken --
  const key = plan ? plan.lines.map((l) => spoken.get(l.id)?.id ?? "").join() : "";
  const files = useRef(new Map<string, Uint8Array>());
  useEffect(() => {
    if (!project || !plan || spoken.size === 0) { setSound(null); return; }
    let live = true;
    void (async () => {
      const ready = plan.lines.map((l, i) => ({ take: spoken.get(l.id), gapMs: gapAfter(plan, i) })).filter((x): x is { take: Take; gapMs: number } => Boolean(x.take?.url));
      await Promise.all(ready.map(async ({ take }) => { if (!files.current.has(take.id)) files.current.set(take.id, new Uint8Array(await (await fetch(take.url!)).arrayBuffer())); }));
      const bytes = joinMp3(ready.map(({ take, gapMs }) => ({ bytes: files.current.get(take.id)!, gapMs })), project.title);
      if (!live || !bytes) return;
      const heard = await new OfflineAudioContext(1, 1, 44_100).decodeAudioData(bytes.slice().buffer).catch(() => null);
      if (!live) return;
      const url = URL.createObjectURL(new Blob([bytes], { type: "audio/mpeg" }));
      setSound((was) => { if (was) URL.revokeObjectURL(was.url); return { key, bytes, url, peaks: heard ? loudest(peaksOf([heard.getChannelData(0)])) : Array.from({ length: 96 }, () => 0.3), seconds: heard?.duration ?? times.total / 1000 }; });
    })().catch(() => { if (live) say("tool", t("errors.offline")); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- put together again when a take is another one, and not at every render
  }, [key, project?.id]);

  const notAllowed = useNotAllowed();
  function refusal(data: Record<string, unknown> | null): string {
    const not = notAllowed(data);
    if (not) return not;
    switch (String(data?.code ?? "")) {
      case "too_short": return t("errors.tooShort");
      case "no_document": return t("errors.noDocument");
      case "too_long": return t("errors.tooLong", { limit: Number(data?.limit ?? 0) });
      case "insufficient_credits": return t("errors.credits");
      case "rate_limited":
      case "bypass_ceiling": return t("errors.busy");
      case "not_configured": return t("errors.notConfigured");
      case "declined": return String(data?.why ?? "");
      case "refused": return t("errors.refused");
      case "price_changed": return t("errors.price", { count: Number(data?.credits ?? 0) });
      case "voice_gone": return t("errors.voiceGone");
      case "stopped": return tSteps("stopped");
      case "ai_unavailable": return t("errors.unavailable");
      default: return t("errors.failed");
    }
  }
  function put(next: SpeechProject) {
    setProject(next);
    setList((all) => [{ id: next.id, title: next.title, updatedAt: next.updatedAt }, ...all.filter((x) => x.id !== next.id)]);
  }
  async function call(url: string, body: Record<string, unknown>, what: NonNullable<Busy>): Promise<Record<string, unknown> | null> {
    setBusy(what);
    const controller = new WorkController();
    abort.current = controller;
    try {
      const response = await fetch(url, { method: "POST", headers: controller.headers({ "Content-Type": "application/json" }), signal: controller.signal, body: JSON.stringify({ ...body, locale }) });
      const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      void refreshCredits();
      if (response.ok && data?.ok) { if (data.project) put(data.project as SpeechProject); return data; }
      say("tool", refusal(data));
      return null;
    } catch {
      say("tool", controller.signal.aborted ? tSteps("stopped") : t("errors.offline"));
      return null;
    } finally {
      if (abort.current === controller) abort.current = null;
      setBusy(null);
    }
  }
  // What is being filmed is asked about while there is any.
  const openId = project?.id ?? null;
  useEffect(() => {
    if (!openId || !filming) return;
    let live = true;
    const timer = setInterval(async () => {
      const data = await fetch(`/api/speech/${openId}`).then((r) => r.json()).catch(() => null);
      if (!live || !data?.ok) return;
      setProject((was) => (was?.id === openId ? (data.project as SpeechProject) : was));
      if (!(data.project as SpeechProject).takes.some(isBusy)) void refreshCredits();
    }, 3500);
    return () => { live = false; clearInterval(timer); };
  }, [openId, filming, refreshCredits]);
  async function open(id: string) {
    const data = await fetch(`/api/speech/${id}`).then((r) => r.json()).catch(() => null);
    if (!data?.ok) return say("tool", t("errors.failed"));
    setProject(data.project as SpeechProject);
    setTurns([]);
    setChosen(null);
    setTyping(false);
  }
  useEffect(() => { if (initialId) void open(initialId); /* eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the address it was opened with */ }, [initialId]);
  async function edit(change: SpeechEdit) {
    if (!project) return;
    const data = await fetch(`/api/speech/${project.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ edit: change }) }).then((r) => r.json()).catch(() => null);
    if (data?.ok) put(data.project as SpeechProject);
    else say("tool", t("errors.failed"));
  }
  async function remove(id: string) {
    const data = await fetch(`/api/speech/${id}`, { method: "DELETE" }).then((r) => r.json()).catch(() => null);
    if (!data?.ok) return say("tool", t("errors.failed"));
    setList((all) => all.filter((x) => x.id !== id));
    if (project?.id === id) close();
  }
  function close() {
    setProject(null);
    setChosen(null);
    setTyping(false);
  }

  const estimate = (action: "speechWrite" | "speechChange", chars: number) => estimateForAction(action, { model: WRITER_MODEL, inputChars: chars, planSlug }, DEFAULTS, accountCreditPriceEur ?? undefined).estimatedCredits;
  const draft = "x".repeat(length);
  const askPrice = typing ? null
    : plan ? estimate("speechChange", speechChangeSystem("en", line).length + speechChangeMessage(plan, draft).length) + (line && spoken.has(line.id) ? speechPrice(Math.max(line.text.length, 80)) : 0)
      : exact && kind !== "podcast" ? null
        : estimate("speechWrite", speechSystem({ kind: kind === "other" ? "voice" : kind, language: "en", seconds: kind === "podcast" ? minutes * 60 : seconds, style, names: ["Aaaa", "Bbbb"] }).length + askMessage(draft).length + (from ? from.chars + SOURCE_WORDS : 0));

  async function speakAll() {
    if (!project) return;
    const data = await call(`/api/speech/${project.id}/speak`, { credits: price }, "speak");
    if (!data) return;
    say("tool", Number(data.made) < Number(data.asked) ? t("partly", { made: Number(data.made), asked: Number(data.asked) }) : t("spoken"));
  }
  async function film() {
    if (!project) return;
    const data = await call(`/api/speech/${project.id}/film`, { credits: filmPrice }, "film");
    if (data) say("tool", t("avatar.filming"));
  }
  async function downloadVideo() {
    if (!project || !plan || !cast) return;
    setBusy("file");
    setShare(0);
    const controller = new AbortController();
    abort.current = controller;
    try {
      const made = await joinScenes({ scenes: plan.lines.map((l) => { const c = clipOf(l, (x) => x.status === "ready"); return { picture: null, clip: c?.url ?? null, seconds: c?.seconds ?? 5, words: "" }; }).filter((s) => s.clip), ratio: cast.ratio, size: cast.size, sound: true, music: null, signal: controller.signal, onProgress: setShare });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(made.blob);
      a.download = `${name}.${made.ext}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } catch {
      say("tool", controller.signal.aborted ? tSteps("stopped") : t("errors.failed"));
    } finally {
      abort.current = null;
      setBusy(null);
    }
  }
  function send(text: string) {
    if (busy) return;
    if (typing && line) { void edit({ what: "line", id: line.id, text }); setTyping(false); return; }
    say("user", text);
    if (plan && project) {
      return void call(`/api/speech/${project.id}/change`, { said: text, line: line?.id, again: Boolean(line && spoken.has(line.id)) }, "change").then((data) => { if (data) say("tool", data.unspoken ? `${String(data.reply ?? "")} ${refusal({ code: data.unspoken })}`.trim() : String(data.reply ?? "") || t("changed")); });
    }
    const speechKind: SpeechKind = kind === "other" ? "voice" : kind;
    void call("/api/speech", { kind: speechKind, style, exact: exact && speechKind !== "podcast", ...(from && !exact ? { from: from.key } : {}), ...(speechKind === "avatar" ? { avatar: who } : {}), said: text, seconds: speechKind === "podcast" ? minutes * 60 : seconds, voices: picked.filter((v): v is Voice => v !== null).map((v) => v.id) }, "write").then((data) => { const of = from && !exact ? readThing(from.key) : null; if (data) { setFrom(null); setChosen(null); const made = (data.project as { id?: string } | undefined)?.id; if (made) { if (of) tie({ kind: speechKind === "avatar" ? "avatars" : "audio", id: made }, of); else arrived({ kind: speechKind === "avatar" ? "avatars" : "audio", id: made }, text); } say("tool", String(data.reply ?? "") || t("written")); } });
  }
  const name = project ? project.title.replace(/[^\p{L}\p{M}\p{N} _-]+/gu, "").trim().slice(0, 60) || "audio" : "audio";
  async function download() {
    if (!sound) return;
    setBusy("file");
    try {
      let blob = new Blob([sound.bytes], { type: "audio/mpeg" });
      if (format === "wav") {
        const heard = await new OfflineAudioContext(2, 1, 44_100).decodeAudioData(sound.bytes.slice().buffer);
        blob = new Blob([wavBytes(Array.from({ length: heard.numberOfChannels }, (_, i) => heard.getChannelData(i)), heard.sampleRate)], { type: "audio/wav" });
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${name}.${format}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch {
      say("tool", t("errors.failed"));
    } finally {
      setBusy(null);
    }
  }

  const kinds: Record<Kind, string> = { voice: t("kind.voice"), podcast: t("kind.podcast"), avatar: t("kind.avatar"), other: avatars ? t("kind.drawn") : t("kind.other") };
  if (kind === "other" && avatars) return <AvatarsShell leading={<button type="button" onClick={() => setKind("avatar")} className={OPTION} data-testid="avatar-back">{kinds.avatar}</button>} />;
  if (kind === "other") return <AudioShell leading={<button type="button" onClick={() => setKind("voice")} className={OPTION} data-testid="audio-speech-back">{kinds.voice}</button>} />;

  const styles: Record<SpeechStyle, string> = { calm: t("style.calm"), lively: t("style.lively"), formal: t("style.formal") };
  const pill = (on: boolean, label: ReactNode, press: () => void, testId: string, value: string, disabled = false) => (
    <button key={value} type="button" aria-pressed={on} disabled={busy !== null || disabled} onClick={press} data-testid={testId} data-value={value} className="editor-pill disabled:opacity-40">{label}</button>
  );
  const choice = (id: string, label: string, value: string, all: [string, string][], press: (v: string) => void) => (
    <label key={id} className={`${OPTION} relative`}>
      <span className="max-sm:sr-only">{label}</span>
      <select value={value} onChange={(e) => press(e.target.value)} data-testid={`speech-pick-${id}`} className="pick-select">
        {all.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
      </select>
      <ChevronDown className="pointer-events-none absolute end-2.5 h-3.5 w-3.5" aria-hidden="true" />
    </label>
  );
  const voiceOf = (i: 0 | 1): Voice | null => plan?.voices[i] ?? picked[i] ?? (i === 0 ? voices?.[0] : voices?.find((v) => v.id !== (picked[0] ?? voices[0])?.id && v.gender !== (voices.find((x) => x.id === picked[0]?.id) ?? voices[0])?.gender)) ?? null;
  const two = plan ? plan.kind === "podcast" : kind === "podcast";
  const pickers = (
    <PanelGroup label={t("voices.title")} hint={t("voices.only")}>
      <div className="flex w-full flex-col gap-2">
        {([0, 1] as const).slice(0, two ? 2 : 1).map((i) => (
          <VoicePicker key={i} label={t("voices.nth", { n: i + 1 })} voices={voices} value={voiceOf(i)} disabled={busy !== null} onChange={(v) => { if (plan) void edit({ what: "voice", who: i, voice: { id: v.id, name: v.name } }); else setPicked((was) => was.map((x, n) => (n === i ? { id: v.id, name: v.name } : x))); }} />
        ))}
      </div>
    </PanelGroup>
  );

  const shown = cast ?? who;
  const backdrops: Record<Backdrop, string> = { shop: t("avatar.backdrops.shop"), plain: t("avatar.backdrops.plain"), office: t("avatar.backdrops.office"), kitchen: t("avatar.backdrops.kitchen") };
  const pickWho = (more: Partial<typeof who>) => { if (plan) void edit({ what: "avatar", ...more }); else setWho((was) => ({ ...was, ...more })); };
  const presenters = avatars && (
    <>
      <PanelGroup label={t("avatar.presenter")}>
        {PRESENTER_IDS.map((p: Presenter, i) => (
          <button key={p} type="button" aria-pressed={shown.presenter === p} aria-label={t("avatar.nth", { n: i + 1 })} disabled={busy !== null || filming} onClick={() => pickWho({ presenter: p })} data-testid="avatar-presenter" data-value={p} className="image-thumb h-16 w-[3.25rem]">
            {/* eslint-disable-next-line @next/next/no-img-element -- drawn once by the server and kept; next/image would proxy and cache it again */}
            <img src={`/api/speech/presenters/${p}?side=small`} alt="" loading="lazy" className="h-full w-full object-cover" />
          </button>
        ))}
      </PanelGroup>
      <PanelGroup label={t("avatar.backdrop")}>{BACKDROP_IDS.map((b) => pill(shown.backdrop === b, backdrops[b], () => pickWho({ backdrop: b }), "avatar-backdrop", b, filming))}</PanelGroup>
      <PanelGroup label={t("avatar.ratio")}>{AVATAR_RATIOS.map((r) => pill(shown.ratio === r, r, () => pickWho({ ratio: r }), "avatar-ratio", r, filming))}</PanelGroup>
    </>
  );
  const panel = plan && (
    <>
      {presenters}
      {pickers}
      <PanelGroup label={t("style.title")}>{SPEECH_STYLES.map((s) => pill(plan.style === s, styles[s], () => void edit({ what: "style", style: s }), "speech-style", s))}</PanelGroup>
      {cast
        ? <PanelGroup label={t("avatar.quality")}>{CLIP_MODES.map((m) => pill(cast.mode === m, m === "normal" ? t("avatar.normal") : t("avatar.high"), () => void edit({ what: "avatar", mode: m }), "avatar-quality", m, filming))}{CLIP_SIZES.map((z) => pill(cast.size === z, z, () => void edit({ what: "avatar", size: z }), "avatar-size", z, filming))}</PanelGroup>
        : <PanelGroup label={t("file")}>{(["mp3", "wav"] as const).map((f) => pill(format === f, f.toUpperCase(), () => setFormat(f), "speech-format", f))}</PanelGroup>}
      <PanelPrice
        rows={[
          { label: t("priceOf", { time: clock(times.total / 1000) }), value: left.length === 0 ? t("paid") : creditsText(price) },
          ...(cast ? [{ label: t("avatar.priceFilm"), value: unfilmed.length === 0 ? t("paid") : left.length > 0 ? t("avatar.afterVoice") : creditsText(filmPrice) }] : []),
          { label: tImages("panel.have"), value: isAdmin ? tCommon("creditsUnlimited") : credits === null ? "…" : creditsText(credits) },
        ]}
        note={t("marked")}
      />
    </>
  );
  const working = busy && (busy !== "file" || avatars) && (
    <p role="status" className="flex items-center justify-center gap-2 text-sm text-muted" data-testid="speech-working">
      <ThinkingIndicator size="sm" />
      {busy === "write" ? t("working.write") : busy === "change" ? t("working.change") : busy === "film" ? t("avatar.filming") : busy === "file" ? t("working.file", { percent: Math.round(share * 100) }) : t("working.speak")}
    </p>
  );
  const playingLine = plan && sound && left.length === 0 ? plan.lines.findLast((_, i) => times.starts[i] / 1000 <= now + 0.05)?.id : null;

  const work = project && plan ? {
    title: project.title,
    status: cast ? t("avatar.facts", { time: clock(times.total / 1000), ratio: cast.ratio }) : null,
    controls: cast ? undefined : (
      <div className="editor-seg" role="group" aria-label={t("kind.title")}>
        {(["voice", "podcast"] as const).map((k) => <button key={k} type="button" aria-pressed={plan.kind === k} onClick={() => { if (plan.kind !== k) { close(); setKind(k); } }} data-testid="speech-tab" data-value={k} className="editor-seg-option">{kinds[k]}</button>)}
        <button type="button" aria-pressed={false} onClick={() => { close(); setKind("other"); }} data-testid="speech-tab" data-value="other" className="editor-seg-option">{t("kind.clean")}</button>
      </div>
    ),
    primary: left.length > 0
      ? { label: t("speak", { count: left.length, price: creditsText(price) }), busy: busy === "speak", disabled: busy !== null, onClick: () => withConfirm(price, () => void speakAll()) }
      : cast
        ? filmed.length === plan.lines.length
          ? { label: t("avatar.download"), icon: <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />, busy: busy === "file", disabled: busy !== null, onClick: () => void downloadVideo() }
          : { label: filming && unfilmed.length === 0 ? t("avatar.underway", { done: filmed.length, count: plan.lines.length }) : t("avatar.make", { price: creditsText(filmPrice) }), busy: busy === "film", disabled: busy !== null || unfilmed.length === 0, onClick: () => withConfirm(filmPrice, () => void film()) }
      : { label: t("download", { format: format.toUpperCase() }), icon: <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />, busy: busy === "file", disabled: busy !== null || !sound, onClick: () => void download() },
    actions: (
      <>
        {left.length === 0 && !cast && <button type="button" onClick={() => window.location.assign(`/dashboard/editing?speech=${project.id}`)} data-testid="speech-editing" className="btn-outline max-lg:hidden">{t("toEditing")}</button>}
        <MoreMenu
          label={tShell("editor.more")}
          backLabel={tShell("editor.more")}
          testId="speech-more"
          items={[
            ...(left.length === 0 && !cast ? [{ id: "editing", label: t("toEditing"), icon: <Scissors className="h-4 w-4" aria-hidden="true" />, onSelect: () => window.location.assign(`/dashboard/editing?speech=${project.id}`), testId: "speech-to-editing" }] : []),
            { id: "delete", label: t("delete"), icon: <Trash2 className="h-4 w-4" aria-hidden="true" />, onSelect: () => { if (window.confirm(t("deleteConfirm"))) void remove(project.id); }, testId: "speech-delete" },
          ]}
        />
      </>
    ),
    panel,
    body: (
      <div className="mx-auto flex w-full max-w-[760px] flex-1 flex-col gap-5" data-testid="speech-stage">
        {cast && (
          <SequencePlayer
            label={project.title}
            ratio={cast.ratio}
            sound
            at={at ?? plan.lines[0].id}
            onAt={setAt}
            scenes={plan.lines.map((l) => { const busyOne = clipOf(l, isBusy), bad = clipOf(l, (x) => x.status === "failed" || x.status === "refused"), good = clipOf(l, (x) => x.status === "ready"); return { id: l.id, title: l.text, seconds: good?.seconds ?? clipSeconds(spoken.get(l.id)?.ms ?? 5000), picture: `/api/speech/presenters/${cast.presenter}?backdrop=${cast.backdrop}&ratio=${encodeURIComponent(cast.ratio)}`, clip: good?.url ?? null, words: "", note: busyOne ? t("avatar.making") : bad && !good ? (bad.status === "refused" ? t("errors.refused") : t("avatar.failed")) : null }; })}
          />
        )}
        {cast && (!sound || filmed.length === plan.lines.length) ? null : sound ? <SpeechPlayer src={sound.url} peaks={sound.peaks} seconds={sound.seconds} onTime={setNow} seekTo={seekTo} /> : <div className="speech-player text-sm text-muted" data-testid="speech-silent">{t("notYet")}</div>}
        {working}
        <h3 className="text-[13px] font-medium text-muted">{t("script", { count: plan.lines.length })}</h3>
        <ol className="flex flex-col gap-1.5" data-testid="speech-lines">
          {plan.lines.map((l, i) => (
            <li key={l.id}>
              <button type="button" aria-pressed={chosen === l.id} aria-current={playingLine === l.id ? "true" : undefined} onClick={() => { setChosen((was) => (was === l.id ? null : l.id)); setTyping(false); setAt(l.id); if (sound && left.length === 0) setSeekTo({ at: times.starts[i] / 1000, n: Date.now() }); }} data-testid="speech-line" data-value={l.id} data-spoken={spoken.has(l.id)} className="speech-line">
                {cast && <span className="w-4 shrink-0 text-[13px] tabular-nums text-muted">{i + 1}</span>}
                {two && <span className="w-20 shrink-0 truncate text-[13px] font-semibold text-foreground">{plan.voices[l.who].name}</span>}
                <span dir="auto" className="min-w-0 flex-1 text-start">{l.text}</span>
                <span className="flex shrink-0 items-center gap-1.5 text-[13px] tabular-nums text-muted" dir="ltr">{!spoken.has(l.id) && sound && <span className="text-xs">{t("unspoken")}</span>}{clock(times.starts[i] / 1000)}</span>
              </button>
              {chosen === l.id && (
                <div className="flex flex-wrap gap-2 px-3 py-2" role="toolbar" aria-label={t("lineN", { n: i + 1 })} data-testid="speech-toolbox">
                  <button type="button" aria-pressed={typing} onClick={() => { setTyping((v) => !v); composer.current?.focus(); }} data-testid="speech-type" className={OPTION}>{t("typeIt")}</button>
                  {two && <button type="button" disabled={busy !== null} onClick={() => void edit({ what: "line", id: l.id, who: l.who === 0 ? 1 : 0 })} data-testid="speech-who" className={OPTION}>{t("giveTo", { name: plan.voices[l.who === 0 ? 1 : 0].name })}</button>}
                  <button type="button" disabled={busy !== null || plan.lines.length === 1} onClick={() => { setChosen(null); void edit({ what: "remove", id: l.id }); }} data-testid="speech-remove" className={OPTION}><X className="h-3.5 w-3.5" aria-hidden="true" />{t("removeLine")}</button>
                </div>
              )}
            </li>
          ))}
        </ol>
        {!editor && <div className="flex w-full max-w-md flex-col gap-4">{panel}</div>}
      </div>
    ),
  } : null;

  return (
    <ToolShell
      ref={composer}
      name={tNames(avatars ? "avatars" : "audio")}
      turns={turns}
      working={busy && !work ? working : null}
      placeholder={plan ? (typing ? t("sayExactly") : line ? tShell("editor.changeThis") : t("change")) : exact && kind !== "podcast" ? t("paste") : kind === "avatar" ? t("avatar.placeholder") : kind === "podcast" ? t("placeholderPodcast") : t("placeholder")}
      sending={busy !== null}
      onSend={send}
      onStop={() => stopWork(abort.current)}
      onLengthChange={setLength}
      options={work ? [] : [
        choice("kind", tImages("design.kind"), kind, (avatars ? (["avatar", "other"] as const) : (["voice", "podcast", "other"] as const)).map((k) => [k, kinds[k]]), (v) => setKind(v as Kind)),
        kind === "podcast"
          ? choice("minutes", t("length"), String(minutes), PODCAST_MINUTES.map((m) => [String(m), t("minutes", { count: m })]), (v) => setMinutes(Number(v)))
          : choice("seconds", t("length"), exact ? "exact" : String(seconds), [...(avatars ? AVATAR_SECONDS : VOICE_SECONDS).map((s) => [String(s), s < 60 ? t("seconds", { count: s }) : t("minutes", { count: s / 60 })] as [string, string]), ["exact", t("exact")]], (v) => { setExact(v === "exact"); if (v !== "exact") setSeconds(Number(v)); }),
        choice("style", t("style.title"), style, SPEECH_STYLES.map((s) => [s, styles[s]]), (v) => setStyle(v as SpeechStyle)),
      ]}
      empty={{
        heading: avatars ? t("avatar.heading") : t("heading"),
        why: kind === "podcast" ? t("whyPodcast") : exact ? t("whyExact") : avatars ? t("avatar.why") : t("why"),
        examples: exact && kind !== "podcast" ? [] : avatars ? [{ key: "a", label: t("avatar.examples.a") }, { key: "b", label: t("avatar.examples.b") }, { key: "c", label: t("avatar.examples.c") }] : kind === "podcast" ? [{ key: "a", label: t("examples.pa") }, { key: "b", label: t("examples.pb") }, { key: "c", label: t("examples.pc") }] : [{ key: "a", label: t("examples.a") }, { key: "b", label: t("examples.b") }, { key: "c", label: t("examples.c") }],
        below: <div className="w-full max-w-sm text-start" data-testid="speech-start-voices"><div className="flex flex-col gap-4">{presenters}{pickers}</div></div>,
      }}
      footer={
        <>
          {from && !plan && <ChosenBox label={from.cut ? t("from.cut", { title: from.title }) : from.title} onClear={() => setFrom(null)} />}
          {line && plan && <ChosenBox label={typing ? t("wordsOf", { n: plan.lines.indexOf(line) + 1 }) : t("lineN", { n: plan.lines.indexOf(line) + 1 })} onClear={() => { if (typing) setTyping(false); else setChosen(null); }} />}
          {busy === null && askPrice !== null && <FieldCost text={tEstimate("approx", { count: askPrice })}><span className="text-xs text-muted">{creditsText(askPrice)}</span></FieldCost>}
          {confirming && <LargeActionConfirm credits={confirming.credits} onConfirm={() => { const { go } = confirming; setConfirming(null); go(); }} onCancel={() => setConfirming(null)} />}
        </>
      }
      history={{
        open: historyOpen,
        onToggle: () => setHistoryOpen((v) => !v),
        onNew: () => { close(); setTurns([]); composer.current?.focus(); },
        newLabel: t("new"),
        column: <ShellHistoryColumn rows={list.map((x) => ({ id: x.id, title: x.title, status: relative(x.updatedAt) }))} activeId={project?.id ?? null} onOpen={(id) => { void open(id); if (window.innerWidth < 768) setHistoryOpen(false); }} onDelete={remove} onNavigate={() => { if (window.innerWidth < 768) setHistoryOpen(false); }} />,
      }}
      work={work}
      onCloseWork={close}
    />
  );
}
