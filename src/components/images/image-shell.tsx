"use client";

import { useNotAllowed } from "@/components/safety/use-not-allowed";
import { QrMaker } from "@/components/images/qr-maker";
import { PhotoRetouch, type PhotoRetouchHandle } from "@/components/images/photo-retouch";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ChevronDown, Download, Film, Globe, Maximize2, Megaphone, Plus, Trash2, X, Zap } from "lucide-react";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { LargeActionConfirm } from "@/components/credits/cost-estimate";
import { useCredits } from "@/components/credits/credits-context";
import { ToolShell, ACTION, ChosenBox, OPTION, type ShellTurn } from "@/components/shell/tool-shell";
import { ShellHistoryColumn } from "@/components/shell/shell-history-column";
import { PanelGroup, PanelPrice } from "@/components/shell/editor-shell";
import { FieldCost, useEditorShell } from "@/components/shell/editor-shell-context";
import type { ChatComposerHandle } from "@/components/chat/chat-composer";
import { needsLargeActionConfirmation } from "@/lib/billing/credit-formula";
import { DEFAULTS } from "@/lib/billing/pricing-config";
import { HelpTip } from "@/components/ui/help-tip";
import { ALL_TOOLS } from "@/lib/nav/all-tools";
import type { ImagePrices } from "@/lib/images/image-pricing";
import { WorkController, stopWork } from "@/lib/work/client";
import {
  IMAGE_ASPECTS,
  IMAGE_VARIANTS,
  MAX_IMAGE_DESCRIPTION_CHARS,
  MAX_IMAGE_INSTRUCTION_CHARS,
  MAX_SAME_PRODUCT_IMAGES,
  type ImageAspect,
  type ShownImage,
} from "@/lib/images/image-studio";

/**
 * THE IMAGE TOOL (MASTER 16, package 19), behind the switch
 * "image-studio": «παίρνω 4 παραλλαγές, αλλάζω μία με λόγια, και την
 * κατεβάζω στην υψηλότερη ανάλυση».
 *
 * What is said in the field is the description; four pictures open on the
 * right. Pressing one CHOOSES it: the field then changes that picture
 * alone, and under it are its two downloads — the picture as it is, and
 * the largest size, with its price on the button. Every price is on the
 * screen before anything is spent (lib/images/image-pricing.ts, the same
 * numbers the routes hold), and a large one asks once more.
 *
 * Every refusal is a code from the routes, said here in the reader's
 * language. Held by scripts/tests/image-studio.test.mjs.
 *
 * THE WORK PANEL'S THREE COLUMNS (owner, 2026-10-30, Κομμάτι 2 of "16.
 * IMAGE: ΛΕΙΤΟΥΡΓΙΚΟ, ΜΕ ΤΗ ΝΕΑ ΟΘΟΝΗ ΚΑΙ ΤΑ ΝΕΑ ΚΟΥΜΠΙΑ" — the owner's
 * own stop-gate: the screen only, nothing wired further until "εγκρίνω").
 * A tools rail on the left (Product ad, Animate — both chrome only
 * today, no route calls), the existing grid+actions unchanged in the
 * center, and a panel on the right (Same product's up-to-four reference
 * images, Search the web first). Animate's enabled state is read from
 * ALL_TOOLS so it switches on by itself once Video and Editing are
 * ready, with no code change here — the owner's own words for it.
 */
type Turn = { id: string; role: "user" | "tool"; text: string; image?: string };
type Running = "variants" | "edit" | "full" | null;


const ASPECT_CLASS: Record<ImageAspect, string> = {
  "1:1": "aspect-square",
  "4:5": "aspect-[4/5]",
  "16:9": "aspect-video",
  "9:16": "aspect-[9/16]",
};

