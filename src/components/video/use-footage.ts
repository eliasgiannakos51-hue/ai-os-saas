"use client";

import { useNotAllowed } from "@/components/safety/use-not-allowed";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useCredits } from "@/components/credits/credits-context";
import type { ShellTurn } from "@/components/shell/tool-shell";
import { needsLargeActionConfirmation } from "@/lib/billing/credit-formula";
import { DEFAULTS } from "@/lib/billing/pricing-config";
import { joinScenes, type JoinScene } from "@/lib/footage/join";
import { isBusy, stateOf, wordsOn, type ClipMode, type ClipSize, type Edit, type Plan, type Scene, type SceneState, type Take } from "@/lib/footage/plan";
import { WorkController, stopWork } from "@/lib/work/client";

/**
 * WHAT VIDEO AND FILMS SHARE ON THE SCREEN: the work that is open and what is being made
 * of it, asked about every few seconds while there is any; the list of earlier ones; the
 * one press at a time, its price asked twice when it is large; and the file, put together
 * in this browser (lib/footage/join.ts).
 */
export type Project = { id: string; kind: "video" | "film"; title: string; plan: Plan; takes: Take[]; spent: number; updatedAt: string };
export type Listed = { id: string; title: string; updatedAt: string; cover: string | null };
/** In credits, on this account. `clips`: one of so many seconds, in each quality and size; null without a provider. */
export type FootagePrices = { picture: number | null; clips: Record<ClipMode, Record<ClipSize, number[]>> | null };
type Busy = { what: "write" | "change" | "draw" | "shoot" | "join" | "music"; share?: number } | null;

const EVERY_MS = 3500;

