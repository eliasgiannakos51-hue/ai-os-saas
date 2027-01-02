"use client";

import { useNotAllowed } from "@/components/safety/use-not-allowed";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { carry } from "@/lib/origin/carry";
import { useTranslations } from "next-intl";
import { ArrowDownToLine, Brush, ChevronDown, Droplet, Film, ImagePlus, Layers, Maximize2, Megaphone, Plus, SquareArrowOutUpRight, Trash2, Type, X } from "lucide-react";
import type { ChatComposerHandle } from "@/components/chat/chat-composer";
import { LargeActionConfirm } from "@/components/credits/cost-estimate";
import { useCredits } from "@/components/credits/credits-context";
import { PhotoRetouch, type PhotoRetouchHandle } from "@/components/images/photo-retouch";
import { PictureView, withLayers, type PictureViewHandle } from "@/components/images/picture-view";
import { loadPicture } from "@/lib/images/load-picture";
import { QrMaker } from "@/components/images/qr-maker";
import { ClientLinkMenu } from "@/components/client-link/client-link-menu";
import { PanelGroup, PanelPrice } from "@/components/shell/editor-shell";
import { FieldCost, useEditorShell } from "@/components/shell/editor-shell-context";
import { MoreMenu } from "@/components/shell/more-menu";
import { ShellHistoryColumn } from "@/components/shell/shell-history-column";
import { ChosenBox, OPTION, ToolShell, type ShellTurn } from "@/components/shell/tool-shell";
import { useToast } from "@/components/toast/toast-context";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { needsLargeActionConfirmation } from "@/lib/billing/credit-formula";
import { DEFAULTS } from "@/lib/billing/pricing-config";
import { MAX_IMAGE_DESCRIPTION_CHARS, MAX_IMAGE_INSTRUCTION_CHARS, MAX_SAME_PRODUCT_IMAGES, STAGE_ASPECTS, imageFilename, rowAspect, type ShownImage, type StageAspect } from "@/lib/images/image-studio";
import { LAYER_COLOURS, MAX_LAYERS, MAX_LAYER_TEXT, type Layer, type TextLayer } from "@/lib/images/layers";
import { PICTURE_COUNTS, PICTURE_QUALITIES, PICTURE_SIZES, PICTURE_STYLES, type PictureCount, type PicturePrices, type PictureQuality, type PictureSize, type PictureStyle } from "@/lib/images/picture-models";
import { ALL_TOOLS } from "@/lib/nav/all-tools";
import { useFormatRelativeTime } from "@/lib/use-relative-time";
import { WorkController, stopWork } from "@/lib/work/client";

/**
 * IMAGE ON THE APPROVED SCREEN (docs/design/approved/14-Image.png, M14-Image.png), behind
 * the switch "image-stage": one large picture with its variations under it, what can be
 * done to it on its left, and how the next ones are made, with every price, on the right.
 * On a phone the variations are four squares, and the picture is large when a tool needs it.
 *
 * The field says what the next press does: nothing chosen, new pictures; a variation
 * chosen, that one changed; a tool open, what that tool asks for. A design drawn as a
 * vector, a photo edited on the device and a QR code are the tool's other kinds, as before
 * (components/images/image-shell.tsx).
 */
type Kind = "photo" | "design" | "retouch" | "qr";
type Tool = "area" | "background" | "upscale" | "text" | "brand" | "ad";
type Variant = ShownImage["variants"][number];
type Busy = { what: "make" | "change" | "final"; n?: number } | null;
type Brand = { name: string | null; colours: { said: string; hex: string | null }[]; logo: string | null };

const RATIO: Record<StageAspect, string> = { "1:1": "1 / 1", "4:5": "4 / 5", "9:16": "9 / 16", "16:9": "16 / 9", "3:2": "3 / 2" };
const SIDE = 1536;

