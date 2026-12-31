"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { AudioLines, Brain as BrainIcon, Camera, Clapperboard, FileSearch, FileText, FlaskConical, Folder, Gamepad2, GraduationCap, Hand, Image as ImageIcon, ImagePlus, Lightbulb, Monitor, MonitorPlay, Presentation, Scale, Search, ShieldCheck, Sigma, StickyNote, Video, X, type LucideIcon } from "lucide-react";
import { CostEstimateHint } from "@/components/credits/cost-estimate";
import { Card, Chip, Page } from "@/components/assistant/jarvis-ui";
import { Exchange } from "@/components/assistant/jarvis-talk";
import { useWords } from "@/components/assistant/words";
import type { Brain } from "@/components/assistant/use-brain";
import { plain } from "@/lib/assistant/decide";
import { makerVisible } from "@/lib/assistant/tiers";
import { MOST } from "@/lib/assistant/watch";

/** The Assistant's other rooms: Computer, Vision, Research lab, Creative studio, Memory. */

// ------------------------------------------------------------ the computer
export function JarvisComputer({ brain }: { brain: Brain }) {
  const t = useTranslations("dashboard.assistant");
  const device = brain.day.computer;
  const tries = [t("pc.ex1"), t("pc.ex2"), t("pc.ex3")];
  return (
    <Page title={t("pc.title")} hint={device ? t("pc.on", { name: device.label }) : t("pc.why")}>
      <div className="grid gap-4 lg:grid-cols-2" data-testid="assistant-computer" data-connected={Boolean(device)}>
        <Card title={device ? device.label : t("pc.off")} Icon={Monitor} aside={<span className="jv-dot" data-level={device ? "ok" : "off"} aria-hidden="true" />}>
          {!device && (
            <ol className="mb-4 space-y-3">
              {[t("pc.step1"), t("pc.step2"), t("pc.step3")].map((s, i) => <li key={s} className="flex items-center gap-3 text-sm"><span className="jv-raised flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold">{i + 1}</span>{s}</li>)}
            </ol>
          )}
          {device && <><p className="jv-soft mb-2 text-xs">{t("pc.try")}</p><div className="mb-4 flex flex-wrap gap-2">{tries.map((x) => <Chip key={x} onClick={() => void brain.run(x)}>{x}</Chip>)}</div></>}
          <Link href="/dashboard/iowork" className={`${device ? "jv-raised jv-press" : "jv-go"} inline-flex min-h-[44px] items-center rounded-item px-5 text-sm`}>{t("pc.open")}</Link>
        </Card>
        <Card title={t("pc.rules")} Icon={ShieldCheck}><ul className="space-y-3 text-sm">{[t("pc.rule1"), t("pc.rule2"), t("pc.rule3")].map((r) => <li key={r} className="flex gap-3"><X className="jv-soft mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{r}</li>)}</ul></Card>
      </div>
      <Exchange brain={brain} />
    </Page>
  );
}

// ------------------------------------------------------------ vision
export function JarvisVision({ brain, onHands }: { brain: Brain; onHands: () => void }) {
  const t = useTranslations("dashboard.assistant");
  const say = useWords();
  const video = useRef<HTMLVideoElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const { sight, wantLook } = brain;
  const [problem, setProblem] = useState<string | null>(null);
  const [waitFor, setWaitFor] = useState("");
  useEffect(() => { const v = video.current; if (v) { v.srcObject = sight.stream; if (sight.stream) void v.play().catch(() => {}); } }, [sight.stream]);
  const open = async (kind: "screen" | "camera") => {
    setProblem(null);
    if (wantLook?.at === kind) return void (wantLook.watch ? brain.startWatch(kind, wantLook.question) : brain.look(kind, wantLook.question));
    const why = await sight.start(kind);
    if (why) setProblem(say.look[why]);
  };
  const handsOn = brain.camera.state === "on" || brain.camera.state === "loading";
  return (
    <Page title={t("nav.vision")} hint={t("look.private")}>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-4">
          <section className="jv-card relative flex aspect-video max-h-[60vh] w-full items-center justify-center overflow-hidden" data-testid="assistant-sight" data-open={sight.open ?? ""}>
            <video ref={video} muted playsInline className={`h-full w-full object-contain ${sight.open === "camera" ? "-scale-x-100" : ""} ${sight.open ? "" : "hidden"}`} />
            {!sight.open && (
              <div className="flex flex-col items-center gap-5 p-6 text-center">
                <p className="max-w-md text-[17px] font-medium">{t("look.empty")}</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button type="button" onClick={() => void open("screen")} data-testid="assistant-look-screen" className={`${wantLook ? "jv-go" : "jv-raised jv-press"} inline-flex min-h-[46px] items-center gap-2 rounded-item px-4 text-sm`}><MonitorPlay className="h-4 w-4" aria-hidden="true" />{t("look.screen")}</button>
                  <button type="button" onClick={() => void open("camera")} data-testid="assistant-look-camera" className="jv-raised jv-press inline-flex min-h-[46px] items-center gap-2 rounded-item px-4 text-sm"><Camera className="h-4 w-4" aria-hidden="true" />{t("look.camera")}</button>
                  <button type="button" onClick={() => file.current?.click()} className="jv-raised jv-press inline-flex min-h-[46px] items-center gap-2 rounded-item px-4 text-sm"><ImagePlus className="h-4 w-4" aria-hidden="true" />{t("look.file")}</button>
                </div>
                {problem && <p className="jv-hot text-sm" role="alert">{problem}</p>}
              </div>
            )}
            <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void brain.lookAtFile(f, t("aboutPicture")); }} />
          </section>
          {sight.open && (
            <div className="flex flex-wrap gap-2">
              {[t("look.now"), t("look.error"), t("look.text")].map((q) => <Chip key={q} onClick={() => void brain.look(sight.open!, q)} testid="assistant-look-ask">{q}</Chip>)}
              <Chip onClick={sight.close}>{t("look.close")}</Chip>
            </div>
          )}
          {sight.open && (
            <form onSubmit={(e) => { e.preventDefault(); if (brain.watching.watch) brain.watching.end(); else void brain.startWatch(sight.open!, waitFor.trim() || t("watch.any")); }} className="jv-card space-y-3 p-4" data-testid="assistant-watch" data-on={Boolean(brain.watching.watch)}>
              <p className="flex items-center gap-2.5 text-sm font-semibold"><span className="jv-dot" data-level={brain.watching.watch ? "busy" : "off"} aria-hidden="true" />{brain.watching.watch ? t("watch.on", { count: brain.watching.watch.looks, most: MOST }) : t("watch.title")}</p>
              <div className="flex flex-wrap items-center gap-2">
                {brain.watching.watch
                  ? <p className="jv-soft min-w-0 flex-1 text-sm">{brain.watching.watch.goal}</p>
                  : <input value={waitFor} onChange={(e) => setWaitFor(e.target.value)} maxLength={200} placeholder={t("watch.example")} aria-label={t("watch.title")} data-testid="assistant-watch-goal" className="jv-field min-h-[44px] min-w-[200px] flex-1 px-3 text-sm" />}
                <button type="submit" data-testid="assistant-watch-go" className={`${brain.watching.watch ? "jv-raised jv-press" : "jv-go"} min-h-[44px] rounded-item px-5 text-sm`}>{brain.watching.watch ? t("watch.stop") : t("watch.go")}</button>
              </div>
              <p className="jv-soft text-xs">{t("watch.cost", { count: brain.lookPrice, most: MOST })}</p>
            </form>
          )}
          <Exchange brain={brain} />
        </div>
        <Card title={t("handsTitle")} Icon={Hand} className="self-start">
          <ul className="mb-4 space-y-2.5 text-sm">{[t("gesture.point"), t("gesture.pinch"), t("gesture.turn"), t("gesture.stretch"), t("gesture.palm")].map((g) => <li key={g} className="flex gap-2.5"><span className="jv-dot mt-[7px]" data-level="busy" style={{ animation: "none" }} aria-hidden="true" />{g}</li>)}</ul>
          <button type="button" onClick={onHands} data-testid="assistant-hands" aria-pressed={handsOn} className={`${handsOn ? "jv-raised jv-press" : "jv-go"} min-h-[44px] w-full rounded-item px-4 text-sm`}>{brain.camera.state === "loading" ? t("handsLoading") : handsOn ? t("handsClose") : t("handsOpen")}</button>
          {brain.camera.problem && <p className="jv-hot mt-3 text-sm" role="alert" data-testid="assistant-hands-problem">{brain.checks.filter((c) => c.key === "camera").map((c) => say.check[c.say])}</p>}
        </Card>
      </div>
    </Page>
  );
}

