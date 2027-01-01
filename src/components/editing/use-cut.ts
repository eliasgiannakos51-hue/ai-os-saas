"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { ShellTurn } from "@/components/shell/tool-shell";
import { useCredits } from "@/components/credits/credits-context";
import { wavBytes, SAMPLE_RATE, normalise, renderScore } from "@/lib/audio/render";
import { readScore } from "@/lib/audio/score";
import { framesOf, packSpeech, readMedia, speechOf, speechPiece } from "@/lib/editing/cut-media";
import { applyCutEdit, emptyCut, freeId, levelsOf, silencesOf, subsOf, totalOf, withoutParts, type Cut, type CutEdit, type CutRatio, type Media, type Word } from "@/lib/editing/cut-plan";
import { renderCut } from "@/lib/editing/cut-render";
import { MAX_VERSIONS, deleteProject, fileOf, keepFile, keepProject, projects, type CutProject } from "@/lib/editing/cut-store";
import { frameTimes } from "@/lib/editing/cut-words";
import { WorkController, stopWork } from "@/lib/work/client";

/**
 * A MONTAGE THAT IS OPEN: its files, its list, what was before, and everything that is done
 * to it (components/editing/cut-stage.tsx draws it). Every change is kept at once on the
 * person's device (lib/editing/cut-store.ts); only words, and the sound when subtitles are
 * asked for, go to a server.
 */
export type CutBusy = { what: "add" | "think" | "listen" | "quiet" | "music" | "export"; share?: number } | null;
const PAST = 60;