/** A picture of the person's own, small enough to send: the server makes its own check of it. */
async function small(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadPicture(url);
    const k = Math.min(1, SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.86);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function ImageStage({ initialImages, initialOpenId = null, prices, designPrice, initialText, client = false }: { initialImages: ShownImage[]; initialOpenId?: string | null; prices: PicturePrices; designPrice: number; initialText?: string; /** «Στον πελάτη» is open to them (the switch "client-link"). */ client?: boolean }) {
  const t = useTranslations("dashboard.images.stage");
  const tOld = useTranslations("dashboard.images");
  const tSteps = useTranslations("aiSteps");
  const tCommon = useTranslations("common");
  const tShell = useTranslations("dashboard.toolShell");
  const tEstimate = useTranslations("credits.estimate");
  const router = useRouter();
  const editor = useEditorShell();
  const { addToast } = useToast();
  const { refresh: refreshCredits, credits, isAdmin } = useCredits();
  const relative = useFormatRelativeTime();
  const composer = useRef<ChatComposerHandle>(null);
  const view = useRef<PictureViewHandle>(null);
  const abort = useRef<AbortController | null>(null);
  const retouch = useRef<PhotoRetouchHandle>(null);
  const picker = useRef<HTMLInputElement>(null);
  const logoPicker = useRef<HTMLInputElement>(null);

  const ready = PICTURE_QUALITIES.some((q) => prices.make[q] !== null);
  const asked = initialOpenId ? initialImages.find((i) => i.id === initialOpenId) : undefined;
  const [images, setImages] = useState(initialImages);
  const [shownId, setShownId] = useState<string | null>(asked?.id ?? null);
  const [chosen, setChosen] = useState<number | null>(asked ? (asked.variants[0]?.index ?? null) : null);
  const [kind, setKind] = useState<Kind>(ready ? "photo" : "design");
  const [file, setFile] = useState<File | null>(null);
  const [qr, setQr] = useState("");
  const [tool, setTool] = useState<Tool | null>(null);
  const [brush, setBrush] = useState(0.08);
  const [quality, setQuality] = useState<PictureQuality>("draft");
  const [size, setSize] = useState<PictureSize>("4K");
  const [aspect, setAspect] = useState<StageAspect>("1:1");
  const [count, setCount] = useState<PictureCount>(4);
  const [style, setStyle] = useState<PictureStyle>("realistic");
  const [web, setWeb] = useState(false);
  const [references, setReferences] = useState<string[]>([]);
  const [brand, setBrand] = useState<Brand | null>(null);
  const [brandOn, setBrandOn] = useState(false);
  const [logo, setLogo] = useState<HTMLImageElement | null>(null);
  const [layer, setLayer] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [turns, setTurns] = useState<{ role: "user" | "tool"; text: string; image?: string }[]>([]);
  const [confirming, setConfirming] = useState<{ credits: number; go: () => void } | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [more, setMore] = useState(false);
  const say = (role: "user" | "tool", text: string, image?: string) => setTurns((prev) => [...prev, { role, text, image }]);

  const shown = images.find((i) => i.id === shownId) ?? null;
  const variant = shown && chosen !== null ? (shown.variants.find((v) => v.index === chosen) ?? null) : null;
  const main: Variant | null = variant ?? shown?.variants[0] ?? null;
  const design = main?.design === true;
  const layers = main?.layers ?? [];
  const picked = layers.find((l) => l.id === layer) ?? null;
  const ratioOf = (image: ShownImage, v: Variant) => RATIO[v.aspect ?? image.aspect];
  const animateReady = ["video", "editing"].every((name) => ALL_TOOLS.find((x) => x.name === name)?.ready === true);

  const qualityNames: Record<PictureQuality, string> = { draft: t("quality.draft"), normal: t("quality.normal"), high: t("quality.high"), max: t("quality.max") };
  const kindNames: Record<Kind, string> = { photo: tOld("design.photo"), design: tOld("design.design"), retouch: tOld("retouch.kind"), qr: tOld("qr.kindName") };
  const creditsText = (n: number | null) => (n === null ? t("notHere") : tOld("panel.credits", { count: n }));
  const makePrice = (web ? prices.makeWeb : prices.make)[quality]?.[count] ?? null;
  const changePrice = prices.make[quality]?.[1] ?? null;
  const finalPrice = prices.final[size];

  // -- the brand kit --
  useEffect(() => {
    let live = true;
    fetch("/api/images/brand")
      .then((r) => r.json())
      .then((d) => { if (live && d?.ok) setBrand({ name: d.name ?? null, colours: Array.isArray(d.colours) ? d.colours : [], logo: d.logo ?? null }); })
      .catch(() => {});
    return () => { live = false; };
  }, []);
  const logoUrl = brand?.logo ?? null;
  useEffect(() => {
    let live = true;
    if (!logoUrl) { setLogo(null); return; }
    void loadPicture(logoUrl).then((img) => { if (live) setLogo(img); }, () => {});
    return () => { live = false; };
  }, [logoUrl]);

  const notAllowed = useNotAllowed();
  function refusal(code: string, limit?: number): string {
    switch (code) {
      case "too_short": return tOld("errors.tooShort");
      case "too_long": return tOld("errors.tooLong", { limit: limit ?? 0 });
      case "insufficient_credits": return tOld("errors.insufficient");
      case "rate_limited":
      case "bypass_ceiling": return tOld("errors.rateLimited");
      case "not_configured": return tOld("notConfigured");
      case "refused": return tOld("errors.refused");
      case "busy": return tOld("errors.busy");
      case "not_found":
      case "no_such_picture": return tOld("errors.gone");
      case "stopped": return tSteps("stopped");
      case "ai_unavailable": return tOld("errors.unavailable");
      case "nothing_painted": return t("paintFirst");
      case "unreadable_picture": return tOld("retouch.unreadable");
      default: return tOld("errors.failed");
    }
  }
  function withConfirm(price: number, go: () => void) {
    if (needsLargeActionConfirmation(price, DEFAULTS)) setConfirming({ credits: price, go });
    else go();
  }
  async function call(url: string, body: Record<string, unknown>, now: NonNullable<Busy>): Promise<Record<string, unknown> | null> {
    setBusy(now);
    const controller = new WorkController();
    abort.current = controller;
    try {
      const response = await fetch(url, { method: "POST", headers: controller.headers({ "Content-Type": "application/json" }), signal: controller.signal, body: JSON.stringify(body) });
      const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      void refreshCredits();
      if (response.ok && data?.ok) return data;
      say("tool", notAllowed(data) ?? refusal(String(data?.code ?? ""), typeof data?.limit === "number" ? data.limit : undefined));
      return null;
    } catch {
      say("tool", controller.signal.aborted ? tSteps("stopped") : tOld("errors.offline"));
      return null;
    } finally {
      if (abort.current === controller) abort.current = null;
      setBusy(null);
    }
  }
  function place(image: ShownImage) {
    setImages((prev) => [image, ...prev.filter((p) => p.id !== image.id)]);
    setShownId(image.id);
  }

  // -- making --
  async function make(description: string, ad: { id: string; variant: number } | null) {
    // An advertisement's words are the person's, set on top of it: the model draws none.
    const title: TextLayer[] = ad ? [{ id: "title", kind: "text", text: description.slice(0, MAX_LAYER_TEXT), x: 0.5, y: 0.14, size: 0.07, color: LAYER_COLOURS[0], bold: true, plate: false }] : [];
    const data = await call("/api/images/pictures", { description: ad && shown ? `${shown.prompt}\n\n${description}` : description, aspect, quality, count, style, web, references, brand: brandOn, ...(ad ? { ad: true, from: ad, layers: title } : {}) }, { what: "make" });
    if (!data) return;
    const image = data.image as ShownImage;
    place(image);
    setChosen(image.variants[0]?.index ?? null);
    setTool(null);
    say("tool", tOld("made", { made: Number(data.made ?? 0), asked: count }), image.id);
    router.refresh();
  }
  async function makeDesign(description: string) {
    const data = await call("/api/images/design", { description, aspect: rowAspect(aspect) }, { what: "make" });
    if (!data) return;
    const image = data.image as ShownImage;
    place(image);
    setChosen(image.variants[0]?.index ?? null);
    say("tool", tOld("design.made", { made: Number(data.made ?? 0) }), image.id);
    router.refresh();
  }
  async function change(what: "words" | "area" | "background" | "cutout", instruction: string, one: Variant | null = main): Promise<boolean> {
    if (!shown || !one) return false;
    const mask = what === "area" ? (view.current?.mask() ?? null) : null;
    if (what === "area" && !mask) { addToast(t("paintFirst"), "error"); return false; }
    if (instruction) say("user", instruction);
    const n = one.index + 1;
    const data = design
      ? await call(`/api/images/${shown.id}/edit`, { variant: one.index, instruction }, { what: "change", n })
      : await call(`/api/images/${shown.id}/change`, { variant: one.index, what, instruction, quality, ...(mask ? { mask } : {}) }, { what: "change", n });
    if (!data) return false;
    place(data.image as ShownImage);
    setChosen(one.index);
    view.current?.clear();
    say("tool", what === "cutout" ? t("cutDone", { n }) : what === "area" ? t("areaDone", { n }) : tOld("changed", { n }), shown.id);
    return true;
  }
  async function larger(what: "final" | "upscale", at: PictureSize) {
    if (!shown || !main) return;
    const data = await call(`/api/images/${shown.id}/change`, { variant: main.index, what, size: at }, { what: "final", n: main.index + 1 });
    if (!data) return;
    setSize(at);
    if (data.image) place(data.image as ShownImage);
    say("tool", t("finalReady", { n: main.index + 1, size: at }), shown.id);
    await download(shown.id, main, true, at);
  }
  /** The file itself: with its words and logo in it when it has any, put together here. */
  async function download(id: string, v: Variant, full: boolean, at?: PictureSize) {
    const address = `/api/images/${id}/download?variant=${v.index}${full ? "&size=full" : ""}`;
    if (!v.layers?.length || v.design) { window.location.assign(address); return; }
    try {
      const png = v.url.includes(".png");
      // What is drawn on is fetched as the picture on the screen is: the address the route gives.
      const source = full ? await fetch(`${address}&as=json`).then((r) => r.json()).then((d) => String(d.url)) : v.url;
      const blob = await withLayers(source, v.layers, logo, png);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = imageFilename(shown?.prompt ?? "image", v.index, full, blob.type).replace(/(\.\w+)$/, at ? `-${at}$1` : "$1");
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch {
      addToast(tOld("errors.failed"), "error");
    }
  }

  // -- words, a logo, an earlier picture: kept, and free --
  const keeping = useRef<Promise<void>>(Promise.resolve());
  function patch(body: Record<string, unknown>, then?: (image: ShownImage) => void) {
    if (!shown) return;
    const id = shown.id;
    keeping.current = keeping.current.then(async () => {
      const res = await fetch(`/api/images/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
      const data = await res?.json().catch(() => null);
      if (!res?.ok || !data?.ok) return addToast(data?.code === "busy" ? tOld("errors.busy") : t("notSaved"), "error");
      then?.(data.image as ShownImage);
    });
  }
  function setLayers(next: Layer[]) {
    if (!shown || !main) return;
    const at = main.index;
    setImages((prev) => prev.map((i) => (i.id === shown.id ? { ...i, variants: i.variants.map((v) => (v.index === at ? { ...v, layers: next } : v)) } : i)));
    patch({ variant: at, layers: next });
  }
  const editLayer = (id: string, more: Partial<TextLayer>) => setLayers(layers.map((l) => (l.id === id ? ({ ...l, ...more } as Layer) : l)));
  function addLayer(l: Layer) {
    if (layers.length >= MAX_LAYERS) return addToast(t("tooManyLayers"), "error");
    setLayers([...layers, l]);
    setLayer(l.id);
  }
  const fresh = () => `l${Date.now().toString(36)}`;

  async function removeImage(id: string) {
    const res = await fetch(`/api/images/${id}`, { method: "DELETE" }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (!res?.ok || !data?.ok) return addToast(refusal(String(data?.code ?? "")), "error");
    setImages((prev) => prev.filter((i) => i.id !== id));
    if (shownId === id) close();
  }
  function close() {
    setShownId(null);
    setChosen(null);
    setTool(null);
    setLayer(null);
    setFile(null);
    setQr("");
  }

  async function addReferences(files: readonly File[]) {
    const room = MAX_SAME_PRODUCT_IMAGES - references.length;
    const list = await Promise.all(files.filter((f) => f.type.startsWith("image/")).slice(0, room).map((f) => small(f).catch(() => null)));
    const good = list.filter((x): x is string => x !== null);
    if (good.length < Math.min(files.length, room)) addToast(tOld("retouch.unreadable"), "error");
    setReferences((prev) => [...prev, ...good].slice(0, MAX_SAME_PRODUCT_IMAGES));
  }
  async function keepLogo(f: File | undefined) {
    if (!f) return;
    try {
      const url = URL.createObjectURL(f);
      const img = await loadPicture(url);
      const canvas = document.createElement("canvas");
      const k = Math.min(1, 1200 / Math.max(img.naturalWidth || 1200, img.naturalHeight || 1200));
      canvas.width = Math.max(1, Math.round((img.naturalWidth || 1200) * k));
      canvas.height = Math.max(1, Math.round((img.naturalHeight || 1200) * k));
      canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      const res = await fetch("/api/images/brand", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ logo: canvas.toDataURL("image/png") }) });
      const data = await res.json();
      if (!data?.ok) throw new Error("logo");
      setBrand((b) => ({ name: b?.name ?? null, colours: b?.colours ?? [], logo: data.logo }));
      if (main && !design) addLayer({ id: fresh(), kind: "logo", x: 0.85, y: 0.9, size: 0.2 });
    } catch {
      addToast(tOld("retouch.unreadable"), "error");
    }
  }

  function send(text: string) {
    if (busy) return;
    if (!shown || !main) {
      say("user", text);
      if (kind === "qr") { setQr(text); say("tool", tOld("qr.made")); return; }
      if (kind === "retouch") {
        if (!file) return say("tool", tOld("retouch.attachFirst"));
        return say("tool", retouch.current?.applyWords(text) === "done" ? tOld("retouch.done") : tOld("retouch.unknown"));
      }
      if (kind === "design") return withConfirm(designPrice, () => void makeDesign(text.slice(0, MAX_IMAGE_DESCRIPTION_CHARS)));
      if (makePrice === null) return say("tool", tOld("notConfigured"));
      return withConfirm(makePrice, () => void make(text.slice(0, MAX_IMAGE_DESCRIPTION_CHARS), null));
    }
    if (tool === "text") return addLayer({ id: fresh(), kind: "text", text: text.slice(0, MAX_LAYER_TEXT), x: 0.5, y: layers.length === 0 ? 0.14 : 0.5, size: 0.07, color: LAYER_COLOURS[0], bold: true, plate: false });
    const instruction = text.slice(0, MAX_IMAGE_INSTRUCTION_CHARS);
    if (design && variant) return withConfirm(Math.ceil(designPrice / 2), () => void change("words", instruction));
    if (tool === "ad") { if (makePrice === null) return say("tool", tOld("notConfigured")); say("user", text); return withConfirm(makePrice, () => void make(text.slice(0, 600), { id: shown.id, variant: main.index })); }
    if (variant) {
      if (changePrice === null) return say("tool", tOld("notConfigured"));
      return withConfirm(changePrice, () => void change(tool === "area" ? "area" : tool === "background" ? "background" : "words", instruction));
    }
    say("user", text);
    if (makePrice === null) return say("tool", tOld("notConfigured"));
    withConfirm(makePrice, () => void make(text.slice(0, MAX_IMAGE_DESCRIPTION_CHARS), null));
  }

  // -- what stands on the right --
  const pill = (on: boolean, label: ReactNode, press: () => void, testId: string, value: string, more: { disabled?: boolean; name?: string } = {}) => (
    <button key={value} type="button" aria-pressed={on} aria-label={more.name} disabled={busy !== null || more.disabled} onClick={press} data-testid={testId} data-value={value} className="editor-pill disabled:opacity-40">{label}</button>
  );
  const settings = (
    <>
      <PanelGroup label={t("quality.title")}>{PICTURE_QUALITIES.map((q) => pill(quality === q, qualityNames[q], () => setQuality(q), "image-quality", q, { disabled: (web ? prices.makeWeb : prices.make)[q] === null }))}</PanelGroup>
      <PanelGroup label={t("size")} hint={t("sizeNote")}>{PICTURE_SIZES.map((s) => pill(size === s, s, () => setSize(s), "image-size", s, { disabled: prices.final[s] === null }))}</PanelGroup>
      <PanelGroup label={t("ratio")}>{STAGE_ASPECTS.map((a) => pill(aspect === a, a, () => setAspect(a), "image-ratio", a))}</PanelGroup>
      <PanelGroup label={t("variations")}>{PICTURE_COUNTS.map((n) => pill(count === n, String(n), () => setCount(n), "image-count", String(n)))}</PanelGroup>
      <PanelGroup label={t("style.title")}>{PICTURE_STYLES.map((s) => pill(style === s, s === "ai" ? t("style.ai") : t("style.realistic"), () => setStyle(s), "image-style", s))}</PanelGroup>
      <PanelGroup label={`${tOld("tools.sameProduct")} ${references.length}/${MAX_SAME_PRODUCT_IMAGES}`} hint={t("sameNote")}>
        {references.map((r, i) => (
          <span key={r.slice(-40)} className="relative h-12 w-12 overflow-hidden rounded-item bg-panel" data-testid="image-reference">
            {/* eslint-disable-next-line @next/next/no-img-element -- the person's own picture, held in this page */}
            <img src={r} alt="" className="h-full w-full object-cover" />
            <button type="button" aria-label={tOld("tools.removeReference")} onClick={() => setReferences((prev) => prev.filter((_, n) => n !== i))} className="absolute inset-0 flex items-center justify-center bg-background/50 text-foreground opacity-0 hover:opacity-100 focus-visible:opacity-100 max-lg:opacity-100"><X className="h-4 w-4" aria-hidden="true" /></button>
          </span>
        ))}
        {references.length < MAX_SAME_PRODUCT_IMAGES && <button type="button" aria-label={tOld("tools.addReference")} disabled={busy !== null} onClick={() => picker.current?.click()} data-testid="image-add-reference" className="editor-pill h-12 w-12 justify-center"><Plus className="h-4 w-4" aria-hidden="true" /></button>}
      </PanelGroup>
      <label className="flex min-h-[44px] items-center justify-between gap-3 text-[13px] text-body">
        {tOld("tools.searchWeb")}
        <input type="checkbox" role="switch" checked={web} disabled={busy !== null || PICTURE_QUALITIES.every((q) => prices.makeWeb[q] === null)} onChange={(e) => { setWeb(e.target.checked); if (e.target.checked && prices.makeWeb[quality] === null) setQuality(PICTURE_QUALITIES.find((q) => prices.makeWeb[q] !== null) ?? quality); }} data-testid="image-web" className="editor-switch-input" />
      </label>
      <PanelPrice
        rows={[
          { label: t("priceMake", { quality: qualityNames[quality], count }), value: creditsText(makePrice) },
          { label: t("priceFinal", { size }), value: creditsText(finalPrice) },
          { label: tOld("panel.have"), value: isAdmin ? tCommon("creditsUnlimited") : credits === null ? "…" : tOld("panel.credits", { count: credits }) },
        ]}
        note={t("marked")}
      />
    </>
  );

  /** «Quality Draft ⌄» inside the field, before there is a picture (docs/design/approved/00-Arxiki.png). */
  const choice = (id: string, label: string, value: string, all: [string, string][], press: (v: string) => void) => (
    <label key={id} className={`${OPTION} relative`}>
      <span>{label}</span>
      <select value={value} onChange={(e) => press(e.target.value)} data-testid={`image-pick-${id}`} className="pick-select">
        {all.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
      </select>
      <ChevronDown className="pointer-events-none absolute end-2.5 h-3.5 w-3.5" aria-hidden="true" />
    </label>
  );

  // -- what can be done to the picture --
  const TOOLS: [Exclude<Tool, "ad">, string, ReactNode][] = [
    ["area", t("tools.area"), <Brush key="i" className="h-5 w-5" aria-hidden="true" />],
    ["background", t("tools.background"), <Layers key="i" className="h-5 w-5" aria-hidden="true" />],
    ["upscale", t("tools.upscale"), <Maximize2 key="i" className="h-5 w-5" aria-hidden="true" />],
    ["text", t("tools.text"), <Type key="i" className="h-5 w-5" aria-hidden="true" />],
    ["brand", t("tools.brand"), <Droplet key="i" className="h-5 w-5" aria-hidden="true" />],
  ];
  function openTool(next: Tool | null) {
    setTool((was) => (was === next ? null : next));
    if (chosen === null && main) setChosen(main.index);
    setLayer(null);
    if (next === "text" || next === "area" || next === "background" || next === "ad") composer.current?.focus();
  }
  const rail = (
    <div className="image-rail" role="toolbar" aria-label={t("tools.title")} data-testid="image-rail">
      {TOOLS.map(([id, label, icon]) => (
        <button key={id} type="button" aria-pressed={tool === id} disabled={busy !== null} onClick={() => openTool(id)} data-testid={`image-tool-${id}`} className="image-rail-tool">
          {icon}
          {label}
        </button>
      ))}
    </div>
  );
  const colourDots = (now: string, press: (c: string) => void) => [...new Set([...(brand?.colours.flatMap((c) => (c.hex ? [c.hex] : [])) ?? []), ...LAYER_COLOURS])].slice(0, 8).map((c) => (
    <button key={c} type="button" aria-label={c} aria-pressed={now === c} onClick={() => press(c)} data-testid="image-colour" className="image-dot" style={{ background: c }} />
  ));
  const toolBox = tool && tool !== "ad" && main && (
    <div className="image-toolbox" data-testid="image-toolbox">
      {tool === "area" && (
        <>
          <span className="text-body">{t("areaHow")}</span>
          <label className="inline-flex items-center gap-2 text-muted">{tOld("retouch.objects.brush")}<input type="range" min={0.02} max={0.25} step={0.01} value={brush} onChange={(e) => setBrush(Number(e.target.value))} data-testid="image-brush" className="w-28" /></label>
          <button type="button" onClick={() => view.current?.clear()} data-testid="image-wipe" className={OPTION}>{tOld("retouch.objects.clear")}</button>
        </>
      )}
      {tool === "background" && (
        <>
          <span className="text-body">{t("backgroundHow")}</span>
          <button type="button" disabled={busy !== null || prices.cutout === null} onClick={() => withConfirm(prices.cutout ?? 0, () => void change("cutout", ""))} data-testid="image-cutout" className={OPTION}>{t("cut", { price: creditsText(prices.cutout) })}</button>
        </>
      )}
      {tool === "upscale" && (
        <>
          <span className="text-body">{t("upscaleHow")}</span>
          {PICTURE_SIZES.filter((s) => s !== "1K").map((s) => (
            <button key={s} type="button" disabled={busy !== null || prices.upscale[s] === null} onClick={() => withConfirm(prices.upscale[s] ?? 0, () => void larger("upscale", s))} data-testid="image-upscale" data-value={s} className={OPTION}>{`${s} · ${creditsText(prices.upscale[s])}`}</button>
          ))}
        </>
      )}
      {tool === "text" && !picked && <span className="text-body">{t("textHow")}</span>}
      {(tool === "text" || tool === "brand") && picked && (
        <>
          <label className="inline-flex items-center gap-2 text-muted">{tOld("retouch.objects.size")}<input type="range" min={picked.kind === "logo" ? 0.05 : 0.02} max={picked.kind === "logo" ? 0.9 : 0.25} step={0.005} value={picked.size} onChange={(e) => editLayer(picked.id, { size: Number(e.target.value) })} data-testid="image-layer-size" className="w-28" /></label>
          {picked.kind === "text" && (
            <>
              <span className="inline-flex flex-wrap items-center gap-2">{colourDots(picked.color, (c) => editLayer(picked.id, { color: c }))}</span>
              <button type="button" aria-pressed={picked.bold} onClick={() => editLayer(picked.id, { bold: !picked.bold })} className="editor-pill">{t("bold")}</button>
              <button type="button" aria-pressed={picked.plate} onClick={() => editLayer(picked.id, { plate: !picked.plate })} data-testid="image-plate" className="editor-pill">{t("plate")}</button>
            </>
          )}
          <button type="button" onClick={() => { setLayers(layers.filter((l) => l.id !== picked.id)); setLayer(null); }} data-testid="image-layer-remove" className={OPTION}>{t("removeLayer")}</button>
        </>
      )}
      {tool === "brand" && !picked && (
        <>
          <button type="button" onClick={() => (logo ? addLayer({ id: fresh(), kind: "logo", x: 0.85, y: 0.9, size: 0.2 }) : logoPicker.current?.click())} data-testid="image-logo" className={OPTION}><ImagePlus className="h-4 w-4" aria-hidden="true" />{logo ? t("putLogo") : t("addLogo")}</button>
          {logo && <button type="button" onClick={() => logoPicker.current?.click()} className={OPTION}>{t("otherLogo")}</button>}
          {brand && brand.colours.length > 0 ? (
            <label className="inline-flex items-center gap-2 text-body"><input type="checkbox" role="switch" checked={brandOn} onChange={(e) => setBrandOn(e.target.checked)} data-testid="image-brand-colours" className="editor-switch-input" />{t("useColours")}<span className="inline-flex gap-1">{brand.colours.map((c) => <span key={c.said} className="image-dot" style={{ background: c.hex ?? undefined }} title={c.said} />)}</span></label>
          ) : (
            <span className="text-muted">{t("noColours")}</span>
          )}
        </>
      )}
    </div>
  );

  const working = busy && (
    <p role="status" className="flex items-center justify-center gap-2 text-sm text-muted" data-testid="image-working">
      <ThinkingIndicator size="sm" />
      {busy.what === "make" ? t("making") : busy.what === "final" ? t("finishing", { n: busy.n ?? 1 }) : tOld("working.edit", { n: busy.n ?? 1 })}
    </p>
  );
  const thumb = (v: Variant, big: boolean) => shown && (
    <button
      key={`${v.index}-${v.url}`}
      type="button"
      aria-pressed={chosen === v.index}
      aria-label={t("variation", { n: v.index + 1 })}
      disabled={busy !== null}
      onClick={() => { setChosen((was) => (was === v.index && !tool ? null : v.index)); setLayer(null); }}
      data-testid="image-variant"
      data-value={v.index}
      className={`image-thumb ${big ? "" : "w-16 sm:w-20"}`}
      style={{ aspectRatio: ratioOf(shown, v) }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a short signed address to a private bucket; next/image would proxy and cache it */}
      <img src={v.url} alt="" className="h-full w-full object-cover" />
      {big && <span className="image-number">{v.index + 1}</span>}
    </button>
  );

  const work = qr
    ? { title: tOld("qr.title"), body: <QrMaker initial={qr} /> }
    : file && !shown
      ? { title: file.name, body: <PhotoRetouch ref={retouch} file={file} onSay={(text) => say("tool", text)} /> }
      : shown && main
        ? {
            title: shown.prompt,
            status: t("count", { count: shown.variants.length }),
            primary: design
              ? { label: tOld("design.svgDownload"), icon: <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />, onClick: () => void download(shown.id, main, true) }
              : main.full && main.fullSize === size
                ? { label: t("downloadSize", { size }), icon: <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />, onClick: () => void download(shown.id, main, true, size), disabled: busy !== null }
                : { label: finalPrice === null ? t("finalNot", { size }) : t("final", { size, price: creditsText(finalPrice) }), busy: busy?.what === "final", disabled: busy !== null || finalPrice === null, onClick: () => withConfirm(finalPrice ?? 0, () => void larger("final", size)) },
            actions: (
              <>
              {client && <ClientLinkMenu kind="image" id={shown.id} credits={design ? Math.ceil(designPrice / 2) : changePrice} canChange={design || changePrice !== null} disabled={busy !== null} onUse={(c) => change("words", c.body, c.part === "" ? main : (shown.variants.find((v) => String(v.index) === c.part) ?? main))} />}
              <MoreMenu
                label={t("sendTo")}
                backLabel={tShell("editor.more")}
                testId="image-send"
                icon={<SquareArrowOutUpRight className="h-4 w-4" aria-hidden="true" />}
                items={[
                  { id: "download", label: t("downloadThis"), icon: <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />, onSelect: () => void download(shown.id, main, false), testId: "image-download" },
                  ...(design ? [] : [{ id: "ad", label: tOld("tools.productAd"), icon: <Megaphone className="h-4 w-4" aria-hidden="true" />, onSelect: () => openTool("ad"), disabled: busy !== null || makePrice === null, testId: "image-ad" }]),
                  ...(animateReady ? [{ id: "animate", label: tOld("tools.animate"), icon: <Film className="h-4 w-4" aria-hidden="true" />, onSelect: () => { carry("/dashboard/video-studio", { kind: "images", id: shown.id }); window.location.assign(`/dashboard/video-studio?photo=${encodeURIComponent(main.url)}`); }, testId: "image-animate" }] : []),
                  { id: "delete", label: tOld("delete"), icon: <Trash2 className="h-4 w-4" aria-hidden="true" />, onSelect: () => { if (window.confirm(tOld("deleteConfirm"))) void removeImage(shown.id); }, testId: "image-delete" },
                ]}
              />
              </>
            ),
            panel: settings,
            body: (
              <div className="flex w-full flex-1 flex-col gap-4 lg:flex-row lg:items-start lg:gap-6" data-testid="image-stage">
                {!design && <div className="hidden lg:block">{rail}</div>}
                <div className="flex min-w-0 flex-1 flex-col items-center gap-4">
                  {/* Over the picture: under it, the field that floats there would cover it. */}
                  {toolBox}
                  {/* A phone shows the variations as squares until a tool needs the picture large. */}
                  {!tool && shown.variants.length > 1 && <div className="grid w-full max-w-md grid-cols-2 gap-3 lg:hidden" data-testid="image-squares">{shown.variants.map((v) => thumb(v, true))}</div>}
                  <div className={`w-full ${!tool && shown.variants.length > 1 ? "hidden lg:block" : ""}`}>
                    <PictureView
                      ref={view}
                      url={main.url}
                      label={t("variation", { n: main.index + 1 })}
                      ratio={ratioOf(shown, main)}
                      room={tool ? 31 : 26}
                      layers={layers}
                      logo={logo}
                      picked={layer}
                      onPick={(id) => { setLayer(id); if (tool !== "text" && tool !== "brand") setTool(layers.find((l) => l.id === id)?.kind === "logo" ? "brand" : "text"); }}
                      onMove={(id, x, y) => editLayer(id, { x, y })}
                      brush={tool === "area" ? brush : null}
                      clear={main.url.includes(".png") && (main.earlier?.length ?? 0) > 0}
                    />
                  </div>
                  {!design && <div className="w-full lg:hidden">{rail}</div>}
                  {working}
                  {shown.variants.length > 1 && <div className={`flex justify-center gap-3 ${tool ? "" : "max-lg:hidden"}`} data-testid="image-strip">{shown.variants.map((v) => thumb(v, false))}</div>}
                  {(main.earlier?.length ?? 0) > 0 && (
                    <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-muted" data-testid="image-earlier">
                      {t("earlier")}
                      {main.earlier!.map((url, i) => url && (
                        <button key={url} type="button" disabled={busy !== null} aria-label={t("backTo", { n: i + 1 })} onClick={() => patch({ variant: main.index, back: i }, place)} data-testid="image-back" className="image-thumb w-10" style={{ aspectRatio: ratioOf(shown, main) }}>
                          {/* eslint-disable-next-line @next/next/no-img-element -- a short signed address to a private bucket */}
                          <img src={url} alt="" className="h-full w-full object-cover" />
                        </button>
                      ))}
                    </div>
                  )}
                  {!editor && <div className="flex w-full max-w-md flex-col gap-4">{settings}</div>}
                </div>
              </div>
            ),
          }
        : null;

  const shellTurns: ShellTurn[] = turns.map((turn, i) => {
    const image = turn.image ? images.find((x) => x.id === turn.image) : undefined;
    return { id: `${turn.role}${i}`, role: turn.role, text: turn.text, ...(image ? { card: { title: image.prompt, open: shownId === image.id, onOpen: () => { setShownId(image.id); setChosen(image.variants[0]?.index ?? null); } } } : {}) };
  });
  const price = !work || (shown && !variant) || tool === "ad" ? (kind === "design" && !shown ? designPrice : kind === "photo" || shown ? makePrice : null) : design ? Math.ceil(designPrice / 2) : tool === "text" || tool === "brand" || tool === "upscale" || qr || file ? null : changePrice;
  const placeholder = !shown
    ? kind === "qr" ? tOld("qr.placeholder") : kind === "retouch" ? tOld("retouch.placeholder") : tOld("placeholder")
    : tool === "area" ? t("sayArea") : tool === "background" ? t("sayBackground") : tool === "text" ? t("sayText") : tool === "ad" ? t("sayAd") : variant ? tOld("placeholderEdit", { n: variant.index + 1 }) : tOld("placeholder");

  return (
    <>
      <input ref={picker} type="file" hidden multiple accept="image/*" onChange={(e) => { void addReferences([...(e.target.files ?? [])]); e.target.value = ""; }} data-testid="image-references" />
      <input ref={logoPicker} type="file" hidden accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(e) => { void keepLogo(e.target.files?.[0]); e.target.value = ""; }} data-testid="image-logo-file" />
      <ToolShell
        ref={composer}
        name={tOld("name")}
        turns={shellTurns}
        initialText={initialText}
        working={busy && !work ? working : null}
        placeholder={placeholder}
        sending={busy !== null}
        holdSend={tool === "upscale" || tool === "brand"}
        onSend={send}
        onStop={() => stopWork(abort.current)}
        attach={{ accept: "image/*", label: kind === "retouch" && !shown ? tOld("retouch.attach") : tOld("tools.addReference"), onFiles: (files) => { if (kind === "retouch" && !shown) { setFile(files[0] ?? null); say("tool", tOld("retouch.loaded")); } else void addReferences(files); } }}
        options={work ? [] : [
          choice("kind", tOld("design.kind"), kind, (["photo", "design", "retouch", "qr"] as const).map((k) => [k, kindNames[k]]), (v) => setKind(v as Kind)),
          ...(kind === "photo" ? [
            choice("quality", t("quality.title"), quality, PICTURE_QUALITIES.filter((q) => (web ? prices.makeWeb : prices.make)[q] !== null || q === quality).map((q) => [q, qualityNames[q]]), (v) => setQuality(v as PictureQuality)),
            choice("ratio", t("ratio"), aspect, STAGE_ASPECTS.map((a) => [a, a]), (v) => setAspect(v as StageAspect)),
            <button key="more" type="button" aria-expanded={more} onClick={() => setMore((v) => !v)} data-testid="image-more" className={OPTION}>{tShell("editor.more")}<ChevronDown className={`h-3.5 w-3.5 transition-transform duration-150 ${more ? "rotate-180" : ""}`} aria-hidden="true" /></button>,
          ] : kind === "design" ? [choice("ratio", t("ratio"), rowAspect(aspect), STAGE_ASPECTS.filter((a) => a !== "3:2").map((a) => [a, a]), (v) => setAspect(v as StageAspect))] : []),
        ]}
        empty={{
          heading: tOld("empty.heading"),
          why: kind === "qr" ? tOld("qr.hint") : kind === "retouch" ? tOld("retouch.hint") : kind === "design" ? tOld("design.designHint", { count: designPrice }) : ready ? t("why") : tOld("design.photoNeedsKey"),
          examples: kind === "photo" ? [{ key: "a", label: t("examples.a") }, { key: "b", label: t("examples.b") }, { key: "c", label: t("examples.c") }] : kind === "design" ? [{ key: "logo", label: tOld("empty.examples.logo") }, { key: "poster", label: tOld("empty.examples.poster") }, { key: "avatar", label: tOld("empty.examples.avatar") }] : [],
          ...(kind === "photo" && more ? { below: <div className="flex w-full flex-col gap-4 text-start" data-testid="image-start-settings">{settings}</div> } : {}),
        }}
        footer={
          <>
            {variant && !tool && <ChosenBox label={t("variation", { n: variant.index + 1 })} onClear={() => setChosen(null)} />}
            {tool && main && <ChosenBox label={tool === "ad" ? tOld("tools.productAd") : TOOLS.find(([id]) => id === tool)![1]} onClear={() => setTool(null)} />}
            {references.length > 0 && !variant && <ChosenBox label={t("withReferences", { count: references.length })} onClear={() => setReferences([])} />}
            {busy === null && price !== null && <FieldCost text={tEstimate("approx", { count: price })}><span className="text-xs text-muted">{tOld("panel.credits", { count: price })}</span></FieldCost>}
            {confirming && <LargeActionConfirm credits={confirming.credits} onConfirm={() => { const { go } = confirming; setConfirming(null); go(); }} onCancel={() => setConfirming(null)} />}
          </>
        }
        history={{
          open: historyOpen,
          onToggle: () => setHistoryOpen((v) => !v),
          onNew: () => { close(); setTurns([]); composer.current?.focus(); },
          newLabel: tOld("new"),
          column: <ShellHistoryColumn rows={images.map((i) => ({ id: i.id, title: i.prompt, status: relative(i.createdAt) }))} activeId={shownId} onOpen={(id) => { close(); setShownId(id); setChosen(images.find((i) => i.id === id)?.variants[0]?.index ?? null); if (window.innerWidth < 768) setHistoryOpen(false); }} onDelete={removeImage} onNavigate={() => { if (window.innerWidth < 768) setHistoryOpen(false); }} />,
        }}
        work={work}
        onCloseWork={close}
      />
    </>
  );
}
