"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ClipEditor, type ClipEditorHandle } from "@/components/editing/clip-editor";
import { useLocale, useTranslations } from "next-intl";
import { useCredits } from "@/components/credits/credits-context";
import { WorkController, stopWork } from "@/lib/work/client";
import { sampleFrames } from "@/lib/editing/frames";
import { isWatchAsk, watchText, type Watch } from "@/lib/editing/watch";
import { LayoutGrid, Shapes, ZoomIn, Film, Clapperboard } from "lucide-react";
import { Earth } from "@/components/brand/earth";
import { CineEditor } from "@/components/editing/cine-editor";
import { ACTION, OPTION, ToolShell, type ShellTurn } from "@/components/shell/tool-shell";
import { joinScenes } from "@/lib/footage/join";
import { stateOf, wordsOn } from "@/lib/footage/plan";
import { bringSpeech } from "@/components/audio/bring-speech";
import type { Project } from "@/components/video/use-footage";

type Turn = { id: string; role: "user" | "tool"; text: string };

/**
 * EDITING (owner, "18. EDITING: ΛΕΙΤΟΥΡΓΙΚΟ, ΜΕ ΜΗΧΑΝΗ REMOTION",
 * 2026-10-30), Κομμάτι 2 ONLY — the owner's own stop-gate: the screen
 * and its two new tool buttons, nothing wired further until "εγκρίνω".
 *
 * A real editor opens straight into a workspace, not a "describe what
 * you want" wait — so the workspace is OPEN BY DEFAULT here, the one
 * deliberate deviation from Image's "empty until something exists"
 * shape. It can still be closed back to the composer (the back arrow
 * on a phone, the ✕ on desktop — both built into ToolShell already)
 * and reopened from the one `options` button, so the field piece 3
 * will use stays reachable on every device, never a dead end.
 *
 * The tools rail carries exactly the two buttons the directive names —
 * Zoom, Graphics — both inert today. Background/cuts/subtitles/etc.
 * (pieces 5-9) are NOT drawn here: the directive's piece 2 names only
 * these two, and the reference image never arrived to show the rest.
 */