export function ImageShell({
  initialImages,
  initialOpenId = null,
  prices,
  configured,
  designPrice,
  initialText,
}: {
  initialImages: ShownImage[];
  /** An image to open on arrival — `?record=` from the Library. */
  initialOpenId?: string | null;
  prices: ImagePrices;
  /** Whether the provider's key is set; without it no PHOTO can be made (a design can, `designPrice`). */
  configured: boolean;
  /** The credits two designs are held at (api/images/design); a design needs no image key. */
  designPrice: number;
  /** A quick-job tile's example text, dropped into the field unsent (lib/nav/quick-jobs.ts). */
  initialText?: string;
}) {
  const t = useTranslations("dashboard.images");
  const tSteps = useTranslations("aiSteps");
  const tSoon = useTranslations("dashboard.comingSoon");
  const router = useRouter();
  const { refresh: refreshCredits, credits, isAdmin } = useCredits();
  const tCommon = useTranslations("common");
  const tEstimate = useTranslations("credits.estimate");
  // THE APPROVED EDITOR LAYOUT (the switch "editor-shell",
  // components/shell/editor-shell.tsx, 14-Image.png): the settings move
  // out of the work into the 288px panel, with the price box at its foot,
  // and the full-resolution download becomes the bar's one white button.
  // Off, this screen is what it was.
  const editor = useEditorShell();
  const composerRef = useRef<ChatComposerHandle>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [images, setImages] = useState<ShownImage[]>(initialImages);
  const asked = initialOpenId ? initialImages.find((image) => image.id === initialOpenId) : undefined;
  const [shownId, setShownId] = useState<string | null>(asked?.id ?? null);
  const [open, setOpen] = useState<"image" | "retouch" | "qr" | null>(asked ? "image" : null);
  // A PHOTO RETOUCHED ON THE DEVICE (2026-12-19; components/images/photo-retouch.tsx):
  // free, no key, the photo never uploaded.
  const [retouchFile, setRetouchFile] = useState<File | null>(null);
  const retouchRef = useRef<PhotoRetouchHandle | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [aspect, setAspect] = useState<ImageAspect>(IMAGE_ASPECTS[0]);
  // PHOTO OR DESIGN (2026-12-19): a design — logo, poster, cover,
  // infographic, floor plan — is drawn as SVG and needs no image key, so
  // without one the tool opens on it.
  const [qrText, setQrText] = useState("");
  const [kind, setKind] = useState<"photo" | "design" | "retouch" | "qr">(configured ? "photo" : "design");
  const [choosingAspect, setChoosingAspect] = useState(false);
  const [running, setRunning] = useState<Running>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [confirming, setConfirming] = useState<{ credits: number; go: () => void } | null>(null);

  // SAME PRODUCT + SEARCH THE WEB FIRST — chrome only this round (the
  // owner's stop-gate on Κομμάτι 2): local state, never sent to a route.
  const [sameProductImages, setSameProductImages] = useState<{ id: string; url: string }[]>([]);
  const [searchWebFirst, setSearchWebFirst] = useState(false);
  const sameProductInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // Revoke on unmount only — removing one slot revokes its own URL
    // immediately (removeSameProductImage), this is the whole-list sweep.
    return () => {
      for (const image of sameProductImages) URL.revokeObjectURL(image.url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- unmount only
  }, []);
  function addSameProductImages(files: FileList | null) {
    if (!files) return;
    setSameProductImages((prev) => {
      const room = MAX_SAME_PRODUCT_IMAGES - prev.length;
      const picked = Array.from(files)
        .filter((f) => f.type.startsWith("image/"))
        .slice(0, Math.max(0, room));
      const added = picked.map((f) => ({ id: `${Date.now()}-${f.name}-${prev.length + picked.indexOf(f)}`, url: URL.createObjectURL(f) }));
      return [...prev, ...added];
    });
  }
  function removeSameProductImage(id: string) {
    setSameProductImages((prev) => {
      const gone = prev.find((image) => image.id === id);
      if (gone) URL.revokeObjectURL(gone.url);
      return prev.filter((image) => image.id !== id);
    });
  }

  // ANIMATE TURNS ON BY ITSELF, no code change here, once both are ready
  // (the owner's own words, piece 10) — read from the one registry both
  // tiles already use, never a local flag that could drift from it.
  const animateReady = ALL_TOOLS.find((tool) => tool.name === "video")?.ready === true && ALL_TOOLS.find((tool) => tool.name === "editing")?.ready === true;

  // THE [◧] COLUMN, remembered per device — same key shape as Chat's own
  // (components/chat/chat-workspace.tsx, components/chat/conversation-column.tsx).
  const [historyOpen, setHistoryOpen] = useState(false);
  useEffect(() => {
    try {
      setHistoryOpen(window.localStorage.getItem("ionexa.imageHistoryColumn") === "open");
    } catch {
      // private window or storage off: closed, which is the default
    }
  }, []);
  function toggleHistory() {
    setHistoryOpen((isOpen) => {
      const next = !isOpen;
      try {
        window.localStorage.setItem("ionexa.imageHistoryColumn", next ? "open" : "closed");
      } catch {
        // nothing to persist to; the toggle still works for this visit
      }
      return next;
    });
  }

  // LITERAL KEYS, so the message slicer can see every word this screen uses.
  const aspectLabel: Record<ImageAspect, string> = {
    "1:1": t("aspects.square"),
    "4:5": t("aspects.portrait"),
    "16:9": t("aspects.wide"),
    "9:16": t("aspects.story"),
  };
  const shown = images.find((image) => image.id === shownId) ?? null;
  // THE CHOICE OUTLIVES THE PANE. On a phone the pictures cover the
  // conversation, so choosing one and going back to type is the only way
  // to change it: closing the pane must not forget which one was chosen.
  // It is cleared by its own ✕ (ChosenBox), or by opening another image.
  const editing = shown !== null && chosen !== null;

  function say(role: Turn["role"], text: string, image?: string) {
    setTurns((prev) => [...prev, { id: `${role}${prev.length}`, role, text, image }]);
  }

  /** A route's refusal, in words. */
  const notAllowed = useNotAllowed();
  function refusal(code: string, limit?: number): string {
    switch (code) {
      case "too_short":
        return t("errors.tooShort");
      case "too_long":
        return t("errors.tooLong", { limit: limit ?? 0 });
      case "insufficient_credits":
      case "reserve_failed":
        return t("errors.insufficient");
      case "rate_limited":
      case "bypass_ceiling":
        return t("errors.rateLimited");
      case "not_configured":
        return t("notConfigured");
      case "refused":
        return t("errors.refused");
      case "busy":
        return t("errors.busy");
      case "not_found":
      case "no_such_picture":
        return t("errors.gone");
      case "stopped":
        return tSteps("stopped");
      case "ai_unavailable":
        return t("errors.unavailable");
      default:
        return t("errors.failed");
    }
  }

  /** Large amounts ask once more, as every large action in the app does. */
  function withConfirm(credits: number, go: () => void) {
    if (needsLargeActionConfirmation(credits, DEFAULTS)) setConfirming({ credits, go });
    else go();
  }

  useEffect(() => {
    if (!choosingAspect) return;
    const away = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest("[data-aspect-menu]")) setChoosingAspect(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [choosingAspect]);

  function place(image: ShownImage) {
    setImages((prev) => [image, ...prev.filter((p) => p.id !== image.id)]);
    setShownId(image.id);
    setOpen("image");
  }

  async function call(url: string, body: Record<string, unknown>, kind: Exclude<Running, null>): Promise<Record<string, unknown> | null> {
    setRunning(kind);
    const controller = new WorkController();
    abortRef.current = controller;
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: controller.headers({ "Content-Type": "application/json" }),
        signal: controller.signal,
        body: JSON.stringify(body),
      });
      const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      void refreshCredits();
      if (!response.ok || !data?.ok) {
        say("tool", notAllowed(data) ?? refusal(String(data?.code ?? ""), typeof data?.limit === "number" ? data.limit : undefined));
        return null;
      }
      return data;
    } catch {
      say("tool", controller.signal.aborted ? tSteps("stopped") : t("errors.offline"));
      return null;
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setRunning(null);
    }
  }

  async function makeDesign(description: string) {
    const data = await call("/api/images/design", { description, aspect }, "variants");
    if (!data) return;
    const image = data.image as ShownImage;
    place(image);
    setChosen(null);
    say("tool", t("design.made", { made: Number(data.made ?? 0) }), image.id);
    router.refresh();
  }

  async function make(description: string) {
    const data = await call("/api/images/generate", { description, aspect }, "variants");
    if (!data) return;
    const image = data.image as ShownImage;
    place(image);
    setChosen(null);
    say("tool", t("made", { made: Number(data.made ?? 0), asked: IMAGE_VARIANTS }), image.id);
    router.refresh();
  }

  async function change(instruction: string, image: ShownImage, index: number) {
    const data = await call(`/api/images/${image.id}/edit`, { variant: index, instruction }, "edit");
    if (!data) return;
    place(data.image as ShownImage);
    say("tool", t("changed", { n: index + 1 }), image.id);
  }

  async function full(image: ShownImage, index: number) {
    const data = await call(`/api/images/${image.id}/full`, { variant: index }, "full");
    if (!data || typeof data.url !== "string") return;
    setImages((prev) =>
      prev.map((p) => (p.id === image.id ? { ...p, variants: p.variants.map((v) => (v.index === index ? { ...v, full: true } : v)) } : p))
    );
    say("tool", t("fullReady", { n: index + 1 }));
    // The address saves the file (Content-Disposition), so the page stays.
    window.location.assign(data.url);
  }

  // BARE DELETE, no confirm of its own — the work panel's trash button
  // confirms before calling this, and the [◧] column (ShellHistoryColumn)
  // confirms its own way; neither should ask twice.
  async function removeImage(image: ShownImage) {
    try {
      const response = await fetch(`/api/images/${image.id}`, { method: "DELETE" });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) {
        say("tool", refusal(String(data?.code ?? "")));
        return;
      }
      setImages((prev) => prev.filter((p) => p.id !== image.id));
      if (shownId === image.id) {
        setShownId(null);
        setChosen(null);
        setOpen(null);
      }
      router.refresh();
    } catch {
      say("tool", t("errors.offline"));
    }
  }

  function send(text: string) {
    if (running) return;
    say("user", text);
    if (kind === "qr") {
      // A QR code needs no model: the words are what goes in it (components/images/qr-maker.tsx).
      setQrText(text);
      setOpen("qr");
      say("tool", t("qr.made"));
      return;
    }
    if (kind === "retouch") {
      if (!retouchFile) {
        say("tool", t("retouch.attachFirst"));
        return;
      }
      setOpen("retouch");
      say("tool", retouchRef.current?.applyWords(text) === "done" ? t("retouch.done") : t("retouch.unknown"));
      return;
    }
    // A design's change and a new design need no image key; a photo does.
    const chosenIsDesign = !!(shown && chosen !== null && shown.variants.find((v) => v.index === chosen)?.design);
    if (!configured && !chosenIsDesign && kind === "photo") {
      say("tool", t("notConfigured"));
      return;
    }
    if (editing && shown && chosen !== null && chosenIsDesign) {
      const target = shown;
      const index = chosen;
      withConfirm(Math.ceil(designPrice / 2), () => void change(text.slice(0, MAX_IMAGE_INSTRUCTION_CHARS), target, index));
    } else if (!editing && kind === "design") {
      withConfirm(designPrice, () => void makeDesign(text.slice(0, MAX_IMAGE_DESCRIPTION_CHARS)));
    } else if (editing && shown && chosen !== null) {
      const target = shown;
      const index = chosen;
      withConfirm(prices.edit, () => void change(text.slice(0, MAX_IMAGE_INSTRUCTION_CHARS), target, index));
    } else {
      withConfirm(prices.variants, () => void make(text.slice(0, MAX_IMAGE_DESCRIPTION_CHARS)));
    }
  }

  const shellTurns: ShellTurn[] = turns.map((turn) => {
    const image = turn.image ? images.find((i) => i.id === turn.image) : undefined;
    return image
      ? {
          id: turn.id,
          role: turn.role,
          text: turn.text,
          card: {
            title: image.prompt,
            open: open === "image" && shownId === image.id,
            onOpen: () => {
              setShownId(image.id);
              setChosen(null);
              setOpen("image");
            },
          },
        }
      : { id: turn.id, role: turn.role, text: turn.text };
  });

  const chosenVariant = shown && chosen !== null ? shown.variants.find((v) => v.index === chosen) ?? null : null;
  // THE HERO IMAGE: the chosen variant, or the first one while nothing is
  // chosen yet — the thumbnail strip never shows with nothing large above
  // it (docs/design/approved/14-Image.png).
  const mainVariant = chosenVariant ?? shown?.variants[0] ?? null;

  // SAME PRODUCT AND SEARCH THE WEB FIRST, drawn once: in the work's own
  // right-hand column under the old shell, in the editor layout's panel
  // under the new one.
  const imageSettings = (
    <>
      <div role="group" aria-label={t("design.kind")} data-testid="image-kind">
        <p className="mb-1.5 text-xs font-semibold text-foreground">{t("design.kind")}</p>
        <div className="flex flex-wrap gap-1.5">
          {(["photo", "design", "retouch", "qr"] as const).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              data-testid="image-kind-option"
              data-value={k}
              className={`inline-flex min-h-[44px] items-center rounded-item px-3 text-xs ${kind === k ? "bg-foreground text-background" : "bg-panel text-foreground hover:bg-panel-hover"}`}
            >
              {k === "photo" ? t("design.photo") : k === "design" ? t("design.design") : k === "qr" ? t("qr.kindName") : t("retouch.kind")}
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-[11px] text-muted">
          {kind === "qr" ? t("qr.hint") : kind === "retouch" ? t("retouch.hint") : kind === "design" ? t("design.designHint", { count: designPrice }) : configured ? t("design.photoHint") : t("design.photoNeedsKey")}
        </p>
      </div>
      <div>
        <p className="mb-1.5 text-xs font-semibold text-foreground">
          {t("tools.sameProduct")} <span className="font-normal text-muted">({sameProductImages.length}/{MAX_SAME_PRODUCT_IMAGES})</span>
        </p>
        <div className="grid grid-cols-4 gap-1.5" data-testid="image-same-product">
          {Array.from({ length: MAX_SAME_PRODUCT_IMAGES }).map((_, i) => {
            const ref = sameProductImages[i];
            if (ref) {
              return (
                <div key={ref.id} className="relative aspect-square overflow-hidden rounded-item bg-panel" data-testid="image-same-product-slot">
                  {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL preview, never uploaded anywhere yet */}
                  <img src={ref.url} alt="" className="h-full w-full object-cover" />
                  <button
                    type="button"
                    onClick={() => removeSameProductImage(ref.id)}
                    aria-label={t("tools.removeReference")}
                    className="absolute end-0.5 top-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-background/80 text-foreground"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              );
            }
            return (
              <button
                key={`empty-${i}`}
                type="button"
                onClick={() => sameProductInputRef.current?.click()}
                aria-label={t("tools.addReference")}
                data-testid="image-same-product-slot"
                className="flex aspect-square items-center justify-center rounded-item bg-panel-hover text-muted hover:text-foreground"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            );
          })}
        </div>
        <input
          ref={sameProductInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            addSameProductImages(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={searchWebFirst}
        aria-label={t("tools.searchWeb")}
        onClick={() => setSearchWebFirst((v) => !v)}
        data-testid="image-search-web"
        className="flex w-full items-center justify-between gap-2"
      >
        <span className="flex items-center gap-1.5 text-sm text-foreground">
          <Globe className="h-4 w-4 text-muted" aria-hidden="true" />
          {t("tools.searchWeb")}
        </span>
        <span className={`relative inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors duration-200 ${searchWebFirst ? "bg-foreground" : "bg-panel-hover"}`}>
          <span className={`inline-block h-4 w-4 transform rounded-full transition-transform duration-200 ${searchWebFirst ? "translate-x-[18px] bg-panel" : "translate-x-1 bg-paper"}`} />
        </span>
      </button>
    </>
  );


  const retouchWork =
    open === "retouch" && retouchFile
      ? {
          title: retouchFile.name,
          body: <PhotoRetouch ref={retouchRef} file={retouchFile} onSay={(text) => say("tool", text)} />,
        }
      : null;
  const qrWork = open === "qr" ? { title: t("qr.title"), body: <QrMaker initial={qrText} /> } : null;
  const work = qrWork ?? retouchWork ??
    (open === "image" && shown
      ? {
          title: shown.prompt,
          // The editor layout's bar (ignored by the old shell): how many
          // pictures this is, and the one white button — the chosen
          // picture at full resolution, with its price on it, or its
          // download once it is made.
          status: t("panel.status", { count: shown.variants.length }),
          primary: chosenVariant
            ? chosenVariant.full
              ? {
                  label: chosenVariant.design ? t("design.svgDownload") : t("fullDownload"),
                  icon: <Maximize2 className="h-4 w-4" aria-hidden="true" />,
                  onClick: () => window.location.assign(`/api/images/${shown.id}/download?variant=${chosenVariant.index}&size=full`),
                }
              : {
                  label: `${t("fullMake")} · ${t("panel.credits", { count: prices.full })}`,
                  disabled: running !== null || !configured,
                  busy: running === "full",
                  onClick: () => withConfirm(prices.full, () => void full(shown, chosenVariant.index)),
                }
            : null,
          panel: editor ? (
            <>
              <PanelGroup label={t("aspect")}>
                {IMAGE_ASPECTS.map((a) => (
                  <button key={a} type="button" onClick={() => setAspect(a)} aria-pressed={aspect === a} data-testid="image-panel-aspect" className="editor-pill">
                    {aspectLabel[a]}
                  </button>
                ))}
              </PanelGroup>
              {imageSettings}
              <PanelPrice
                rows={[
                  { label: t("panel.variants", { n: IMAGE_VARIANTS }), value: t("panel.credits", { count: prices.variants }) },
                  { label: t("panel.change"), value: t("panel.credits", { count: prices.edit }) },
                  { label: t("panel.full"), value: t("panel.credits", { count: prices.full }) },
                  {
                    label: t("panel.have"),
                    value: isAdmin ? tCommon("creditsUnlimited") : credits === null ? "…" : t("panel.credits", { count: credits }),
                  },
                ]}
              />
            </>
          ) : undefined,
          actions: (
            <button
              type="button"
              onClick={() => {
                if (window.confirm(t("deleteConfirm"))) void removeImage(shown);
              }}
              aria-label={t("delete")}
              title={t("delete")}
              data-testid="image-delete"
              className={ACTION}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ),
          body: (
            <div className="flex h-full flex-col gap-4 lg:flex-row">
              <div className="flex shrink-0 flex-row gap-1 lg:w-12 lg:flex-col" data-testid="image-tools-rail">
                <button
                  type="button"
                  disabled
                  data-testid="image-tool-product-ad"
                  aria-label={`${t("tools.productAd")} — ${tSoon("badge")}`}
                  title={`${t("tools.productAd")} — ${tSoon("badge")}`}
                  className={`${ACTION} relative opacity-60`}
                >
                  <Megaphone className="h-4 w-4" aria-hidden="true" />
                  <span className="absolute end-1 top-1 h-1.5 w-1.5 rounded-full bg-muted" aria-hidden="true" />
                </button>
                {/* ANIMATE TAKES THE PICTURE TO VIDEO (2026-12-25). It was enabled
                    whenever Video and Editing were ready, with no click handler:
                    a button that looked usable and did nothing. Now it opens
                    Video with the shown picture already among its photos
                    (video-shell.tsx reads ?photo= from this project's storage only). */}
                <button
                  type="button"
                  disabled={!animateReady || !mainVariant}
                  onClick={() => {
                    if (mainVariant) window.location.assign(`/dashboard/video-studio?photo=${encodeURIComponent(mainVariant.url)}`);
                  }}
                  data-testid="image-tool-animate"
                  aria-label={animateReady ? t("tools.animate") : `${t("tools.animate")} — ${tSoon("badge")}`}
                  title={animateReady ? t("tools.animate") : `${t("tools.animate")} — ${tSoon("badge")}`}
                  className={`${ACTION} relative ${animateReady ? "" : "opacity-60"}`}
                >
                  <Film className="h-4 w-4" aria-hidden="true" />
                  {!animateReady && <span className="absolute end-1 top-1 h-1.5 w-1.5 rounded-full bg-muted" aria-hidden="true" />}
                </button>
              </div>

              <div className="min-w-0 flex-1 space-y-3">
                {shown.variants.length < IMAGE_VARIANTS && <p className="text-xs text-muted">{t("made", { made: shown.variants.length, asked: IMAGE_VARIANTS })}</p>}
                {/* ONE LARGE PREVIEW ABOVE A THUMBNAIL STRIP (docs/design/
                    approved/14-Image.png; docs/QUEUE.md ED2, 2026-11-09),
                    replacing the plain 2x2 grid. The strip IS `image-grid`
                    still — same 4 `<img>`s inside the same `image-variant`
                    buttons, so every prodtest that waits on
                    `[data-testid="image-grid"] img` or presses
                    `image-variant` (image-studio.prodtest.mjs,
                    image-studio-edges.prodtest.mjs,
                    editor-shell.prodtest.mjs) reads exactly what it did
                    before; only the layout around it changed. The hero is
                    additional, not a replacement for anything a test reads. */}
                {mainVariant && (
                  <div data-testid="image-hero" className={`relative mx-auto w-full max-w-md overflow-hidden rounded-item bg-panel ring-2 ring-foreground ${ASPECT_CLASS[shown.aspect]}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- a short signed address to a private bucket; next/image would proxy and cache it */}
                    <img src={mainVariant.url} alt={t("picture", { n: mainVariant.index + 1 })} className="h-full w-full object-cover" />
                  </div>
                )}
                <ul data-testid="image-grid" className="mx-auto grid max-w-md grid-cols-4 gap-2">
                  {shown.variants.map((variant) => (
                    <li key={`${variant.index}-${variant.url}`}>
                      <button
                        type="button"
                        onClick={() => setChosen((current) => (current === variant.index ? null : variant.index))}
                        aria-pressed={chosen === variant.index}
                        aria-label={t("picture", { n: variant.index + 1 })}
                        data-testid="image-variant"
                        className={`relative block aspect-square w-full overflow-hidden rounded-item bg-panel ${chosen === variant.index ? "ring-2 ring-foreground" : "opacity-80 hover:opacity-100"}`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element -- a short signed address to a private bucket; next/image would proxy and cache it */}
                        <img src={variant.url} alt={t("picture", { n: variant.index + 1 })} className="h-full w-full object-cover" />
                      </button>
                    </li>
                  ))}
                </ul>
                {chosenVariant ? (
                  <div data-testid="image-chosen" className="flex flex-wrap items-center gap-2">
                    <a
                      href={`/api/images/${shown.id}/download?variant=${chosenVariant.index}`}
                      data-testid="image-download"
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-item bg-panel px-3 text-xs text-foreground hover:bg-panel-hover"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      {t("download")}
                    </a>
                    {chosenVariant.full ? (
                      <a
                        href={`/api/images/${shown.id}/download?variant=${chosenVariant.index}&size=full`}
                        data-testid="image-full"
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-item bg-panel px-3 text-xs text-foreground hover:bg-panel-hover"
                      >
                        <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                        {chosenVariant.design ? t("design.svgDownload") : t("fullDownload")}
                      </a>
                    ) : (
                      <button
                        type="button"
                        disabled={running !== null || !configured}
                        onClick={() => withConfirm(prices.full, () => void full(shown, chosenVariant.index))}
                        data-testid="image-full"
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-item bg-panel px-3 text-xs text-foreground hover:bg-panel-hover disabled:opacity-60"
                      >
                        {running === "full" ? <ThinkingIndicator size="sm" /> : <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />}
                        {t("fullMake")}
                        <span className="inline-flex items-center gap-0.5 text-[11px] text-muted">
                          <Zap className="h-3 w-3" aria-hidden="true" />
                          {t("price", { count: prices.full })}
                        </span>
                      </button>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-muted">{t("choose")}</p>
                )}
              </div>

              {!editor && (
                <div className="shrink-0 space-y-4 lg:w-56" data-testid="image-settings-panel">
                  {imageSettings}
                </div>
              )}
            </div>
          ),
        }
      : null);

  const working =
    running === "variants" ? t("working.variants") : running === "edit" ? t("working.edit", { n: (chosen ?? 0) + 1 }) : running === "full" ? t("working.full") : null;

  return (
    <>
      <ToolShell
        ref={composerRef}
        name={t("name")}
        help={<HelpTip helpKey="help.images" />}
        initialText={initialText}
        turns={shellTurns}
        working={
          working ? (
            <span className="inline-flex items-center gap-2 text-xs text-muted">
              <ThinkingIndicator size="sm" />
              {working}
            </span>
          ) : null
        }
        placeholder={kind === "qr" ? t("qr.placeholder") : kind === "retouch" ? t("retouch.placeholder") : editing && chosen !== null ? t("placeholderEdit", { n: chosen + 1 }) : t("placeholder")}
        sending={running !== null}
        onSend={send}
        onStop={() => stopWork(abortRef.current)}
        attach={
          kind === "retouch"
            ? {
                accept: "image/png,image/jpeg,image/webp",
                label: t("retouch.attach"),
                onFiles: (files) => {
                  const file = files[0];
                  if (!file) return;
                  setRetouchFile(file);
                  setOpen("retouch");
                  say("user", file.name);
                  say("tool", t("retouch.loaded"));
                },
              }
            : undefined
        }
        options={[
          // Shown from the empty screen on (2026-12-26): it was hidden until a
          // first picture existed, so nobody could ask for a wide one first.
          // editor-shell.prodtest.mjs places it in the field's bottom row.
          <span key="aspect" className="relative" data-aspect-menu="">
            <button type="button" onClick={() => setChoosingAspect((v) => !v)} aria-expanded={choosingAspect} data-testid="image-aspect" className={OPTION}>
              {aspectLabel[aspect]}
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            {choosingAspect && (
              <>
                {/* Closed by a press outside — the effect on choosingAspect. A
                    full-screen overlay was here, and with the options drawn
                    twice (computer row and phone row) one copy's overlay lay
                    over the other's menu: the shapes could not be chosen. */}
                <fieldset className="surface absolute bottom-full start-0 z-10 mb-2 w-56 space-y-1">
                  <legend className="sr-only">{t("aspect")}</legend>
                  {IMAGE_ASPECTS.map((a) => (
                    <label key={a} className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-foreground">
                      <input
                        type="radio"
                        name="image-aspect"
                        checked={aspect === a}
                        onChange={() => {
                          setAspect(a);
                          setChoosingAspect(false);
                        }}
                      />
                      <span className="flex-1">{aspectLabel[a]}</span>
                    </label>
                  ))}
                </fieldset>
              </>
            )}
          </span>,
        ]}
        footer={
          <>
            {editing && chosen !== null && <ChosenBox label={t("chosen", { n: chosen + 1 })} onClear={() => setChosen(null)} />}
            {turns.length === 0 && !editing && <p className="mt-1.5 text-[11px] text-muted">{t("help")}</p>}
            {kind === "retouch" ? (
              <p data-testid="image-retouch-free" className="mt-1.5 text-[11px] text-muted">
                {t("retouch.free")}
              </p>
            ) : kind === "design" && !editing ? (
              <FieldCost text={tEstimate("approx", { count: designPrice })}>
                <p data-testid="image-price" className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted">
                  <Zap className="h-3 w-3 text-foreground/70" aria-hidden="true" />
                  {t("design.designHint", { count: designPrice })}
                </p>
              </FieldCost>
            ) : configured ? (
              <FieldCost text={tEstimate("approx", { count: editing ? prices.edit : prices.variants })}>
                <p data-testid="image-price" className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted">
                  <Zap className="h-3 w-3 text-foreground/70" aria-hidden="true" />
                  {editing ? t("priceEdit", { count: prices.edit }) : t("priceVariants", { count: prices.variants, n: IMAGE_VARIANTS })}
                </p>
              </FieldCost>
            ) : (
              <p data-testid="image-not-configured" className="mt-1.5 text-[11px] text-warning">
                {t("notConfigured")}
              </p>
            )}
          </>
        }
        empty={{
          heading: t("empty.heading"),
          examples: [
            { key: "logo", label: t("empty.examples.logo") },
            { key: "poster", label: t("empty.examples.poster") },
            { key: "avatar", label: t("empty.examples.avatar") },
          ],
          extra: (
            <div className="flex w-full max-w-md flex-col items-center gap-6">
              {/* Preview area — changes shape with aspect, premium frame */}
              <div
                className={`relative w-full max-w-[150px] overflow-hidden sm:max-w-[200px] ${ASPECT_CLASS[aspect]}`}
                style={{ background: "rgb(var(--panel) / 0.6)", borderRadius: "var(--radius-card)", border: "1px solid rgb(var(--border) / 0.5)" }}
              >
                <div className="flex h-full flex-col items-center justify-center gap-2">
                  <svg width="48" height="48" viewBox="0 0 48 48" fill="none" aria-hidden="true" className="text-foreground/20">
                    <rect x="6" y="10" width="36" height="28" rx="4" stroke="currentColor" strokeWidth="1.5" />
                    <circle cx="18" cy="22" r="4" stroke="currentColor" strokeWidth="1.5" />
                    <path d="M6 33 l10-7 6 4 11-11 9 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <span className="text-[10px] text-muted">{aspectLabel[aspect]}</span>
                </div>
              </div>

              {/* Shape — aspect ratio */}
              <div className="flex flex-col items-center gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-widest text-muted">{t("aspect")}</span>
                <div className="flex flex-wrap items-center justify-center gap-1.5">
                  {IMAGE_ASPECTS.map((a) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => setAspect(a)}
                      className={`min-h-[44px] rounded-full px-4 text-xs font-medium transition-all duration-200 ${aspect === a ? "bg-foreground text-background" : "bg-panel text-muted hover:text-foreground"}`}
                    >
                      {aspectLabel[a]}
                    </button>
                  ))}
                </div>
              </div>

              {/* WHAT TO MAKE (2026-12-19): the three kinds, on the landing
                  too — before, the chooser was only inside an open picture,
                  and two pills here («Quality», «Style») changed nothing. */}
              <div className="flex flex-col items-center gap-2" data-testid="image-kind-landing">
                <span className="text-[10px] font-semibold uppercase tracking-widest text-muted">{t("design.kind")}</span>
                <div className="flex flex-wrap items-center justify-center gap-1.5">
                  {(["photo", "design", "retouch", "qr"] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={kind === k}
                      onClick={() => setKind(k)}
                      className={`min-h-[44px] rounded-full px-4 text-xs font-medium transition-all duration-200 ${kind === k ? "bg-foreground text-background" : "bg-panel text-muted hover:text-foreground"}`}
                    >
                      {k === "photo" ? t("design.photo") : k === "design" ? t("design.design") : k === "qr" ? t("qr.kindName") : t("retouch.kind")}
                    </button>
                  ))}
                </div>
                {kind === "retouch" || kind === "qr" ? <p className="max-w-xs text-center text-[11px] text-muted">{kind === "qr" ? t("qr.hint") : t("retouch.hint")}</p> : null}
              </div>
            </div>
          ),
        }}
        history={{
          open: historyOpen,
          onToggle: toggleHistory,
          onNew: () => {
            setTurns([]);
            setShownId(null);
            setChosen(null);
            setOpen(null);
          },
          newLabel: t("new"),
          column: (
            <ShellHistoryColumn
              rows={images.map((image) => ({ id: image.id, title: image.prompt }))}
              activeId={open === "image" ? shownId : null}
              onOpen={(id) => {
                setShownId(id);
                setChosen(null);
                setOpen("image");
              }}
              onDelete={async (id) => {
                const image = images.find((i) => i.id === id);
                if (image) await removeImage(image);
              }}
              onNavigate={() => {
                if (typeof window !== "undefined" && window.innerWidth < 768) toggleHistory();
              }}
            />
          ),
        }}
        work={work}
        onCloseWork={() => setOpen(null)}
      />
      {confirming && (
        <LargeActionConfirm
          credits={confirming.credits}
          onConfirm={() => {
            const go = confirming.go;
            setConfirming(null);
            go();
          }}
          onCancel={() => setConfirming(null)}
        />
      )}
    </>
  );
}
