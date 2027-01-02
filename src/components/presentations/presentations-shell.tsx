"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { arrived } from "@/lib/origin/carry";
import { useLocale, useTranslations } from "next-intl";
import { BarChart3, ChevronDown, FileDown, Image as ImageIcon, Play, Plus, X } from "lucide-react";
import { useToast } from "@/components/toast/toast-context";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { DownloadPdfButton, saveFileResponse } from "@/components/ui/download-pdf-button";
import { CostEstimateHint, useCostEstimate } from "@/components/credits/cost-estimate";
import { ToolShell, ChosenBox, OPTION, ACTION, workIsBeside, type ShellTurn } from "@/components/shell/tool-shell";
import { ShellHistoryColumn } from "@/components/shell/shell-history-column";
import { DeckSlides } from "@/components/presentations/deck-slides";
import { useChartSource } from "@/components/presentations/deck-chart";
import { SlidesStage } from "@/components/presentations/slides-stage";
import { PresentMode } from "@/components/presentations/present-mode";
import { useEditorShell } from "@/components/shell/editor-shell-context";
import { useHandSave } from "@/components/shell/use-hand-save";
import { ClientLinkMenu } from "@/components/client-link/client-link-menu";
import { VersionsMenu } from "@/components/shell/versions-menu";
import { sameDeck } from "@/lib/presentations/by-hand";
import type { ChatComposerHandle } from "@/components/chat/chat-composer";
import { createClient } from "@/lib/supabase/client";
import {
  ACCEPTED_ATTACHMENT_IMAGE_TYPES,
  CREATE_ATTACHMENT_BUCKET,
  MAX_ATTACHMENT_IMAGE_BYTES,
  buildAttachmentImagePath,
} from "@/lib/create-attachment-image";
import {
  DEFAULT_SLIDES,
  IMAGE_SOURCES,
  MAX_DECK_DESCRIPTION_CHARS,
  MAX_INSTRUCTION_CHARS,
  MAX_OWN_IMAGES,
  MAX_SLIDES,
  MIN_INSTRUCTION_CHARS,
  MIN_SLIDES,
  deckEditEstimateInputChars,
  deckEstimateInputChars,
  type Deck,
  type ImageSource,
  type Slide,
  parseStoredDeck,
} from "@/lib/presentations/deck";
import type { DeckRow, NoteRow } from "@/lib/presentations/rows";
import { MAX_UPLOAD_BYTES } from "@/lib/data-analysis/limits";
import { WorkController, stopWork } from "@/lib/work/client";
import { keepForTeam } from "@/components/team/use-thing";

/** What a spreadsheet given to Slides is, while it is read and after. */
type DataFile = { name: string; state: "reading" | "ready" | "failed"; id?: string; rows?: number; error?: string };
/** The files a chart is made from: what api/data-analysis/upload reads. */
const DATA_ACCEPT = ".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

type Open = { id: string | null; deck: Deck };

/** How many steps «Undo» goes back. */
const MOST_UNDO = 40;

/**
 * SLIDES IN THE SHELL (MASTER 14.3, package 3), for everybody (its switch
 * was removed 2026-10-23). The same routes as
 * components/presentations/presentations-workspace.tsx, the older page,
 * which no address draws any more but which still holds DeckRow and NoteRow.
 *
 * The first thing said in the field writes the deck; while a saved deck is
 * open, what is said next CHANGES it (/api/presentations/[id]/edit), the
 * way a conversation works. The slides open beside the conversation, with
 * PowerPoint and PDF on top. Four options under the field: how many
 * slides, where the pictures come from, what was made before, and a new
 * deck.
 *
 * BOXES (package 4): a slide's number and title are pressed to choose it,
 * and the next change goes with its index — the route keeps every other
 * slide exactly as stored (lib/presentations/deck.ts, keepOnlySlide).
 *
 * A CHART FROM A FILE (package 13), behind the switch "slides-charts": the
 * field's «+» (or a paste, or a drop) takes a CSV or Excel file, which is
 * read at once by api/data-analysis/upload — free, no model — and becomes
 * a chip saying how many rows it has. The deck written next is made from
 * it: its id goes with the brief, and the route computes the charts from
 * the rows. The file stays in Analyze, where its chart slide links to.
 */
