"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { ArrowDownToLine, Check, ChevronDown, ChevronRight, FileText, ImageIcon, Music, Pause, Play, Scissors, Trash2, User, X } from "lucide-react";
import type { ChatComposerHandle } from "@/components/chat/chat-composer";
import { LargeActionConfirm } from "@/components/credits/cost-estimate";
import { useCredits } from "@/components/credits/credits-context";
import { PanelGroup } from "@/components/shell/editor-shell";
import { FieldCost } from "@/components/shell/editor-shell-context";
import { MoreMenu } from "@/components/shell/more-menu";
import { ShellHistoryColumn } from "@/components/shell/shell-history-column";
import { ACTION, ChosenBox, OPTION, ToolShell } from "@/components/shell/tool-shell";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useToast } from "@/components/toast/toast-context";
import { savePdfResponse } from "@/components/ui/download-pdf-button";
import { SequencePlayer, type SequencePlayerHandle } from "@/components/video/sequence-player";
import { useFootage, type FootagePrices, type Listed } from "@/components/video/use-footage";
import { estimateForAction } from "@/lib/billing/estimate";
import { DEFAULTS } from "@/lib/billing/pricing-config";
import { ANGLES, CLIP_MODES, CLIP_SIZES, FILM_MINUTES, LIGHTS, LOOKS, MOVES, RATIOS, STEPS, isBusy, planSeconds, sceneLengths, wordsOn, type Look, type Ratio, type Scene, type Step } from "@/lib/footage/plan";
import { WRITER_MODEL, askMessage, changeMessage, changeSystem, filmSystem } from "@/lib/footage/words";
import { useFormatRelativeTime } from "@/lib/use-relative-time";

/**
 * FILMS ON THE APPROVED SCREEN (docs/design/approved/16-Films.png), behind the switch
 * "film-stage", on Video's engine (lib/footage): a script, the people and places of it, a
 * storyboard, and the shooting, each step approved before the next is paid for.
 *
 * The shooting has a most it may spend, which the person approves with it; it goes on
 * with the page closed, can be paused, and a shot that fails costs nothing. What a film
 * costs is said before anything is written, for the lengths that are possible here and
 * for the ones that are not (docs/FILMS-HONESTY.md).
 */