// ------------------------------------------------------------ the research lab
export function JarvisResearch({ brain }: { brain: Brain }) {
  const t = useTranslations("dashboard.assistant");
  const router = useRouter();
  const [topic, setTopic] = useState("");
  const [mode, setMode] = useState<"deep" | "compare" | "invent">("deep");
  const go = () => {
    const x = topic.trim();
    if (!x) return;
    if (mode === "deep") router.push(`/dashboard/deep-research?brief=${encodeURIComponent(x)}`);
    else void brain.startTeam(mode === "compare" ? t("lab.compareAsk", { topic: x }) : t("lab.inventAsk", { topic: x }));
  };
  const doors: [string, string, LucideIcon][] = [["/dashboard/data-analysis", t("lab.data"), Sigma], ["/dashboard/files", t("lab.pdf"), FileSearch], ["/dashboard/learn", t("lab.learn"), GraduationCap]];
  return (
    <Page title={t("lab.title")} hint={mode === "deep" ? t("lab.deep") : t("lab.teamNote")}>
      <form onSubmit={(e) => { e.preventDefault(); go(); }} className="jv-card space-y-4 p-4" data-testid="assistant-lab">
        <div className="flex flex-wrap gap-2">
          <Chip active={mode === "deep"} onClick={() => setMode("deep")}><Search className="h-4 w-4" aria-hidden="true" />{t("lab.deep")}</Chip>
          <Chip active={mode === "compare"} onClick={() => setMode("compare")}><Scale className="h-4 w-4" aria-hidden="true" />{t("lab.compare")}</Chip>
          <Chip active={mode === "invent"} onClick={() => setMode("invent")}><Lightbulb className="h-4 w-4" aria-hidden="true" />{t("lab.invent")}</Chip>
        </div>
        <textarea value={topic} onChange={(e) => setTopic(e.target.value)} rows={4} maxLength={2000} placeholder={t("lab.placeholder")} aria-label={t("lab.placeholder")} className="jv-field w-full resize-none p-3 text-[15px] outline-none" />
        <button type="submit" disabled={!topic.trim()} className="jv-go min-h-[46px] rounded-item px-6 text-sm">{t("start")}</button>
        {mode !== "deep" && <CostEstimateHint credits={brain.teamPrice.usual} />}
      </form>
      <div className="grid gap-3 sm:grid-cols-3">{doors.map(([href, label, Icon]) => <Link key={href} href={href} className="jv-card jv-press flex min-h-[84px] items-center gap-3 px-4 text-sm font-medium"><Icon className="jv-main h-6 w-6" aria-hidden="true" />{label}</Link>)}</div>
    </Page>
  );
}