export function useCut() {
  const t = useTranslations("dashboard.cut");
  const tSteps = useTranslations("aiSteps");
  const locale = useLocale();
  const { refresh: refreshCredits } = useCredits();
  const [list, setList] = useState<CutProject[]>([]);
  const [project, setProject] = useState<CutProject | null>(null);
  const [past, setPast] = useState<Cut[]>([]);
  const [turns, setTurns] = useState<ShellTurn[]>([]);
  const [busy, setBusy] = useState<CutBusy>(null);
  const open = useRef<CutProject | null>(null);
  open.current = project;
  const files = useRef(new Map<string, Blob>());
  const urls = useRef(new Map<string, string>());
  const looked = useRef(new Map<string, { at: number; data: string }>());
  const abort = useRef<AbortController | null>(null);

  const say = (role: "user" | "tool", text: string) => { if (text) setTurns((all) => [...all, { id: `${role}${all.length}`, role, text }]); };
  const reload = () => projects().then(setList).catch(() => setList([]));
  useEffect(() => { void reload(); const held = urls.current; return () => { for (const u of held.values()) URL.revokeObjectURL(u); held.clear(); }; }, []);

  const url = (id: string): string | null => {
    const have = urls.current.get(id), file = files.current.get(id);
    if (have || !file) return have ?? null;
    const made = URL.createObjectURL(file);
    urls.current.set(id, made);
    return made;
  };
  function drop() { for (const u of urls.current.values()) URL.revokeObjectURL(u); urls.current.clear(); files.current.clear(); looked.current.clear(); }
  function put(next: CutProject) {
    open.current = next;
    setProject(next);
    setList((all) => [next, ...all.filter((x) => x.id !== next.id)]);
    void keepProject(next).catch(() => say("tool", t("errors.storage")));
  }
  /** `why`: kept as an earlier version too, before something large is done to it. */
  function change(cut: Cut, more: Partial<CutProject> = {}, why: string | null = null) {
    const was = open.current;
    if (!was) return;
    if (JSON.stringify(was.cut) !== JSON.stringify(cut)) setPast((all) => [...all, was.cut].slice(-PAST));
    const versions = why && was.cut.shots.length + was.cut.sounds.length > 0 ? [{ at: new Date().toISOString(), why, cut: was.cut }, ...was.versions].slice(0, MAX_VERSIONS) : was.versions;
    put({ ...was, ...more, cut, versions, updatedAt: new Date().toISOString() });
  }
  function edit(e: CutEdit): boolean {
    const was = open.current;
    const next = was && applyCutEdit(was.cut, e, was.media);
    if (!next) return false;
    change(next);
    return true;
  }
  function undo() {
    const last = past.at(-1), was = open.current;
    if (!last || !was) return;
    setPast((all) => all.slice(0, -1));
    put({ ...was, cut: last, updatedAt: new Date().toISOString() });
  }
  function restore(i: number) { const v = open.current?.versions[i]; if (v) change(v.cut, {}, t("versions.restored")); }

  async function openProject(id: string) {
    const p = (await projects().catch(() => [] as CutProject[])).find((x) => x.id === id);
    if (!p) return say("tool", t("errors.failed"));
    drop();
    let lost = 0;
    for (const m of p.media) { const f = await fileOf(p.id, m.id).catch(() => null); if (f) files.current.set(m.id, f); else lost++; }
    setPast([]);
    setTurns([]);
    setProject(p);
    if (lost > 0) say("tool", t("errors.lost", { count: lost }));
  }
  function close() { setProject(null); setPast([]); }
  async function remove(id: string) {
    await deleteProject(id).catch(() => undefined);
    if (open.current?.id === id) { close(); drop(); }
    setList((all) => all.filter((x) => x.id !== id));
  }

  /** The person's files: read, kept beside the montage, and put at the end of it. A sound is laid under it; with no picture, or when it is a voice of their own, as a voice. */
  async function add(chosen: readonly File[], first: { ratio?: CutRatio; title?: string; voice?: boolean } = {}): Promise<Media[]> {
    setBusy({ what: "add" });
    try {
      let p = open.current;
      if (!p) {
        p = { id: crypto.randomUUID(), updatedAt: new Date().toISOString(), cut: { ...emptyCut(first.title ?? ""), ...(first.ratio ? { ratio: first.ratio } : {}) }, media: [], versions: [] };
        drop();
        setPast([]);
      }
      const media = [...p.media], added: Media[] = [], bad: string[] = [];
      for (const f of chosen) {
        const m = await readMedia(f, freeId("f", media.map((x) => x.id)));
        if (!m) { bad.push(f.name); continue; }
        files.current.set(m.id, f);
        await keepFile(p.id, m.id, f).catch(() => say("tool", t("errors.storage")));
        media.push(m);
        added.push(m);
      }
      let cut = p.cut;
      for (const m of added) {
        const pictures = cut.shots.length > 0 || media.some((x) => x.kind !== "audio");
        const e: CutEdit = m.kind === "audio" ? { what: "sound", media: m.id, set: { role: first.voice || !pictures ? "voice" : "music" } } : { what: "add", media: m.id };
        cut = applyCutEdit(cut, e, media) ?? cut;
      }
      if (!cut.title && added[0]) cut = { ...cut, title: added[0].name };
      if (bad.length > 0) say("tool", t("errors.unreadable", { names: bad.join(", ").slice(0, 200) }));
      if (added.length > 0) { open.current = p; change(cut, { media }); }
      return added;
    } finally {
      setBusy(null);
    }
  }

  function refusal(data: Record<string, unknown> | null): string {
    switch (String(data?.code ?? "")) {
      case "too_short": return t("errors.tooShort");
      case "too_long": return t("errors.tooLong", { limit: Number(data?.limit ?? 0) });
      case "insufficient_credits": return t("errors.credits");
      case "rate_limited":
      case "bypass_ceiling": return t("errors.busy");
      case "declined": return String(data?.why ?? "");
      case "stopped": return tSteps("stopped");
      case "ai_unavailable": return t("errors.unavailable");
      case "not_configured": return t("errors.notConfigured");
      default: return t("errors.failed");
    }
  }
  async function post(path: string, body: FormData | Record<string, unknown>, controller: WorkController): Promise<Record<string, unknown> | null> {
    try {
      const form = body instanceof FormData;
      const response = await fetch(path, { method: "POST", headers: controller.headers(form ? {} : { "Content-Type": "application/json" }), signal: controller.signal, body: form ? body : JSON.stringify({ ...body, locale }) });
      const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      if (response.ok && data?.ok) return data;
      say("tool", refusal(data));
    } catch {
      say("tool", controller.signal.aborted ? tSteps("stopped") : t("errors.offline"));
    } finally {
      void refreshCredits();
    }
    return null;
  }
  async function during<T>(what: NonNullable<CutBusy>["what"], run: (c: WorkController) => Promise<T>): Promise<T | null> {
    const controller = new WorkController();
    abort.current = controller;
    setBusy({ what });
    try {
      return await run(controller);
    } catch {
      say("tool", controller.signal.aborted ? tSteps("stopped") : t("errors.failed"));
      return null;
    } finally {
      if (abort.current === controller) abort.current = null;
      setBusy(null);
    }
  }

  /** In words. What is chosen is all that may change. */
  const ask = (said: string, only: string | null, now: number) => during("think", async (controller) => {
    const p = open.current;
    if (!p) return;
    const shot = only ? p.cut.shots.find((s) => s.id === only) : null;
    const seen = only ? (shot ? p.media.filter((m) => m.id === shot.media) : []) : p.media;
    const frames: { media: string; at: number; data: string }[] = [];
    for (const f of frameTimes(seen, only ? 3 : undefined)) {
      const m = p.media.find((x) => x.id === f.media)!, file = files.current.get(f.media);
      const missing = f.times.filter((x) => !looked.current.has(`${f.media}@${x}`));
      if (file && missing.length > 0) for (const got of await framesOf(file, m, missing).catch(() => [])) looked.current.set(`${f.media}@${got.at}`, got);
      for (const x of f.times) { const got = looked.current.get(`${f.media}@${x}`); if (got) frames.push({ media: f.media, ...got }); }
      if (controller.signal.aborted) throw new DOMException("stopped", "AbortError");
    }
    const data = await post("/api/editing/cut", { said, cut: p.cut, media: p.media, frames, only, now }, controller);
    if (!data || open.current?.id !== p.id) return;
    const shorts = (Array.isArray(data.shorts) ? data.shorts : []) as Cut[];
    if (shorts.length > 0) {
      // Each is a montage of its own, with the same files beside it.
      for (const cut of [...shorts].reverse()) {
        const used = p.media.filter((m) => cut.shots.some((s) => s.media === m.id) || cut.sounds.some((s) => s.media === m.id));
        const one: CutProject = { id: crypto.randomUUID(), updatedAt: new Date().toISOString(), cut: { ...cut, subs: cut.subs.filter((s) => used.some((m) => m.id === s.media)) }, media: used, versions: [] };
        for (const m of used) { const f = files.current.get(m.id); if (f) await keepFile(one.id, m.id, f); }
        await keepProject(one);
      }
      await reload();
      say("tool", `${String(data.reply ?? "")} ${t("shorts", { count: shorts.length })}`.trim());
      return;
    }
    if (data.changed) change(data.cut as Cut, {}, said.slice(0, 80));
    say("tool", String(data.reply ?? "") || (data.changed ? t("changed") : t("nothing")));
  });

  const spoken = (p: CutProject) => p.media.filter((m) => m.sound && (p.cut.shots.some((s) => s.media === m.id && s.volume > 0) || p.cut.sounds.some((s) => s.media === m.id && s.role === "voice")));
  /** What has sound and no subtitles yet. */
  const unheard = project ? spoken(project).filter((m) => !project.cut.subs.some((s) => s.media === m.id)) : [];
  const subtitle = () => during("listen", async (controller) => {
    const p = open.current;
    if (!p) return;
    const each = await speechPiece(), wanted = unheard, whole = wanted.reduce((n, m) => n + m.seconds, 0);
    let done = 0, found = 0;
    for (const m of wanted) {
      const file = files.current.get(m.id);
      if (!file) continue;
      const words: Word[] = [];
      for await (const piece of speechOf(file, m.seconds, each, controller.signal)) {
        const form = new FormData(), seconds = piece.samples.length / piece.rate;
        form.set("audio", await packSpeech(piece.samples, piece.rate));
        form.set("seconds", String(seconds));
        form.set("name", `${m.name}:${piece.from}`);
        const data = await post("/api/editing/subtitles", form, controller);
        if (!data) return;
        words.push(...((data.words ?? []) as Word[]).map((w) => ({ ...w, from: w.from + piece.from, to: w.to + piece.from })));
        done += seconds;
        setBusy({ what: "listen", share: done / whole });
      }
      const now = open.current;
      if (now?.id !== p.id) return;
      const subs = subsOf(words, now.cut.ratio === "9:16" || now.cut.ratio === "4:5");
      found += subs.length;
      if (subs.length > 0) { const next = applyCutEdit(now.cut, { what: "subs", media: m.id, list: subs }, now.media); if (next) change(next); }
    }
    say("tool", found > 0 ? t("subtitled", { count: found }) : t("silent"));
  });
  const tighten = () => during("quiet", async (controller) => {
    const p = open.current;
    if (!p) return;
    let cut = p.cut, out = 0;
    const before = totalOf(cut);
    for (const m of spoken(p).filter((x) => x.kind === "video")) {
      const file = files.current.get(m.id);
      if (!file) continue;
      const levels: number[] = [];
      for await (const piece of speechOf(file, m.seconds, 600, controller.signal)) levels.push(...levelsOf(piece.samples, piece.rate));
      cut = withoutParts(cut, m.id, silencesOf(levels));
    }
    out = before - totalOf(cut);
    if (out < 0.2) return say("tool", t("noQuiet"));
    change(cut, {}, t("quiet"));
    say("tool", t("tightened", { seconds: Math.round(out * 10) / 10 }));
  });
  const compose = (said: string) => during("music", async (controller) => {
    const data = await post("/api/audio/compose", { said, score: null }, controller);
    const score = data ? readScore(data.score) : null;
    if (!data || !score) return;
    const samples = normalise(await renderScore(score));
    const added = await add([new File([wavBytes(samples, SAMPLE_RATE)], `${score.title || t("rows.music")}.wav`, { type: "audio/wav" })]);
    if (added.length > 0) say("tool", t("composed"));
  });
  const exportVideo = () => during("export", async (controller) => {
    const p = open.current;
    if (!p) return;
    const made = await renderCut({ cut: p.cut, media: p.media, file: async (id) => { const f = files.current.get(id); if (!f) throw new Error("lost"); return f; }, signal: controller.signal, onProgress: (share) => setBusy({ what: "export", share }) });
    save(made.blob, made.ext);
    say("tool", t("exported"));
    // Told even when the person is looking at another tab: on the tab itself.
    if (document.hidden) {
      const was = document.title;
      document.title = `✓ ${was}`;
      document.addEventListener("visibilitychange", () => { document.title = was; }, { once: true });
    }
  });
  function save(blob: Blob, ext: string) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${(open.current?.cut.title ?? "").replace(/[^\p{L}\p{M}\p{N} _-]+/gu, "").trim().slice(0, 60) || "video"}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 20_000);
  }
  return { t, list, project, past, turns, setTurns, busy, say, url, add, edit, change, undo, restore, openProject, close, remove, ask, subtitle, unheard, tighten, compose, exportVideo, save, stop: () => stopWork(abort.current) };
}