export function FilmStage({ prices, initialList, initialId = null }: { prices: FootagePrices; initialList: Listed[]; initialId?: string | null }) {
  const f = useFootage("film", initialList, initialId);
  const tPdf = useTranslations("common.downloadPdf");
  const { addToast } = useToast();
  /** The script on paper (api/footage/[id]/pdf): free, it was paid for when it was written. */
  async function scriptOnPaper(id: string) {
    try {
      const res = await fetch(`/api/footage/${id}/pdf`);
      if (!res.ok) throw new Error(String(res.status));
      savePdfResponse(await res.blob(), res, "film-script");
    } catch {
      addToast(tPdf("failed"), "error");
    }
  }
  const { t, project, busy, making, say } = f;
  const tNames = useTranslations("dashboard.tools.names");
  const tOld = useTranslations("dashboard.films.panel");
  const tShell = useTranslations("dashboard.toolShell");
  const tEstimate = useTranslations("credits.estimate");
  const tImages = useTranslations("dashboard.images");
  const relative = useFormatRelativeTime();
  const { credits, isAdmin, planSlug, accountCreditPriceEur } = useCredits();
  const composer = useRef<ChatComposerHandle>(null);
  const player = useRef<SequencePlayerHandle>(null);

  const [minutes, setMinutes] = useState<number>(1);
  const [ratio, setRatio] = useState<Ratio>("16:9");
  const [look, setLook] = useState<Look>("cinema");
  const [view, setView] = useState<Step | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [watching, setWatching] = useState(false);
  const [at, setAt] = useState<string | null>(null);
  const [length, setLength] = useState(0);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [more, setMore] = useState(false);

  const plan = project?.plan ?? null;
  const scenes = plan?.scenes ?? [];
  const shown: Step = view ?? plan?.step ?? "script";
  const scene = scenes.find((s) => s.id === chosen) ?? null;
  const person = [...(plan?.people ?? []), ...(plan?.places ?? [])];
  const reached = STEPS.indexOf(plan?.step ?? "script");
  useEffect(() => { setView(null); setChosen(null); setWatching(false); }, [project?.id]);
  useEffect(() => { if (watching) player.current?.play(); }, [watching]);

  const creditsText = (n: number | null) => (n === null ? t("notHere") : t("credits", { count: n }));
  const clipPrice = (s: { seconds: number }) => (plan && prices.clips ? prices.clips[plan.mode][plan.size][s.seconds] : 0);
  const undrawnPeople = person.filter((p) => !f.stateFor(p).picture && !f.stateFor(p).busy);
  const undrawn = scenes.filter((s) => !f.stateFor(s).picture && !f.stateFor(s).busy);
  const filmed = scenes.filter((s) => f.stateFor(s).clip);
  const unfilmed = scenes.filter((s) => f.stateFor(s).picture && !f.stateFor(s).clip && f.stateFor(s).busy?.kind !== "clip");
  const left = unfilmed.reduce((n, s) => n + clipPrice(s), 0);
  const shooting = scenes.some((s) => f.stateFor(s).busy?.kind === "clip");

  /** Everything a film of so many minutes comes to, from its storyboard to its last shot. */
  const whole = (mins: number) => {
    const lengths = sceneLengths(mins * 60, 12);
    return prices.clips && prices.picture !== null ? lengths.reduce((n, s) => n + prices.clips!.normal["720p"][s], 0) + (lengths.length + 6) * prices.picture : null;
  };
  const lengths = sceneLengths(minutes * 60, 12);
  const estimate = (action: "footageFilm" | "footageChange", chars: number) => estimateForAction(action, { model: WRITER_MODEL, inputChars: chars, planSlug }, DEFAULTS, accountCreditPriceEur ?? undefined).estimatedCredits;
  const words = "x".repeat(length);
  const price = plan
    ? estimate("footageChange", changeSystem("en", scene).length + changeMessage(plan, words).length) + (scene && reached > 0 ? (prices.picture ?? 0) : 0)
    : estimate("footageFilm", filmSystem({ language: "en", ratio, lengths }).length + askMessage(words).length);

  async function write(said: string) {
    const data = await f.call("/api/footage", { kind: "film", said, ratio, look, minutes }, { what: "write" });
    if (!data) return;
    f.setProject(data.project as typeof project);
    say("tool", String(data.reply ?? "") || t("film.written"));
  }
  async function change(said: string) {
    if (!project) return;
    const data = await f.call(`/api/footage/${project.id}/change`, { said, scene: scene?.id }, { what: "change" });
    if (data) say("tool", String(data.reply ?? "") || t("film.changed"));
  }
  function send(text: string) {
    if (busy) return;
    say("user", text);
    if (plan) return f.withConfirm(price, () => void change(text));
    if (prices.picture === null) return say("tool", t("errors.notConfigured"));
    f.withConfirm(price, () => void write(text));
  }
  /** Approved: on to the next step, which shows what it costs before it is pressed. */
  async function approve(next: Step) {
    await f.edit({ what: "settings", step: next }, (p) => ({ ...p, step: next }));
    setView(null);
    setChosen(null);
  }
  /** The shooting is approved with the most it may cost: what was spent, and what is left at today's price. */
  function shootAll() {
    const ids = unfilmed.map((s) => s.id);
    f.withConfirm(left, async () => {
      await f.edit({ what: "settings", step: "shooting", budget: (project?.spent ?? 0) + left, paused: false }, (p) => ({ ...p, step: "shooting" as const, budget: (project?.spent ?? 0) + left, paused: false }));
      if (project) { say("tool", t("film.inBackground")); await f.call(`/api/footage/${project.id}/shoot`, { what: "clip", scenes: ids, credits: left }, { what: "shoot" }); }
    });
  }
  function close() {
    f.setProject(null);
    setChosen(null);
    setView(null);
  }

  const looks: Record<Look, string> = { realistic: t("look.realistic"), cinema: t("look.cinema"), animation: t("look.animation"), drawing: t("look.drawing") };
  const stepNames: Record<Step, string> = { script: t("film.steps.script"), characters: t("film.steps.characters"), storyboard: t("film.steps.storyboard"), shooting: t("film.steps.shooting"), sound: t("film.steps.sound"), edit: t("film.steps.edit") };
  const angles = { wide: tOld("angleOptions.wide"), medium: tOld("angleOptions.medium"), closeUp: tOld("angleOptions.closeUp"), fromAbove: tOld("angleOptions.fromAbove"), low: tOld("angleOptions.low") };
  const lights = { day: tOld("lightOptions.day"), goldenHour: tOld("lightOptions.goldenHour"), night: tOld("lightOptions.night"), warmInside: tOld("lightOptions.warmInside") };
  const moves = { still: tOld("moveOptions.still"), slowPush: tOld("moveOptions.slowPush"), pan: tOld("moveOptions.pan"), handheld: tOld("moveOptions.handheld") };
  const pill = (on: boolean, label: ReactNode, press: () => void, testId: string, value: string, disabled = false) => (
    <button key={value} type="button" aria-pressed={on} disabled={busy !== null || disabled} onClick={press} data-testid={testId} data-value={value} className="editor-pill disabled:opacity-40">{label}</button>
  );
  const choice = (id: string, label: string, value: string, all: [string, string][], press: (v: string) => void) => (
    <label key={id} className={`${OPTION} relative`}>
      <span>{label}</span>
      <select value={value} onChange={(e) => press(e.target.value)} data-testid={`film-pick-${id}`} className="pick-select">
        {all.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
      </select>
      <ChevronDown className="pointer-events-none absolute end-2.5 h-3.5 w-3.5" aria-hidden="true" />
    </label>
  );
  const set = (s: Scene, more: Partial<Pick<Scene, "angle" | "light" | "move">>) => void f.edit({ what: "scene", id: s.id, ...more });

  // -- the steps --
  const bar = plan && (
    <ol className="film-steps" aria-label={t("film.stepsName")} data-testid="film-steps">
      {STEPS.map((s, i) => {
        const done = i < reached;
        const label = s === "shooting" && reached >= 3 ? `${stepNames[s]} ${filmed.length} / ${scenes.length}` : stepNames[s];
        return (
          <li key={s} className="flex items-center gap-2">
            {i > 0 && <ChevronRight className="h-3.5 w-3.5 text-muted rtl:-scale-x-100" aria-hidden="true" />}
            <button type="button" aria-current={shown === s ? "step" : undefined} disabled={i > reached} onClick={() => { setView(s); setChosen(null); setWatching(false); }} data-testid="film-step" data-value={s} data-done={done} className="film-step">
              {done && <Check className="h-3.5 w-3.5 text-success" aria-label={t("film.done")} />}
              {label}
            </button>
          </li>
        );
      })}
    </ol>
  );
  const script = plan && (
    <div className="mx-auto w-full max-w-[68ch] space-y-3 text-[15px] leading-relaxed" data-testid="film-script">
      <p className="text-xs text-muted">{t("film.whose")}</p>
      {plan.script.map((l, i) => l.kind === "scene"
        ? <h3 key={i} dir="auto" className="pt-3 text-sm font-semibold uppercase tracking-wide text-foreground">{l.text}</h3>
        : <p key={i} dir="auto" data-own={l.own} className={`${l.own ? "text-foreground" : "text-body"} ${l.kind === "line" ? "ps-8" : ""}`}>{l.kind === "line" && l.who && <span className="block text-xs font-medium text-muted">{l.who}</span>}{l.own ? l.text : <span className="film-added">{l.text}</span>}</p>)}
    </div>
  );
  const cast = plan && person.length > 0 && (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="film-cast">
      {[...plan.people.map((p) => ({ ...p, note: p.role, one: true })), ...plan.places.map((p) => ({ ...p, note: p.when, one: false }))].map((p) => {
        const now = f.stateFor(p);
        return (
          <li key={p.id}>
            <button type="button" aria-pressed={chosen === p.id} onClick={() => setChosen((was) => (was === p.id ? null : p.id))} data-testid="film-person" data-value={p.id} className="film-person">
              <span className="relative block h-14 w-11 shrink-0 overflow-hidden rounded-item bg-tag">
                {now.picture?.url ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a short signed address to a private bucket
                  <img src={now.picture.url} alt="" className="h-full w-full object-cover" />
                ) : p.one ? <User className="absolute inset-0 m-auto h-5 w-5 text-muted" aria-hidden="true" /> : <ImageIcon className="absolute inset-0 m-auto h-5 w-5 text-muted" aria-hidden="true" />}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[15px] text-foreground">{p.name}</span>
                <span className="block truncate text-[13px] text-muted">{f.noteFor(p) ?? p.note}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
  const personChosen = person.find((p) => p.id === chosen);
  const board = plan && (
    <div>
      <h3 className="mb-3 text-[13px] font-medium text-muted">{t("film.board", { count: scenes.length })}</h3>
      <ol className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6" data-testid="film-board">
        {scenes.map((s, i) => {
          const now = f.stateFor(s);
          const note = f.noteFor(s);
          const todo = reached >= 3 && !now.clip && !now.busy;
          return (
            <li key={s.id}>
              <button type="button" aria-pressed={chosen === s.id} aria-label={`${i + 1}. ${s.title}`} onClick={() => setChosen((was) => (was === s.id ? null : s.id))} data-testid="film-shot" data-value={s.id} data-clip={now.clip !== null} data-state={now.busy && now.busy.status !== "waiting" ? "making" : undefined} className={`film-shot ${todo ? "opacity-50" : ""}`} style={{ aspectRatio: plan.ratio.replace(":", " / ") }}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a short signed address to a private bucket */}
                {now.picture?.url ? <img src={now.picture.url} alt="" className="h-full w-full object-cover" /> : <ImageIcon className="absolute inset-0 m-auto h-5 w-5 text-muted" aria-hidden="true" />}
                <span className="absolute start-1.5 top-1.5 rounded-item bg-background/60 px-1.5 text-xs font-semibold tabular-nums text-foreground">{i + 1}</span>
                {note && <span className="absolute bottom-1.5 start-1.5 rounded-item bg-background/60 px-1.5 text-xs text-foreground">{note}</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
  const meter = plan && plan.budget !== null && (
    <div data-testid="film-credits">
      <div className="mb-2 flex justify-between gap-4 text-[13px]"><span className="text-foreground">{t("film.credits")}</span><span className="text-muted">{t("film.used", { used: project!.spent, count: plan.budget })}</span></div>
      <div className="h-1.5 overflow-hidden rounded-full bg-tag" role="progressbar" aria-valuemin={0} aria-valuemax={plan.budget} aria-valuenow={Math.min(plan.budget, project!.spent)} aria-label={t("film.credits")}><div className="h-full bg-foreground" style={{ width: `${Math.min(100, (100 * project!.spent) / plan.budget)}%` }} /></div>
    </div>
  );
  const shotTools = scene && plan && shown !== "script" && (
    <div className="image-toolbox max-w-none justify-start" role="toolbar" aria-label={scene.title} data-testid="film-toolbox">
      <span className="w-full text-body"><span className="font-medium text-foreground">{scene.title}</span>{scene.says && <span dir="auto" className="text-muted">{` · «${scene.says}»`}</span>}</span>
      {choice("angle", tOld("cameraAngle"), scene.angle ?? "", [["", t("asWritten")], ...ANGLES.map((a) => [a, angles[a]] as [string, string])], (v) => set(scene, { angle: (v || null) as Scene["angle"] }))}
      {choice("light", tOld("light"), scene.light ?? "", [["", t("asWritten")], ...LIGHTS.map((a) => [a, lights[a]] as [string, string])], (v) => set(scene, { light: (v || null) as Scene["light"] }))}
      {choice("move", tOld("cameraMove"), scene.move ?? "", [["", t("asWritten")], ...MOVES.map((a) => [a, moves[a]] as [string, string])], (v) => set(scene, { move: (v || null) as Scene["move"] }))}
      <button type="button" disabled={busy !== null || prices.picture === null || f.stateFor(scene).busy !== null} onClick={() => f.shoot("picture", [scene.id], prices.picture ?? 0)} data-testid="film-redraw" className={OPTION}>{t("drawAgain", { price: creditsText(prices.picture) })}</button>
      {reached >= 3 && f.stateFor(scene).picture && <button type="button" disabled={busy !== null || prices.clips === null || f.stateFor(scene).busy !== null} onClick={() => { const cost = clipPrice(scene); f.withConfirm(cost, async () => { await f.edit({ what: "settings", budget: Math.max(plan.budget ?? 0, project!.spent + cost + (shooting ? left : 0)) }); void f.call(`/api/footage/${project!.id}/shoot`, { what: "clip", scenes: [scene.id], credits: cost }, { what: "shoot" }); }); }} data-testid="film-reshoot" className={OPTION}>{t("filmAgain", { price: creditsText(clipPrice(scene)) })}</button>}
    </div>
  );
  const settings = plan && (
    <div className="grid gap-5 sm:grid-cols-2" data-testid="film-settings">
      <PanelGroup label={t("quality.title")}>{CLIP_MODES.map((m) => pill(plan.mode === m, m === "normal" ? t("quality.normal") : t("quality.high"), () => void f.edit({ what: "settings", mode: m }, (p) => ({ ...p, mode: m })), "film-quality", m, shooting))}</PanelGroup>
      <PanelGroup label={t("size")} hint={plan.size === "720p" ? undefined : t("sizeNote")}>{CLIP_SIZES.map((s) => pill(plan.size === s, s, () => void f.edit({ what: "settings", size: s }, (p) => ({ ...p, size: s })), "film-size", s, shooting))}</PanelGroup>
    </div>
  );
  const sound = plan && (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-5" data-testid="film-sound">
      <p className="text-sm text-body">{t("film.soundHow")}</p>
      <PanelGroup label={t("music.title")}>
        {plan.music
          ? pill(true, <span className="inline-flex items-center gap-1.5"><Music className="h-3.5 w-3.5" aria-hidden="true" />{t("music.on")}<X className="h-3.5 w-3.5" aria-hidden="true" /></span>, () => void f.edit({ what: "music", score: null }, (p) => ({ ...p, music: null })), "film-music", "music")
          : pill(false, t("music.add"), () => void f.addMusic(t("music.ask", { title: project!.title, seconds: Math.min(150, planSeconds(plan)) })), "film-music", "music")}
      </PanelGroup>
      <PanelGroup label={t("film.voices")}>
        {pill(plan.sound, t("withSound"), () => void f.edit({ what: "settings", sound: !plan.sound }, (p) => ({ ...p, sound: !p.sound })), "film-voices", "sound")}
        {pill(plan.subtitles, t("subtitles"), () => void f.edit({ what: "settings", subtitles: !plan.subtitles }, (p) => ({ ...p, subtitles: !p.subtitles })), "film-subtitles", "subtitles", scenes.every((s) => !s.says))}
      </PanelGroup>
    </div>
  );
  const screen = plan && (
    <SequencePlayer
      ref={player}
      label={project!.title}
      ratio={plan.ratio}
      sound={plan.sound}
      at={at ?? scenes[0].id}
      onAt={setAt}
      scenes={scenes.filter((s) => f.stateFor(s).picture || f.stateFor(s).clip).map((s) => ({ id: s.id, title: s.title, seconds: s.seconds, picture: f.stateFor(s).picture?.url ?? null, clip: f.stateFor(s).clip?.url ?? null, words: wordsOn(plan, s), note: null }))}
    />
  );
  const working = busy && (
    <p role="status" className="flex items-center justify-center gap-2 text-sm text-muted" data-testid="film-working">
      <ThinkingIndicator size="sm" />
      {busy.what === "write" ? t("film.writing") : busy.what === "change" ? t("working.change") : busy.what === "draw" ? t("working.draw") : busy.what === "music" ? t("working.music") : busy.what === "join" ? t("working.join", { percent: Math.round((busy.share ?? 0) * 100) }) : t("working.film")}
    </p>
  );

  // -- the one white button: what this step needs next --
  const off = busy !== null;
  const draw = (what: "people" | "shots", ids: string[]) => ({ label: what === "people" ? t("film.drawPeople", { count: ids.length, price: creditsText(ids.length * (prices.picture ?? 0)) }) : t("film.drawShots", { count: ids.length, price: creditsText(ids.length * (prices.picture ?? 0)) }), busy: busy?.what === "draw", disabled: off || making || prices.picture === null, onClick: () => f.shoot("picture", ids, ids.length * (prices.picture ?? 0)) });
  const watch = { label: watching ? t("film.closeWatch") : t("film.watch"), icon: <Play className="h-4 w-4 fill-current rtl:-scale-x-100" aria-hidden="true" />, onClick: () => setWatching((v) => !v), disabled: filmed.length === 0 && scenes.every((s) => !f.stateFor(s).picture) };
  const primary = !plan ? null
    : shown !== plan.step ? { label: t("film.backTo", { step: stepNames[plan.step] }), onClick: () => setView(null) }
      : plan.step === "script" ? { label: t("film.approve", { step: stepNames.script }), disabled: off, onClick: () => void approve(person.length > 0 ? "characters" : "storyboard") }
        : plan.step === "characters" ? (undrawnPeople.length > 0 ? draw("people", undrawnPeople.map((p) => p.id)) : { label: t("film.approve", { step: stepNames.characters }), disabled: off || making, onClick: () => void approve("storyboard") })
          : plan.step === "storyboard" ? (undrawn.length > 0 ? draw("shots", undrawn.map((s) => s.id)) : { label: t("film.approve", { step: stepNames.storyboard }), disabled: off || making, onClick: () => void approve("shooting") })
            : plan.step === "shooting" ? (unfilmed.length > 0 && !shooting && !plan.paused ? { label: prices.clips === null ? t("finalNot") : t("film.shoot", { count: unfilmed.length, price: creditsText(left) }), busy: busy?.what === "shoot", disabled: off || prices.clips === null || (!isAdmin && credits !== null && credits < Math.min(...unfilmed.map(clipPrice))), onClick: shootAll } : filmed.length === scenes.length ? { label: t("film.approve", { step: stepNames.shooting }), disabled: off, onClick: () => void approve("sound") } : watch)
              : plan.step === "sound" ? { label: t("film.approve", { step: stepNames.sound }), disabled: off, onClick: () => void approve("edit") }
                : { label: t("download", { size: plan.size }), icon: <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />, busy: busy?.what === "join", disabled: off, onClick: () => void f.download(t("film.endCredits", { title: project!.title })) };

  const work = project && plan ? {
    title: project.title,
    status: t("film.facts", { minutes: Math.max(1, Math.round(planSeconds(plan) / 60)), count: scenes.length }),
    primary,
    actions: (
      <>
        {shown !== "script" && <button type="button" onClick={() => { setView("script"); setWatching(false); }} data-testid="film-script-open" className="btn-outline max-sm:hidden"><FileText className="h-4 w-4" aria-hidden="true" />{stepNames.script}</button>}
        {plan.step === "shooting" && (shooting || plan.paused) && <button type="button" disabled={off} onClick={() => { const go = plan.paused; void f.edit({ what: "settings", paused: !plan.paused }, (p) => ({ ...p, paused: !p.paused }))?.then(() => { if (go && unfilmed.length > 0) shootAll(); }); }} data-testid="film-pause" className="btn-outline">{plan.paused ? <Play className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" /> : <Pause className="h-4 w-4" aria-hidden="true" />}{plan.paused ? t("film.resume") : t("film.pause")}</button>}
        <MoreMenu
          label={tShell("editor.more")}
          backLabel={tShell("editor.more")}
          testId="film-more"
          items={[
            { id: "watch", label: t("film.watch"), icon: <Play className="h-4 w-4" aria-hidden="true" />, onSelect: () => setWatching(true), disabled: watch.disabled, testId: "film-watch" },
            ...(filmed.length > 0 ? [{ id: "editing", label: t("toEditing"), icon: <Scissors className="h-4 w-4" aria-hidden="true" />, onSelect: () => window.location.assign(`/dashboard/editing?footage=${project.id}`), testId: "film-to-editing" }] : []),
            { id: "download", label: filmed.length === scenes.length ? t("download", { size: plan.size }) : t("downloadDraft"), icon: <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />, onSelect: () => void f.download(t("film.endCredits", { title: project.title })), disabled: off || watch.disabled, testId: "film-download" },
            ...(plan.script.length > 0 ? [{ id: "script-pdf", label: t("film.scriptPdf"), icon: <FileText className="h-4 w-4" aria-hidden="true" />, onSelect: () => void scriptOnPaper(project.id), testId: "film-script-pdf" }] : []),
            ...(making ? [{ id: "stop", label: t("stopAll"), icon: <X className="h-4 w-4" aria-hidden="true" />, onSelect: () => void f.stop(), testId: "film-stop" }] : []),
            { id: "delete", label: t("delete"), icon: <Trash2 className="h-4 w-4" aria-hidden="true" />, onSelect: () => { if (window.confirm(t("deleteConfirm"))) void f.remove(project.id); }, testId: "film-delete" },
          ]}
        />
      </>
    ),
    body: (
      <div className="mx-auto flex w-full max-w-[1000px] flex-1 flex-col gap-6" data-testid="film-stage" data-step={shown}>
        {bar}
        {working}
        {(watching || shown === "edit") && screen}
        {shown === "script" && script}
        {shown === "characters" && <>{cast}{personChosen && <div className="image-toolbox max-w-none justify-start" data-testid="film-person-tools"><span className="w-full text-body">{personChosen.look}</span><button type="button" disabled={off || prices.picture === null || f.stateFor(personChosen).busy !== null} onClick={() => f.shoot("picture", [personChosen.id], prices.picture ?? 0)} className={OPTION}>{t("drawAgain", { price: creditsText(prices.picture) })}</button></div>}<p className="text-[13px] text-muted">{t("film.invented")}</p></>}
        {(shown === "storyboard" || shown === "shooting") && <>{shown === "shooting" && meter}{cast}{shotTools}{shown === "shooting" && !shooting && settings}{board}<p className="text-[13px] text-muted">{t("film.invented")}</p></>}
        {shown === "sound" && sound}
      </div>
    ),
  } : null;

  return (
    <ToolShell
      ref={composer}
      name={tNames("films")}
      turns={f.turns}
      working={busy && !work ? working : null}
      placeholder={!plan ? t("film.placeholder") : scene ? tShell("editor.changeThis") : t("film.ask")}
      sending={busy !== null}
      onSend={send}
      onStop={() => void f.stop()}
      onLengthChange={setLength}
      options={work ? [] : [
        choice("minutes", t("length"), String(minutes), FILM_MINUTES.map((m) => [String(m), t("minutes", { count: m })]), (v) => setMinutes(Number(v))),
        choice("ratio", t("ratio"), ratio, RATIOS.map((r) => [r, r]), (v) => setRatio(v as Ratio)),
        choice("look", t("look.title"), look, LOOKS.map((l) => [l, looks[l]]), (v) => setLook(v as Look)),
        <button key="more" type="button" aria-expanded={more} onClick={() => setMore((v) => !v)} data-testid="film-costs-open" className={OPTION}>{t("film.costs")}<ChevronDown className={`h-3.5 w-3.5 transition-transform duration-150 ${more ? "rotate-180" : ""}`} aria-hidden="true" /></button>,
      ]}
      empty={{
        heading: t("film.heading"),
        why: prices.picture === null ? t("errors.notConfigured") : t("film.why", { count: minutes, price: creditsText(whole(minutes)) }),
        examples: [{ key: "a", label: t("film.examples.a") }, { key: "b", label: t("film.examples.b") }, { key: "c", label: t("film.examples.c") }],
        ...(more ? { below: (
          <table className="w-full text-start text-[13px]" data-testid="film-costs">
            <thead><tr className="text-muted"><th className="py-2 text-start font-medium">{t("length")}</th><th className="py-2 text-start font-medium">{t("film.shots")}</th><th className="py-2 text-end font-medium">{t("film.credits")}</th></tr></thead>
            <tbody>
              {[1, 10, 60, 180].map((m) => (
                <tr key={m} className="film-cost">
                  <td className="py-2 text-foreground">{m < 60 ? t("minutes", { count: m }) : t("hours", { count: m / 60 })}</td>
                  <td className="py-2 text-body">{t("film.about", { count: Math.round((m * 60) / 12) })}</td>
                  <td className="py-2 text-end text-body">{whole(1) === null ? "–" : t("credits", { count: m <= 10 ? whole(m)! : whole(10)! * (m / 10) })}{m > 10 && <span className="block text-xs text-muted">{t("film.tooLong")}</span>}</td>
                </tr>
              ))}
            </tbody>
            <caption className="caption-bottom pt-3 text-start text-xs text-muted">{t("film.same")}</caption>
          </table>
        ) } : {}),
      }}
      footer={
        <>
          {scene && <ChosenBox label={t("film.shotN", { n: scenes.indexOf(scene) + 1 })} onClear={() => setChosen(null)} />}
          {busy === null && <FieldCost text={tEstimate("approx", { count: price })}><span className="text-xs text-muted">{creditsText(price)}</span></FieldCost>}
          {f.confirming && <LargeActionConfirm credits={f.confirming.credits} onConfirm={() => { const { go } = f.confirming!; f.setConfirming(null); go(); }} onCancel={() => f.setConfirming(null)} />}
        </>
      }
      history={{
        open: historyOpen,
        onToggle: () => setHistoryOpen((v) => !v),
        onNew: () => { close(); f.setTurns([]); composer.current?.focus(); },
        newLabel: t("film.new"),
        column: <ShellHistoryColumn rows={f.list.map((x) => ({ id: x.id, title: x.title, status: relative(x.updatedAt) }))} activeId={project?.id ?? null} onOpen={(id) => { void f.open(id); if (window.innerWidth < 768) setHistoryOpen(false); }} onDelete={f.remove} onNavigate={() => { if (window.innerWidth < 768) setHistoryOpen(false); }} />,
      }}
      work={work}
      onCloseWork={close}
    />
  );
}