export function PresentationsShell({
  initialDescription,
  initialData,
  initialOpenId = null,
  decks,
  notes,
  ownImageUrls,
  unsplashConfigured,
  chartsFromFile = false,
  stage = false,
  client = false,
}: {
  initialDescription?: string;
  /** A table that is already in Analyze, sent here to be charted. */
  initialData?: { id: string; name: string; rows: number };
  /** A deck to open on arrival — `?record=` from the Library or a star. */
  initialOpenId?: string | null;
  decks: DeckRow[];
  notes: NoteRow[];
  ownImageUrls: Record<string, string>;
  unsplashConfigured: boolean;
  /** The switch "slides-charts", read by the page. */
  chartsFromFile?: boolean;
  /** The switch "slides-stage": the approved screen (components/presentations/slides-stage.tsx). */
  stage?: boolean;
  /** «Στον πελάτη» (the switch "client-link", components/client-link/client-link-menu.tsx). */
  client?: boolean;
}) {
  const wide = useEditorShell();
  const chartSource = useChartSource();
  const t = useTranslations("presentations");
  const tShell = useTranslations("dashboard.toolShell");
  const tNames = useTranslations("dashboard.tools.names");
  const tSteps = useTranslations("aiSteps");
  const locale = useLocale();
  const router = useRouter();
  const { addToast } = useToast();
  const supabase = useMemo(() => createClient(), []);
  const composerRef = useRef<ChatComposerHandle>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [slideCount, setSlideCount] = useState<number>(DEFAULT_SLIDES);
  const [imageSource, setImageSource] = useState<ImageSource>(unsplashConfigured ? "unsplash" : "none");
  const [ownFiles, setOwnFiles] = useState<{ file: File; preview: string }[]>([]);
  const [localImageUrls, setLocalImageUrls] = useState<Record<string, string>>({});
  const [choosing, setChoosing] = useState<"count" | "images" | null>(null);
  const [length, setLength] = useState(initialDescription?.length ?? 0);
  const [running, setRunning] = useState(false);
  const [turns, setTurns] = useState<{ id: string; role: "user" | "tool"; text: string; deck?: Open }[]>([]);
  const [open, setOpenDeck] = useState<Open | null>(() => {
    const asked = initialOpenId ? decks.find((d) => d.id === initialOpenId) : undefined;
    return asked?.deck ? { id: asked.id, deck: asked.deck } : null;
  });
  // The chosen slide of the open deck, or null for the whole deck. Any
  // other deck opening forgets it: an index means nothing in another deck.
  const [box, setBox] = useState<number | null>(stage && open?.id ? 0 : null);
  // The slide open in the middle of the stage. It is also the chosen one, until
  // its chip is taken off the field: then what is said is about the whole deck.
  const [at, setAt] = useState(0);
  const [presenting, setPresenting] = useState(false);
  // THE DECK AS IT IS NOW, by id. The page's own list is what it was when the
  // page was drawn, and a card in the conversation is what it was that turn;
  // opening either must not bring back slides that were since changed by hand.
  const newest = useRef(new Map<string, Deck>());
  const [before, setBefore] = useState<Deck[]>([]);
  // What the account has of each, by id: for one that a team writes too, what was changed here is put together with theirs from it.
  const inAccount = useRef(new Map<string, Deck>());
  const { saving, later: saveLater, now: saveNow, clear: clearSaving } = useHandSave<Deck>(async (id, deck) => {
    const res = await fetch(`/api/presentations/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ deck }), keepalive: true });
    if (res.ok) inAccount.current.set(id, deck);
    const item = res.status === 409 ? ((await res.json().catch(() => null)) as { item?: string } | null)?.item : undefined;
    if (!item) return res.ok;
    keepForTeam(item, { base: inAccount.current.get(id) ?? decks.find((d) => d.id === id)?.deck ?? deck, mine: deck });
    router.push(`/dashboard/team?item=${item}&write=1`);
    return true;
  });
  const setOpen = (next: Open | null) => {
    void saveNow();
    setOpenDeck(next && stage && next.id ? { id: next.id, deck: newest.current.get(next.id) ?? next.deck } : next);
    setBox(stage && next?.id ? 0 : null);
    setAt(0);
    setBefore([]);
    clearSaving();
  };

  /** A change by hand: on the screen at once, in the account a moment later. */
  function handChange(next: Deck, to?: number, undo = true) {
    if (!open?.id || sameDeck(open.deck, next)) return;
    if (undo) setBefore((list) => [...list.slice(-(MOST_UNDO - 1)), open.deck]);
    setOpenDeck({ id: open.id, deck: next });
    newest.current.set(open.id, next);
    const index = Math.min(Math.max(0, to ?? at), next.slides.length - 1);
    setAt(index);
    setBox((b) => (b === null ? null : index));
    saveLater(open.id, next);
  }
  // Opened from a link: the deck is shown at once, beside the conversation
  // on a computer and over it on a phone; a note, which has no slides,
  // opens what was made before, where it is listed.
  const [pane, setPane] = useState<"deck" | null>(() => (open ? "deck" : null));
  const [exporting, setExporting] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const [dataFile, setDataFile] = useState<DataFile | null>(initialData ? { ...initialData, state: "ready" } : null);
  // THE [◧] COLUMN, remembered per device — same key shape as
  // Chat's own (components/chat/chat-workspace.tsx, components/chat/conversation-column.tsx).
  const [historyOpen, setHistoryOpen] = useState(false);
  useEffect(() => {
    try {
      setHistoryOpen(window.localStorage.getItem("ionexa.slidesHistoryColumn") === "open");
    } catch {
      /* private window or storage off: closed, which is the default */
    }
  }, []);
  function toggleHistory() {
    setHistoryOpen((isOpen) => {
      const next = !isOpen;
      try {
        window.localStorage.setItem("ionexa.slidesHistoryColumn", next ? "open" : "closed");
      } catch {
        /* nothing to persist to; the toggle still works for this visit */
      }
      return next;
    });
  }

  // WHILE A SAVED DECK IS THE CURRENT ONE, THE FIELD CHANGES IT — also
  // with the work area closed, which on a phone is the only way to reach
  // the field at all. "New deck" is how to start another.
  const editing = Boolean(open?.id);
  const estimate = useCostEstimate("presentationGenerate", { inputChars: deckEstimateInputChars(length, slideCount) });
  const editEstimate = useCostEstimate("presentationEdit", {
    inputChars: open ? deckEditEstimateInputChars(open.deck, length) : 0,
  });

  function imageUrlFor(slide: Slide): string | null {
    if (!slide.image) return null;
    if (slide.image.kind === "unsplash") return slide.image.url;
    return ownImageUrls[slide.image.path] ?? localImageUrls[slide.image.path] ?? null;
  }

  function say(role: "user" | "tool", text: string, deck?: Open) {
    setTurns((prev) => [...prev, { id: `${role}${prev.length}`, role, text, deck }]);
  }

  function addOwnFiles(event: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (picked.length === 0) return;
    setOwnFiles((prev) => {
      const room = MAX_OWN_IMAGES - prev.length;
      const accepted = picked
        .filter((f) => (ACCEPTED_ATTACHMENT_IMAGE_TYPES as readonly string[]).includes(f.type) && f.size <= MAX_ATTACHMENT_IMAGE_BYTES)
        .slice(0, Math.max(0, room));
      if (accepted.length < picked.length) addToast(t("errors.imageRejected", { max: MAX_OWN_IMAGES }), "error");
      return [...prev, ...accepted.map((file) => ({ file, preview: URL.createObjectURL(file) }))];
    });
  }

  async function uploadOwnFiles(): Promise<string[]> {
    if (ownFiles.length === 0) return [];
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return [];
    const results = await Promise.all(
      ownFiles.map(async ({ file, preview }) => {
        const path = buildAttachmentImagePath(user.id, file.name);
        const { error } = await supabase.storage.from(CREATE_ATTACHMENT_BUCKET).upload(path, file, { contentType: file.type });
        return { path, preview, error };
      })
    );
    const failures = results.filter((r) => r.error);
    // Storage's own message is English; the reader gets the screen's words.
    if (failures.length > 0) addToast(t("errors.uploadFailed"), "error");
    const ok = results.filter((r) => !r.error);
    setLocalImageUrls((prev) => ({ ...prev, ...Object.fromEntries(ok.map((r) => [r.path, r.preview])) }));
    return ok.map((r) => r.path);
  }

  // THE SPREADSHEET, READ AS SOON AS IT IS GIVEN: one file, the last one
  // given. The upload is free and makes no model call; what it answers —
  // the rows, or why the file could not be read — is said on the chip.
  async function addDataFile(files: File[]) {
    const file = files[files.length - 1];
    if (!file) return;
    if (!/\.(csv|xlsx)$/i.test(file.name)) {
      setDataFile({ name: file.name, state: "failed", error: t("chart.failed.type") });
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setDataFile({ name: file.name, state: "failed", error: t("chart.failed.tooLarge", { mb: Math.round(MAX_UPLOAD_BYTES / (1024 * 1024)) }) });
      return;
    }
    setDataFile({ name: file.name, state: "reading" });
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch("/api/data-analysis/upload", { method: "POST", body: form });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.id) {
        const code = String(body?.error ?? "");
        const error =
          code === "too_large"
            ? t("chart.failed.tooLarge", { mb: Math.round(MAX_UPLOAD_BYTES / (1024 * 1024)) })
            : code === "unreadable"
              ? t("chart.failed.unreadable")
              : code === "too_many_uploads"
                ? t("chart.failed.tooMany")
                : t("chart.failed.other");
        setDataFile({ name: file.name, state: "failed", error });
        return;
      }
      setDataFile({ name: file.name, state: "ready", id: String(body.id), rows: Number(body.rowCount ?? 0) });
    } catch {
      setDataFile({ name: file.name, state: "failed", error: t("chart.failed.other") });
    }
  }

  function refusal(code: string, limit: number): string {
    return code === "too_long"
      ? t("errors.tooLong", { limit })
      : code === "too_short"
        ? t("errors.tooShort")
        : code === "insufficient_credits" || code === "reserve_failed"
          ? t("errors.insufficient")
          : code === "rate_limited" || code === "bypass_ceiling"
            ? t("errors.rateLimited")
            : code === "ai_unavailable" || code === "not_configured"
              ? t("errors.unavailable")
              : code === "unusable"
                ? t("errors.unusable")
                : code === "no_chart_data"
                  ? t("chart.noData")
                : code === "data_not_found" || code === "bad_data"
                  ? t("chart.gone")
                : code === "not_included"
                  ? t("edit.notIncluded")
                  : code === "no_deck"
                    ? t("edit.noDeck")
                    : code === "bad_slide"
                      ? tShell("box.lost")
                    : code === "not_saved"
                      ? t("edit.notSaved")
                      : t("errors.failed");
  }

  async function write(description: string) {
    if (running) return;
    say("user", description);
    setRunning(true);
    const controller = new WorkController();
    abortRef.current = controller;
    // THE PHOTOGRAPHS ARE UNDONE IF NO DECK COMES BACK TO HOLD THEM, as on
    // the page: every exit that is not a saved deck removes what was put
    // in create-attachments for it.
    let uploaded: string[] = [];
    const discardUploads = async () => {
      if (uploaded.length === 0) return;
      const paths = uploaded;
      uploaded = [];
      try {
        await supabase.storage.from(CREATE_ATTACHMENT_BUCKET).remove(paths);
      } catch {
        /* the run has already failed; a cleanup message would be noise */
      }
    };
    try {
      const ownImagePaths = imageSource === "own" ? await uploadOwnFiles() : [];
      uploaded = ownImagePaths;
      const response = await fetch("/api/presentations/generate", {
        method: "POST",
        headers: controller.headers({ "Content-Type": "application/json" }),
        signal: controller.signal,
        body: JSON.stringify({
          description: description.slice(0, MAX_DECK_DESCRIPTION_CHARS),
          slideCount,
          imageSource,
          ownImagePaths,
          locale,
          ...(chartsFromFile && dataFile?.state === "ready" && dataFile.id ? { dataId: dataFile.id } : {}),
        }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        say("tool", refusal(String(body?.error ?? ""), MAX_DECK_DESCRIPTION_CHARS));
        await discardUploads();
        return;
      }
      uploaded = [];
      const made: Open = { id: (body?.id as string | null) ?? null, deck: body?.deck as Deck };
      say("tool", tShell("slides.done", { title: made.deck.title, count: made.deck.slides.length }), made);
      // The deck is made from the file; the next one starts without it.
      setDataFile(null);
      if (body?.images && body.images.wanted > 0 && body.images.found === 0 && imageSource !== "none") say("tool", t("result.noPhotoFound"));
      if (made.id) { arrived({ kind: "slides", id: made.id }, description); newest.current.set(made.id, made.deck); inAccount.current.set(made.id, made.deck); }
      setOpen(made);
      setPane("deck");
      router.refresh();
    } catch {
      say("tool", controller.signal.aborted ? tSteps("stopped") : t("errors.failed"));
      await discardUploads();
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setRunning(false);
    }
  }

  async function change(instruction: string, at: number | null = box): Promise<boolean> {
    if (running || !open?.id) return false;
    say("user", instruction);
    if (instruction.trim().length < MIN_INSTRUCTION_CHARS) {
      say("tool", t("errors.tooShort"));
      return false;
    }
    setRunning(true);
    // STOP REACHES A CHANGE TOO (found 2026-10-08 by
    // scripts/tests/tool-shell-edges.prodtest.mjs): the field shows Stop while
    // this runs, and the edit route stops the model on the request's own
    // abort (api/presentations/[id]/edit, `signal: request.signal`).
    const controller = new WorkController();
    abortRef.current = controller;
    try {
      // The change is made to the deck the account has: what was done by hand goes there first.
      if (stage && !(await saveNow())) {
        say("tool", t("stage.notSaved"));
        return false;
      }
      const response = await fetch(`/api/presentations/${open.id}/edit`, {
        method: "POST",
        headers: controller.headers({ "Content-Type": "application/json" }),
        signal: controller.signal,
        body: JSON.stringify({ instruction: instruction.slice(0, MAX_INSTRUCTION_CHARS), ...(at === null ? {} : { slideIndex: at }) }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        say("tool", refusal(String(body?.error ?? ""), MAX_INSTRUCTION_CHARS));
        return false;
      }
      const changed: Open = { id: String(body.id), deck: body.deck as Deck };
      say("tool", at === null ? tShell("slides.changed") : tShell("box.slideChanged", { n: at + 1 }), changed);
      // The same slide stays chosen: the next words are usually about it.
      if (stage && changed.id) {
        setBefore((list) => [...list.slice(-(MOST_UNDO - 1)), open.deck]);
        newest.current.set(changed.id, changed.deck);
        inAccount.current.set(changed.id, changed.deck);
        setAt((v) => Math.min(at ?? v, changed.deck.slides.length - 1));
      }
      setOpenDeck(changed);
      setPane("deck");
      router.refresh();
      return true;
    } catch {
      say("tool", controller.signal.aborted ? tSteps("stopped") : t("errors.failed"));
      return false;
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setRunning(false);
    }
  }

  async function exportPptx(id: string) {
    if (exporting) return;
    setExporting(true);
    try {
      if (stage && !(await saveNow())) {
        addToast(t("stage.notSaved"), "error");
        return;
      }
      const res = await fetch(`/api/presentations/${id}/pptx`);
      if (!res.ok) {
        addToast(t("errors.exportFailed"), "error");
        return;
      }
      saveFileResponse(await res.blob(), res, "presentation.pptx");
    } catch {
      addToast(t("errors.exportFailed"), "error");
    } finally {
      setExporting(false);
    }
  }

  // THE CONFIRM IS THE HISTORY COLUMN'S OWN (ShellHistoryColumn): this
  // deletes outright once it has already been asked.
  async function removeDeck(id: string): Promise<void> {
    const { error } = await supabase.from("ai_presentations").delete().eq("id", id);
    if (error) {
      addToast(t("errors.failed"), "error");
      return;
    }
    if (open?.id === id) setOpen(null);
    router.refresh();
  }

  const shellTurns: ShellTurn[] = turns.map((turn) =>
    turn.deck
      ? {
          id: turn.id,
          role: turn.role,
          text: turn.text,
          card: {
            title: turn.deck.deck.title,
            open: pane === "deck" && (stage && turn.deck.id ? open?.id === turn.deck.id : open === turn.deck),
            onOpen: () => {
              if (!stage || !open || open.id !== turn.deck!.id) setOpen(turn.deck!);
              setPane("deck");
            },
          },
        }
      : { id: turn.id, role: turn.role, text: turn.text }
  );

  const work =
    pane === "deck" && open
      ? {
          title: open.deck.title,
          status: stage ? t("result.slidesCount", { count: open.deck.slides.length }) : undefined,
          primary: stage && wide ? { label: t("stage.present"), icon: <Play className="h-4 w-4" aria-hidden="true" />, onClick: () => setPresenting(true) } : undefined,
          actions: open.id ? (
            <>
              {client && open.id && <ClientLinkMenu kind="slides" id={open.id} before={stage ? saveNow : undefined} credits={editEstimate.credits} disabled={running} onUse={(c) => change(c.body, c.part === "" || Number(c.part) >= open.deck.slides.length ? null : Number(c.part))} />}
              {stage && (
                <VersionsMenu
                  tool="slides"
                  id={open.id}
                  before={saveNow}
                  disabled={running}
                  onRestored={(content) => {
                    const deck = parseStoredDeck(content);
                    if (!deck || !open.id) return;
                    newest.current.set(open.id, deck);
                    inAccount.current.set(open.id, deck);
                    setBefore((list) => [...list.slice(-(MOST_UNDO - 1)), open.deck]);
                    setOpenDeck({ id: open.id, deck });
                    setAt((v) => Math.min(v, deck.slides.length - 1));
                    setBox((v) => (v === null ? null : Math.min(v, deck.slides.length - 1)));
                  }}
                />
              )}
              {stage && !wide && (
                <button type="button" onClick={() => setPresenting(true)} aria-label={t("stage.present")} title={t("stage.present")} data-testid="slides-present" className={ACTION}>
                  <Play className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={() => exportPptx(open.id as string)}
                disabled={exporting}
                aria-label={t("result.exportPptx")}
                title={t("result.exportPptx")}
                data-testid="slides-pptx"
                className={ACTION}
              >
                <FileDown className="h-4 w-4" aria-hidden="true" />
              </button>
              <DownloadPdfButton href={`/api/presentations/${open.id}/pdf`} label={t("result.exportPdf")} fallbackName="presentation" className={OPTION} before={stage ? saveNow : undefined} />
            </>
          ) : null,
          body: stage && open.id ? (
            <SlidesStage
              deck={open.deck}
              at={Math.min(at, open.deck.slides.length - 1)}
              onAt={(index) => {
                setAt(index);
                setBox(index);
              }}
              onChange={(next, to) => handChange(next, to)}
              onUndo={() => {
                const last = before[before.length - 1];
                if (!last) return;
                setBefore((list) => list.slice(0, -1));
                handChange(last, undefined, false);
              }}
              canUndo={before.length > 0}
              saving={saving}
              imageUrlFor={imageUrlFor}
              sourceText={chartSource}
              wide={wide}
              busy={running}
            />
          ) : open.id ? (
            <>
              <p className="mb-3 text-xs text-muted">{tShell("box.hint")}</p>
              <DeckSlides
                deck={open.deck}
                imageUrlFor={imageUrlFor}
                selected={box}
                onSelect={(index) => {
                  setBox((v) => (v === index ? null : index));
                  // On a phone the work covers the field: back to it.
                  if (!workIsBeside()) setPane(null);
                  composerRef.current?.focus();
                }}
              />
            </>
          ) : (
            <DeckSlides deck={open.deck} imageUrlFor={imageUrlFor} />
          ),
        }
      : null;

  // Literal keys, for the same reason as in components/presentations/deck-slides.tsx.
  const sourceNames: Record<ImageSource, string> = {
    unsplash: t("form.sources.unsplash"),
    own: t("form.sources.own"),
    none: t("form.sources.none"),
  };
  const counts = Array.from({ length: MAX_SLIDES - MIN_SLIDES + 1 }, (_, i) => MIN_SLIDES + i);
  const sources = IMAGE_SOURCES.filter((s) => s !== "unsplash" || unsplashConfigured);

  return (
    <>
    {presenting && open && (
      <PresentMode
        deck={open.deck}
        start={Math.min(at, open.deck.slides.length - 1)}
        imageUrlFor={imageUrlFor}
        sourceText={chartSource}
        onClose={(index) => {
          setPresenting(false);
          setAt(index);
          setBox((b) => (b === null ? null : index));
        }}
      />
    )}
    <ToolShell
      ref={composerRef}
      name={tNames("slides")}
      turns={shellTurns}
      working={
        running ? (
          <span className="inline-flex items-center gap-2 text-xs text-muted">
            <ThinkingIndicator size="sm" />
            {editing ? t("edit.applying") : t("form.generating")}
          </span>
        ) : null
      }
      placeholder={
        editing && box !== null && stage && wide
          ? tShell("editor.changeThis")
          : editing && box !== null
          ? tShell("box.placeholder", { name: tShell("box.slide", { n: box + 1 }) })
          : editing
            ? t("edit.placeholder")
            : t("form.shortPlaceholder")
      }
      sending={running}
      attach={chartsFromFile && !editing ? { accept: DATA_ACCEPT, label: t("chart.attach"), onFiles: (files) => void addDataFile(files) } : undefined}
      tray={
        chartsFromFile && !editing && dataFile ? (
          <p
            data-testid="slides-data-chip"
            data-state={dataFile.state}
            className={`mb-2 flex min-h-[44px] max-w-full items-center gap-2 rounded-item bg-panel px-2 py-1 text-xs ${dataFile.state === "failed" ? "text-danger" : "text-foreground"}`}
          >
            <BarChart3 className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block max-w-[16rem] truncate">{dataFile.name}</span>
              <span className="block text-[11px] text-muted" aria-live="polite">
                {dataFile.state === "reading" ? (
                  <span className="inline-flex items-center gap-1">
                    <ThinkingIndicator size="sm" />
                    {t("chart.reading")}
                  </span>
                ) : dataFile.state === "failed" ? (
                  <span className="text-danger">{dataFile.error}</span>
                ) : (
                  t("chart.ready", { rows: dataFile.rows ?? 0 })
                )}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setDataFile(null)}
              aria-label={t("chart.remove", { name: dataFile.name })}
              data-testid="slides-data-remove"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-item text-muted hover:bg-panel-hover hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </p>
        ) : undefined
      }
      holdSend={chartsFromFile && dataFile?.state === "reading"}
      onSend={(text) => void (editing ? change(text) : write(text))}
      onStop={() => stopWork(abortRef.current)}
      initialText={initialDescription}
      onLengthChange={setLength}
      // How many slides and which pictures belong to a new deck. Over an open
      // one the field is the approved single row; they come back with «New deck».
      options={stage && wide && editing ? [] : [
        <span key="count" className="relative">
          <button type="button" onClick={() => setChoosing((v) => (v === "count" ? null : "count"))} aria-expanded={choosing === "count"} data-testid="slides-count" className={OPTION}>
            {t("form.slides", { count: slideCount })}
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          {choosing === "count" && (
            <div role="listbox" aria-label={t("form.slideCount")} className="surface absolute bottom-full start-0 z-10 mb-2 grid w-64 grid-cols-6 gap-1">
              {counts.map((n) => (
                <button
                  key={n}
                  type="button"
                  role="option"
                  aria-selected={n === slideCount}
                  onClick={() => {
                    setSlideCount(n);
                    setChoosing(null);
                  }}
                  className={`min-h-[44px] rounded-item text-sm ${n === slideCount ? "bg-panel-hover text-foreground" : "text-muted hover:text-foreground"}`}
                >
                  {n}
                </button>
              ))}
            </div>
          )}
        </span>,
        <span key="images" className="relative">
          <button type="button" onClick={() => setChoosing((v) => (v === "images" ? null : "images"))} aria-expanded={choosing === "images"} data-testid="slides-images" className={OPTION}>
            <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
            {sourceNames[imageSource]}
          </button>
          {choosing === "images" && (
            <fieldset className="surface absolute bottom-full start-0 z-10 mb-2 w-72 space-y-1">
              <legend className="sr-only">{t("form.imageSource")}</legend>
              {sources.map((s) => (
                <label key={s} className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-foreground">
                  <input type="radio" name="slides-image-source" checked={imageSource === s} onChange={() => setImageSource(s)} />
                  {sourceNames[s]}
                </label>
              ))}
              {imageSource === "own" && (
                <>
                  <input ref={fileInputRef} type="file" accept={ACCEPTED_ATTACHMENT_IMAGE_TYPES.join(",")} multiple hidden onChange={addOwnFiles} />
                  <button type="button" onClick={() => fileInputRef.current?.click()} className={OPTION}>
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("form.addPhotos")} ({t("form.photosSelected", { count: ownFiles.length, max: MAX_OWN_IMAGES })})
                  </button>
                </>
              )}
            </fieldset>
          )}
        </span>,
      ]}
      empty={{
        heading: t("empty.heading"),
        examples: [
          { key: "pitch", label: t("empty.examples.pitch") },
          { key: "quarterly", label: t("empty.examples.quarterly") },
          { key: "training", label: t("empty.examples.training") },
        ],
        below: (
          <div className="flex w-full max-w-md flex-col items-center gap-6">
            {/* Slides count */}
            <div className="flex flex-col items-center gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-widest text-muted">{t("landing.slides")}</span>
              <div className="flex items-center gap-1 rounded-full p-1" style={{ background: "rgb(var(--panel) / 0.6)", border: "1px solid rgb(var(--border) / 0.3)" }}>
                {[5, 8, 10, 15, 20].map((n) => (
                  <button key={n} type="button" onClick={() => setSlideCount(n)} className={`rounded-full px-4 py-2 text-xs font-medium transition-all duration-200 ${slideCount === n ? "bg-foreground text-background" : "text-muted hover:text-foreground"}`}>{n}</button>
                ))}
              </div>
            </div>

            {/* Images */}
            <div className="flex flex-col items-center gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-widest text-muted">{t("landing.images")}</span>
              <div className="flex items-center gap-1 rounded-full p-1" style={{ background: "rgb(var(--panel) / 0.6)", border: "1px solid rgb(var(--border) / 0.3)" }}>
                {(["unsplash", "own", "none"] as const).map((src) => (
                  <button key={src} type="button" onClick={() => setImageSource(src)} className={`rounded-full px-4 py-2 text-xs font-medium transition-all duration-200 ${imageSource === src ? "bg-foreground text-background" : "text-muted hover:text-foreground"}`}>{src === "unsplash" ? t("landing.stock") : src === "own" ? t("landing.ownPhotos") : t("landing.noImages")}</button>
                ))}
              </div>
            </div>

          </div>
        ),
      }}
      history={{
        open: historyOpen,
        onToggle: toggleHistory,
        onNew: () => {
          setOpen(null);
          setPane(null);
          composerRef.current?.focus();
        },
        newLabel: tShell("slides.new"),
        column: (
          <ShellHistoryColumn
            rows={decks.filter((row) => row.deck).map((row) => ({ id: row.id, title: row.title }))}
            activeId={open?.id ?? null}
            onOpen={(id) => {
              const row = decks.find((d) => d.id === id);
              if (!row?.deck) return;
              setOpen({ id: row.id, deck: row.deck });
              setPane("deck");
            }}
            onDelete={removeDeck}
            onNavigate={() => {
              if (typeof window !== "undefined" && window.innerWidth < 768) toggleHistory();
            }}
          />
        ),
      }}
      footer={
        <>
          {editing && box !== null && <ChosenBox label={tShell("box.slide", { n: box + 1 })} onClear={() => setBox(null)} />}
          {!running && length > 0 ? <CostEstimateHint credits={editing ? editEstimate.credits : estimate.credits} /> : null}
        </>
      }
      work={work}
      onCloseWork={() => setPane(null)}
    />
    </>
  );
}