export function useFootage(kind: "video" | "film", initialList: Listed[], initialId: string | null) {
  const t = useTranslations("dashboard.footage");
  const tSteps = useTranslations("aiSteps");
  const locale = useLocale();
  const { refresh: refreshCredits } = useCredits();
  const [list, setList] = useState(initialList);
  const [project, setProject] = useState<Project | null>(null);
  const [turns, setTurns] = useState<ShellTurn[]>([]);
  const [busy, setBusy] = useState<Busy>(null);
  const [confirming, setConfirming] = useState<{ credits: number; go: () => void } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const openId = useRef<string | null>(null);
  openId.current = project?.id ?? null;

  const say = useCallback((role: "user" | "tool", text: string) => { if (text) setTurns((all) => [...all, { id: `${role}${all.length}`, role, text }]); }, []);
  const notAllowed = useNotAllowed();
  const refusal = (data: Record<string, unknown> | null): string => {
    const not = notAllowed(data);
    if (not) return not;
    switch (String(data?.code ?? "")) {
      case "too_short": return t("errors.tooShort");
      case "too_long": return t("errors.tooLong", { limit: Number(data?.limit ?? 0) });
      case "insufficient_credits": return t("errors.credits");
      case "rate_limited":
      case "bypass_ceiling": return t("errors.busy");
      case "not_configured": return t("errors.notConfigured");
      case "declined": return String(data?.why ?? "");
      case "no_picture": return t("errors.drawFirst");
      case "price_changed": return t("errors.price", { count: Number(data?.credits ?? 0) });
      case "unreadable_picture": return t("errors.picture");
      case "stopped": return tSteps("stopped");
      case "ai_unavailable": return t("errors.unavailable");
      case "not_found": return t("errors.gone");
      default: return t("errors.failed");
    }
  };

  const put = useCallback((next: Project | null | undefined) => {
    if (!next) return;
    // An answer about one that was closed in the meantime does not open it again.
    setProject((was) => (was && was.id !== next.id ? was : next));
    setList((all) => {
      const cover = stateOf(next.plan.scenes[0], next.takes).picture?.url ?? null;
      return [{ id: next.id, title: next.title, updatedAt: next.updatedAt, cover }, ...all.filter((x) => x.id !== next.id)];
    });
  }, []);

  /** Asks for something and waits for it. What comes back of the project is put on the screen. */
  async function call(url: string, body: Record<string, unknown>, now: NonNullable<Busy>, method = "POST"): Promise<Record<string, unknown> | null> {
    setBusy(now);
    const controller = new WorkController();
    abort.current = controller;
    try {
      const response = await fetch(url, { method, headers: controller.headers({ "Content-Type": "application/json" }), signal: controller.signal, body: JSON.stringify({ ...body, locale }) });
      const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      void refreshCredits();
      if (response.ok && data?.ok) {
        if (data.project) put(data.project as Project);
        return data;
      }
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
  function withConfirm(credits: number, go: () => void) {
    if (needsLargeActionConfirmation(credits, DEFAULTS)) setConfirming({ credits, go });
    else go();
  }

  // -- looking at what is being made --
  const id = project?.id ?? null;
  const making = project?.takes.some(isBusy) ?? false;
  useEffect(() => {
    if (!id || !(making || busy?.what === "draw" || busy?.what === "shoot")) return;
    let live = true;
    const timer = setInterval(async () => {
      const data = await fetch(`/api/footage/${id}`).then((r) => r.json()).catch(() => null);
      if (!live || !data?.ok || openId.current !== id) return;
      const before = project?.takes.filter(isBusy).length ?? 0;
      put(data.project as Project);
      if ((data.project as Project).takes.filter(isBusy).length < before) void refreshCredits();
    }, EVERY_MS);
    return () => { live = false; clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asked again while anything is being made, not at every answer
  }, [id, making, busy?.what]);

  const open = useCallback(async (which: string) => {
    const data = await fetch(`/api/footage/${which}`).then((r) => r.json()).catch(() => null);
    if (!data?.ok) { say("tool", t("errors.gone")); return; }
    setProject(data.project as Project);
    setTurns([]);
  }, [say, t]);
  useEffect(() => { if (initialId) void open(initialId); }, [initialId, open]);

  // -- by hand, and free --
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const edit = useCallback((change: Edit, guess?: (plan: Plan) => Plan) => {
    if (!id) return;
    if (guess) setProject((was) => (was ? { ...was, plan: guess(was.plan) } : was));
    queue.current = queue.current.then(async () => {
      const data = await fetch(`/api/footage/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ edit: change }) }).then((r) => r.json()).catch(() => null);
      if (data?.ok) put(data.project as Project);
      else say("tool", t("errors.failed"));
    });
    return queue.current;
  }, [id, put, say, t]);
  async function stop() {
    if (abort.current) stopWork(abort.current);
    if (id && making) {
      const data = await fetch(`/api/footage/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stop: true }) }).then((r) => r.json()).catch(() => null);
      if (data?.ok) put(data.project as Project);
      void refreshCredits();
    }
  }
  async function remove(which: string) {
    const data = await fetch(`/api/footage/${which}`, { method: "DELETE" }).then((r) => r.json()).catch(() => null);
    if (!data?.ok) { say("tool", t("errors.failed")); return; }
    setList((all) => all.filter((x) => x.id !== which));
    if (openId.current === which) setProject(null);
  }

  const shoot = (what: "picture" | "clip", scenes: string[], credits: number) => withConfirm(credits, () => { if (id) void call(`/api/footage/${id}/shoot`, { what, scenes, credits }, { what: what === "clip" ? "shoot" : "draw" }); });

  /** The file: every scene that is in it, one after the other. */
  async function download(endTitle?: string) {
    if (!project) return;
    const { plan, takes } = project;
    setBusy({ what: "join", share: 0 });
    const controller = new AbortController();
    abort.current = controller;
    try {
      const scenes: JoinScene[] = plan.scenes.filter((s) => !s.off).map((s) => { const now = stateOf(s, takes); return { picture: now.picture?.url ?? null, clip: now.clip?.url ?? null, seconds: s.seconds, words: wordsOn(plan, s) }; }).filter((s) => s.picture || s.clip);
      const made = await joinScenes({ scenes, ratio: plan.ratio, size: scenes.some((s) => s.clip) ? plan.size : "720p", sound: plan.sound, music: plan.music, credits: endTitle, signal: controller.signal, onProgress: (share) => setBusy({ what: "join", share }) });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(made.blob);
      a.download = `${project.title.replace(/[^\p{L}\p{M}\p{N} _-]+/gu, "").trim().slice(0, 60) || "video"}.${made.ext}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      say("tool", t("joined", { format: made.ext.toUpperCase() }));
    } catch (err) {
      say("tool", controller.signal.aborted ? tSteps("stopped") : err instanceof Error && err.message === "no_encoder" ? t("errors.encoder") : t("errors.join"));
    } finally {
      abort.current = null;
      setBusy(null);
    }
  }
  /** A score for under it, written by the Audio tool's own writer and for its price. */
  async function addMusic(said: string) {
    const data = await call("/api/audio/compose", { said, score: null }, { what: "music" });
    if (data?.score) await edit({ what: "music", score: data.score as Plan["music"] });
  }

  const states = new Map<string, SceneState>();
  if (project) for (const x of [...project.plan.scenes, ...project.plan.people, ...project.plan.places]) states.set(x.id, stateOf(x, project.takes));
  const none: SceneState = { picture: null, clip: null, busy: null, failed: null };
  const stateFor = (x: { id: string }): SceneState => states.get(x.id) ?? none;
  /** What a card says under its name, when it is not simply there. */
  const noteFor = (x: Scene | { id: string }): string | null => {
    const s = stateFor(x);
    if (s.busy) return s.busy.status === "waiting" ? t("state.waiting") : s.busy.kind === "clip" ? t("state.filming") : t("state.drawing");
    if (s.failed && !(s.failed.kind === "picture" ? s.picture : s.clip)) return s.failed.status === "refused" ? t("state.refused") : t("state.failed");
    return null;
  };

  return { t, locale, list, project, setProject, turns, setTurns, say, busy, making, confirming, setConfirming, withConfirm, call, open, edit, stop, remove, shoot, download, addMusic, stateFor, noteFor };
}
export type Footage = ReturnType<typeof useFootage>;