export function EditingShell({ cineAuto = false, cineOpen = false, cineFromComputer = false, leading }: { cineAuto?: boolean; cineOpen?: boolean; cineFromComputer?: boolean; /** The way back to the montage (components/editing/cut-stage.tsx). */ leading?: ReactNode }) {
  const t = useTranslations("dashboard.editing");
  const tNames = useTranslations("dashboard.tools.names");
  const tExamples = useTranslations("dashboard.comingSoon.examples.editing");

  const [turns, setTurns] = useState<Turn[]>([]);
  const [pane, setPane] = useState<"workspace" | null>("workspace");
  // «Αυτόματο μοντάζ» (the owner, 2026-12-30): the Iron-Man auto edit, behind
  // its own switch; the clip editor stays the default mode.
  const [mode, setMode] = useState<"clips" | "cine">(cineAuto && cineOpen ? "cine" : "clips");
  const say = (role: Turn["role"], text: string) => setTurns((prev) => [...prev, { id: `${role}${prev.length}`, role, text }]);

  // THE PERSON'S OWN VIDEO, CUT ON THE DEVICE (2026-12-19; components/
  // editing/clip-editor.tsx): attached with the field's «+», never uploaded.
  // Words in the field are read as an edit there («0:30-1:10», «4
  // κομμάτια», «κάθετο»), free; with no video yet, the field says to add one.
  const [file, setFile] = useState<File | null>(null);
  const locale = useLocale();
  const { refresh: refreshCredits } = useCredits();
  const [watching, setWatching] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const clipsRef = useRef<ClipEditorHandle | null>(null);
  function take(chosen: File) {
    setFile(chosen);
    setPane("workspace");
    say("user", chosen.name);
    say("tool", t("clips.loaded"));
  }
  // «SEND TO EDITING», from Video or Films: ?footage=<its id>, asked for as the person's
  // own, put together here as one file, and opened as if it had been chosen.
  const tFootage = useTranslations("dashboard.footage");
  const [bringing, setBringing] = useState<number | null>(null);
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const id = query.get("footage"), speech = query.get("speech");
    if (speech) {
      // And what Audio said: its one file, put together the same way.
      window.history.replaceState(null, "", window.location.pathname);
      void bringSpeech(speech).then((file) => (file ? take(file) : say("tool", tFootage("errors.join"))));
      return;
    }
    if (!id) return;
    window.history.replaceState(null, "", window.location.pathname);
    let live = true;
    void (async () => {
      setBringing(0);
      try {
        const data = (await fetch(`/api/footage/${encodeURIComponent(id)}`).then((r) => r.json())) as { ok?: boolean; project?: Project };
        if (!data.ok || !data.project) throw new Error("not found");
        const { plan, takes, title } = data.project;
        const scenes = plan.scenes.filter((s) => !s.off).map((s) => { const now = stateOf(s, takes); return { picture: now.picture?.url ?? null, clip: now.clip?.url ?? null, seconds: s.seconds, words: wordsOn(plan, s) }; }).filter((s) => s.picture || s.clip);
        const made = await joinScenes({ scenes, ratio: plan.ratio, size: plan.size, sound: plan.sound, music: plan.music, onProgress: (share) => { if (live) setBringing(share); } });
        if (live) take(new File([made.blob], `${title}.${made.ext}`, { type: made.blob.type }));
      } catch {
        if (live) say("tool", tFootage("errors.join"));
      } finally {
        if (live) setBringing(null);
      }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the address it was opened with
  }, []);
  function send(text: string) {
    say("user", text);
    if (!file) {
      say("tool", t("clips.attachFirst"));
      return;
    }
    setPane("workspace");
    // WHAT THE VIDEO SHOWS (2026-12-21, number 366 of the owner's list):
    // a question about the video goes to watch(), before the edit words.
    if (isWatchAsk(text)) return void watch(text);
    say("tool", clipsRef.current?.applyWords(text) === "done" ? t("clips.done") : t("clips.unknown"));
  }

  async function watch(question: string) {
    if (!file || watching) return;
    if (!file.type.startsWith("video/")) return say("tool", t("watch.notVideo"));
    setWatching(true);
    say("tool", t("watch.looking"));
    const controller = new WorkController();
    abortRef.current = controller;
    const url = URL.createObjectURL(file);
    try {
      const { frames, duration } = await sampleFrames(url);
      const response = await fetch("/api/editing/watch", {
        method: "POST",
        headers: controller.headers({ "Content-Type": "application/json" }),
        signal: controller.signal,
        body: JSON.stringify({ said: question, frames, duration, locale }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; code?: string; watch?: Watch } | null;
      if (!response.ok || !data?.ok || !data.watch) {
        const code = data?.code ?? "";
        say("tool", code === "insufficient_credits" ? t("watch.credits") : code === "stopped" ? t("watch.stopped") : t("watch.failed"));
        return;
      }
      say("tool", watchText(data.watch, { moments: t("watch.moments"), onScreen: t("watch.onScreen"), noSound: t("watch.noSound") }));
    } catch {
      say("tool", controller.signal.aborted ? t("watch.stopped") : t("watch.failed"));
    } finally {
      URL.revokeObjectURL(url);
      setWatching(false);
      abortRef.current = null;
      void refreshCredits();
    }
  }

  const shellTurns: ShellTurn[] = turns.map((turn) => ({ id: turn.id, role: turn.role, text: turn.text }));

  const work =
    pane === "workspace"
      ? {
          title: t("workspaceTitle"),
          actions: leading,
          body: (
            <div className="flex h-full gap-4">
              <div className="flex shrink-0 flex-col gap-1" data-testid="editing-tools-rail">
                <button type="button" disabled data-testid="editing-tool-zoom" aria-label={t("tools.zoom")} title={t("tools.zoom")} className={`${ACTION} relative opacity-60`}>
                  <ZoomIn className="h-4 w-4" aria-hidden="true" />
                  <span className="absolute end-1 top-1 h-1.5 w-1.5 rounded-full bg-muted" aria-hidden="true" />
                </button>
                <button type="button" disabled data-testid="editing-tool-graphics" aria-label={t("tools.graphics")} title={t("tools.graphics")} className={`${ACTION} relative opacity-60`}>
                  <Shapes className="h-4 w-4" aria-hidden="true" />
                  <span className="absolute end-1 top-1 h-1.5 w-1.5 rounded-full bg-muted" aria-hidden="true" />
                </button>
                {cineAuto && (
                  <button type="button" onClick={() => setMode((m) => (m === "cine" ? "clips" : "cine"))} aria-pressed={mode === "cine"} data-testid="editing-tool-cine" aria-label={t("cine.tool")} title={t("cine.tool")} className={`${ACTION} ${mode === "cine" ? "bg-foreground text-background" : ""}`}>
                    <Clapperboard className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>

              {cineAuto && mode === "cine" ? (
                <CineEditor onSay={(text) => say("tool", text)} startFromComputer={cineFromComputer} />
              ) : file ? (
                <div className="min-w-0 flex-1">
                  <ClipEditor ref={clipsRef} file={file} onSay={(text) => say("tool", text)} />
                </div>
              ) : (
                <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-3 text-center" data-testid="editing-no-material">
                  <Earth variant="small" px={72} />
                  <p className="max-w-xs text-sm text-muted" role={bringing === null ? undefined : "status"} data-testid="editing-bringing" data-busy={bringing !== null}>{bringing === null ? t("noMaterial") : tFootage("working.join", { percent: Math.round(bringing * 100) })}</p>
                  {/* THE FIRST THING TO DO, ON THE FIRST SCREEN (2026-12-20): the
                      workspace opens straight in (the owner's directive), so it
                      carries the way to fill it instead of only saying it is empty. */}
                  <p className="max-w-sm text-xs text-muted">{t("clips.what")}</p>
                  <label className={`${OPTION} cursor-pointer`} data-testid="editing-add-video">
                    <Film className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("clips.attach")}
                    <input type="file" accept="video/*,audio/*" className="sr-only" onChange={(e) => { const chosen = e.target.files?.[0]; if (chosen) take(chosen); e.target.value = ""; }} />
                  </label>
                </div>
              )}
            </div>
          ),
        }
      : null;

  return (
    <ToolShell
      name={tNames("editing")}
      help={leading}
      turns={shellTurns}
      placeholder={t("placeholder")}
      sending={watching}
      onSend={send}
      onStop={() => stopWork(abortRef.current)}
      attach={{
        accept: "video/*,audio/*",
        label: t("clips.attach"),
        onFiles: (files) => {
          if (files[0]) take(files[0]);
        },
      }}
      options={[
        <button key="workspace" type="button" onClick={() => setPane("workspace")} data-testid="editing-workspace-open" className={OPTION}>
          <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
          {t("workspaceTitle")}
        </button>,
      ]}
      empty={{
        heading: t("empty.heading"),
        examples: [
          { key: "a", label: tExamples("a") },
          { key: "b", label: tExamples("b") },
          { key: "c", label: tExamples("c") },
        ],
      }}
      work={work}
      onCloseWork={() => setPane(null)}
    />
  );
}