// ------------------------------------------------------------ the creative studio
export function JarvisStudio({ brain }: { brain: Brain }) {
  const t = useTranslations("dashboard.assistant");
  const names = useTranslations("dashboard.tools.names");
  const makers: [string, string, LucideIcon][] = [["image", "/dashboard/images", ImageIcon], ["editing", "/dashboard/editing?cine=1", Clapperboard], ["video", "/dashboard/video-studio", Video], ["slides", "/dashboard/presentations", Presentation], ["document", "/dashboard/documents", FileText], ["audio", "/dashboard/audio", AudioLines], ["games", "/dashboard/games", Gamepad2]];
  return (
    <Page title={t("make.title")} hint={t("make.hint")}>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="assistant-studio">
        {makers.filter(([key]) => makerVisible(key, brain.tier)).map(([key, href, Icon]) => (
          <Link key={key} href={href} data-testid={`assistant-make-${key}`} className="jv-card jv-press flex min-h-[130px] flex-col justify-between p-4 text-[15px] font-medium"><Icon className="jv-main h-8 w-8" aria-hidden="true" />{names(key)}</Link>
        ))}
      </div>
    </Page>
  );
}

// ------------------------------------------------------------ memory
export function JarvisMemory({ brain }: { brain: Brain }) {
  const t = useTranslations("dashboard.assistant");
  const [find, setFind] = useState("");
  const memory = brain.day.state?.memory;
  const want = plain(find);
  const shown = (memory?.latest ?? []).filter((m) => !want || plain(m.text).includes(want));
  return (
    <Page title={t("know.title")} hint={memory ? t("know.count", { count: memory.count }) : undefined}
      aside={<Link href="/dashboard/ai-memory" className="jv-raised jv-press inline-flex min-h-[44px] items-center rounded-item px-4 text-sm">{t("know.manage")}</Link>}>
      <div className="jv-field flex items-center"><Search className="jv-soft ms-3 h-4 w-4" aria-hidden="true" /><input value={find} onChange={(e) => setFind(e.target.value)} placeholder={t("know.search")} aria-label={t("know.search")} className="min-h-[46px] min-w-0 flex-1 bg-transparent px-3 text-[15px] outline-none" data-testid="assistant-memory-find" /></div>
      {shown.length === 0 && <p className="jv-soft text-sm">{memory && memory.latest.length > 0 ? t("know.nothing") : t("know.none")}</p>}
      <ul className="grid gap-3 md:grid-cols-2" data-testid="assistant-memories">{shown.map((m) => <li key={m.id} className="jv-card flex gap-3 p-4 text-sm leading-relaxed"><BrainIcon className="jv-main mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{m.text}</li>)}</ul>
      <div className="flex flex-wrap gap-2">
        {([["/dashboard/notes", t("know.notes"), StickyNote], ["/dashboard/files", t("know.files"), Folder], ["/dashboard/projects", t("projects"), FlaskConical]] as [string, string, LucideIcon][]).map(([href, label, Icon]) => <Link key={href} href={href} className="jv-raised jv-press inline-flex min-h-[44px] items-center gap-2 rounded-item px-4 text-sm"><Icon className="h-4 w-4" aria-hidden="true" />{label}</Link>)}
      </div>
    </Page>
  );
}
