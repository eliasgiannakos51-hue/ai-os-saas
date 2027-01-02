"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useOpenRecord } from "@/lib/use-open-record";
import { arrived, tie } from "@/lib/origin/carry";
import { useLocale, useTranslations } from "next-intl";
import { Check, Download, FileText, FolderUp, Languages, Plus, SquareArrowOutUpRight, X } from "lucide-react";
import type { ChatComposerHandle } from "@/components/chat/chat-composer";
import { CostEstimateHint } from "@/components/credits/cost-estimate";
import { useCostEstimate } from "@/components/credits/use-cost-estimate";
import { useCredits } from "@/components/credits/credits-context";
import { MoreMenu } from "@/components/shell/more-menu";
import { ShellHistoryColumn } from "@/components/shell/shell-history-column";
import { ChosenBox, OPTION, ToolShell, type ShellTurn } from "@/components/shell/tool-shell";
import { useEditorShell } from "@/components/shell/editor-shell-context";
import { useToast } from "@/components/toast/toast-context";
import { DocxPages, PdfPages, SheetPages, SlidePages, TextPages } from "@/components/translate/pages";
import { Pronounce } from "@/components/translate/pronounce";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { extensionOf } from "@/lib/files/file-types";
import { uploadFile } from "@/lib/files/upload-file";
import { escapeHtml } from "@/lib/html-escape";
import { LANGUAGES } from "@/lib/languages";
import { resolveLanguage } from "@/lib/text/resolve-language";
import { MAX_FILE_CHARS_TO_TRANSLATE, charsOf, type Results, type Translation, type TranslationKind } from "@/lib/translate/keep";
import { openOffice, plainOf, writeOffice, type OfficeKind, type OfficePiece, type OfficePlan } from "@/lib/translate/office";
import { readPdf, writePdf, type PdfPlan } from "@/lib/translate/pdf";
import { loadPdfFonts, loadPdfJs, loadPdfWriter } from "@/lib/translate/pdf-open";
import { MAX_GLOSSARY_TERMS, MAX_TRANSLATE_TARGETS, assembleSubtitles, parseSubtitles, splitParagraphs, type Subtitles } from "@/lib/translate/text-source";
import { TRANSLATE_MODEL, TRANSLATE_STYLES, markedInputChars, translateEditInputChars, type TranslateStyle } from "@/lib/translate/translate-prompt";
import { useFormatRelativeTime } from "@/lib/use-relative-time";
import { WorkController, stopWork } from "@/lib/work/client";

/**
 * TRANSLATE ON THE APPROVED SCREEN (docs/design/approved/06-Translate.png), behind
 * the switch "translate-stage": the original and the translation as two pages side by
 * side, a tab for each language, and on the right the languages, the tone, the words
 * that stay and the price. A paragraph pressed is lit on both pages, and the field
 * changes that one alone.
 *
 * THE FILE IS OPENED AND WRITTEN HERE, in the browser (lib/translate/office.ts,
 * lib/translate/pdf.ts): the words go to be translated, the file does not.
 */
export type TranslationRow = { id: string; title: string; updatedAt: string };
type Source = { kind: TranslationKind; name: string; from: string; pieces: OfficePiece[]; bytes: Uint8Array | null; file: File | null; office: OfficePlan | null; pdf: PdfPlan | null; subtitles: Subtitles | null; fileId: string | null };
type View = { bytes: Uint8Array | null; places: Awaited<ReturnType<typeof writePdf>>["places"] };

const MAX_FILE_BYTES = 40_000_000;
const ACCEPT = ".docx,.pptx,.xlsx,.pdf,.srt,.vtt,.txt,.md";
const TYPES: Record<string, string> = { docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pdf: "application/pdf" };
const labelOf = (code: string) => LANGUAGES.find((l) => l.code === code)?.label ?? code;
const plain = (texts: readonly string[]): OfficePiece[] => texts.map((text) => ({ text, marked: false }));

export function TranslateStage({ rows: given, initialText, openId }: { rows: TranslationRow[]; initialText?: string; /** One of the rows, opened as the page arrives. */ openId?: string | null }) {
  const t = useTranslations("dashboard.translateTool.stage");
  const tOld = useTranslations("dashboard.translateTool");
  const tNames = useTranslations("dashboard.tools.names");
  const tShell = useTranslations("dashboard.toolShell");
  const locale = useLocale();
  const router = useRouter();
  const editor = useEditorShell();
  const { addToast } = useToast();
  const { refresh: refreshCredits } = useCredits();
  const relative = useFormatRelativeTime();
  const composer = useRef<ChatComposerHandle>(null);
  const picker = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);

  const [rows, setRows] = useState(given);
  const [source, setSource] = useState<Source | null>(null);
  const [id, setId] = useState<string | null>(null);
  const [notKept, setNotKept] = useState(false);
  const [results, setResults] = useState<Results>({});
  const [targets, setTargets] = useState<string[]>([locale === "en" ? "el" : "en"]);
  const [shown, setShown] = useState<string | null>(null);
  const [style, setStyle] = useState<TranslateStyle>("source");
  const [picked, setPicked] = useState<number | null>(null);
  const [busy, setBusy] = useState<null | { what: "open" | "run" | "edit" | "make"; language?: string }>(null);
  const [turns, setTurns] = useState<{ role: "user" | "tool"; text: string }[]>([]);
  const [length, setLength] = useState(0);
  const [adding, setAdding] = useState<null | "term">(null);
  const [choosing, setChoosing] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [terms, setTerms] = useState<string[]>([]);
  const [brand, setBrand] = useState<string | null>(null);
  const say = (role: "user" | "tool", text: string) => setTurns((prev) => [...prev, { role, text }]);

  const styleNames: Record<TranslateStyle, string> = { formal: tOld("style.formal"), friendly: tOld("style.friendly"), source: tOld("style.source") };

  // -- the words that stay as they are --
  useEffect(() => {
    let live = true;
    fetch("/api/translate/glossary")
      .then((r) => r.json())
      .then((d) => { if (live && d?.ok) { setTerms(Array.isArray(d.terms) ? d.terms : []); setBrand(typeof d.suggestedBrand === "string" ? d.suggestedBrand : null); } })
      .catch(() => {});
    return () => { live = false; };
  }, []);
  function keepTerms(next: string[]) {
    setTerms(next);
    void fetch("/api/translate/glossary", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ terms: next }) }).catch(() => {});
  }
  function addTerm(raw: string) {
    const term = raw.trim().slice(0, 80);
    if (term && !terms.includes(term) && terms.length < MAX_GLOSSARY_TERMS) keepTerms([...terms, term]);
    if (term === brand) setBrand(null);
  }

  // -- what the next press costs, from what it sends --
  const wanted = source ? targets.filter((l) => l !== source.from) : targets;
  const missing = source ? wanted.filter((l) => !results[l]) : [];
  const perLanguage = useCostEstimate("documentTranslate", { inputChars: source ? markedInputChars(source.pieces, "en", style, terms) : 0, model: TRANSLATE_MODEL });
  const price = source ? perLanguage.credits * missing.length : 0;
  const now = shown && source ? results[shown] : undefined;
  const pickedText = picked !== null && source ? (now?.[picked] ?? source.pieces[picked]?.text ?? "") : "";
  const editPrice = useCostEstimate("textTranslateEdit", { inputChars: picked !== null && shown ? translateEditInputChars(shown, pickedText, "x".repeat(length), style, terms, source?.pieces[picked]?.text) : 0, model: TRANSLATE_MODEL });
  const typedPrice = useCostEstimate("documentTranslate", { inputChars: !source && length > 0 ? markedInputChars([{ text: "x".repeat(length) }], "en", style, terms) : 0, model: TRANSLATE_MODEL });

  function refusal(code: string, more?: { chars?: number; limit?: number }): string {
    if (code === "insufficient_credits") return tOld("errors.insufficient");
    if (code === "too_long") return tOld("errors.tooLong", { chars: more?.chars ?? 0, limit: more?.limit ?? MAX_FILE_CHARS_TO_TRANSLATE });
    if (code === "same_language") return tOld("errors.sameLanguage");
    if (code === "nothing_to_translate") return tOld("errors.nothing");
    if (code === "rate_limited") return tOld("errors.rateLimited");
    if (code === "ai_unavailable" || code === "not_configured") return tOld("errors.unavailable");
    if (code === "unusable") return tOld("errors.unusable");
    if (code === "stopped") return t("stopped");
    return tOld("errors.failed");
  }

  // -- opening --
  async function planOf(file: { name: string; bytes: Uint8Array }): Promise<Omit<Source, "fileId" | "file"> | string> {
    const kind = extensionOf(file.name).slice(1);
    const from = (pieces: readonly OfficePiece[]) => resolveLanguage(pieces.slice(0, 200).map((p) => plainOf(p.text)).join(" ").slice(0, 6_000), "en");
    const none = { bytes: null, office: null, pdf: null, subtitles: null };
    if (kind === "docx" || kind === "pptx" || kind === "xlsx") {
      const office = await openOffice(file.bytes, kind as OfficeKind);
      return { ...none, kind: kind as OfficeKind, name: file.name, bytes: file.bytes, office, pieces: office.pieces, from: from(office.pieces) };
    }
    if (kind === "pdf") {
      const pdf = await readPdf(await loadPdfJs(), file.bytes);
      if (pdf.pieces.length === 0 && pdf.scanned.length > 0) return t("scanned");
      return { ...none, kind: "pdf", name: file.name, bytes: file.bytes, pdf, pieces: pdf.pieces, from: from(pdf.pieces) };
    }
    if (["srt", "vtt", "txt", "md"].includes(kind)) {
      const text = new TextDecoder().decode(file.bytes);
      const subtitles = kind === "srt" || kind === "vtt" ? parseSubtitles(text) : null;
      const pieces = plain(splitParagraphs(text).filter(Boolean));
      return { ...none, kind: subtitles ? "srt" : "text", name: file.name, subtitles, pieces, from: from(pieces) };
    }
    return t("otherKind");
  }
  function show(next: Source, kept: { id: string | null; results: Results; style?: TranslateStyle }) {
    setSource(next);
    setId(kept.id);
    setNotKept(false);
    setResults(kept.results);
    const have = Object.keys(kept.results);
    setShown(have[0] ?? null);
    if (have.length > 0) setTargets(have);
    else setTargets((prev) => { const other = prev.filter((l) => l !== next.from); return other.length > 0 ? other : [next.from === "en" ? "el" : "en"]; });
    if (kept.style) setStyle(kept.style);
    setPicked(null);
  }
  async function openFile(files: readonly File[]) {
    const file = files[0];
    if (!file || busy) return;
    if (file.size > MAX_FILE_BYTES) return addToast(t("tooLarge"), "error");
    setBusy({ what: "open" });
    try {
      const plan = await planOf({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
      if (typeof plan === "string") return addToast(plan, "error");
      if (plan.pieces.length === 0) return addToast(tOld("errors.nothing"), "error");
      show({ ...plan, file, fileId: null }, { id: null, results: {} });
      setTurns([{ role: "user", text: file.name }, { role: "tool", text: t("opened", { language: labelOf(plan.from) }) + (plan.pdf && plan.pdf.scanned.length > 0 ? ` ${t("someScanned", { pages: plan.pdf.scanned.join(", ") })}` : "") }]);
    } catch {
      addToast(t("notOpened"), "error");
    } finally {
      setBusy(null);
      if (picker.current) picker.current.value = "";
    }
  }
  useOpenRecord(openId, (rowId) => openRow(rowId));
  async function openRow(rowId: string) {
    if (busy) return;
    setBusy({ what: "open" });
    try {
      const res = await fetch(`/api/translate/${rowId}`);
      const data = (await res.json().catch(() => null)) as { ok?: boolean; translation?: Translation } | null;
      const kept = data?.translation;
      if (!res.ok || !kept) return addToast(tOld("errors.failed"), "error");
      const words = { kind: "text" as const, name: kept.title, from: kept.from, pieces: kept.pieces, bytes: null, file: null, office: null, pdf: null, subtitles: null, fileId: null };
      let next: Source = words;
      if (kept.fileId) {
        const link = await fetch(`/api/files/${kept.fileId}/download`).then((r) => r.json()).catch(() => null);
        const bytes = link?.url ? await fetch(link.url).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null) : null;
        const plan = bytes ? await planOf({ name: `${kept.title.replace(/\.\w+$/, "")}.${kept.kind}`, bytes: new Uint8Array(bytes) }).catch(() => null) : null;
        // The same file gives the same pieces; one that does not is another file, and only its words are shown.
        if (plan && typeof plan !== "string" && plan.pieces.length === kept.pieces.length) next = { ...plan, name: kept.title, from: kept.from, file: null, fileId: kept.fileId };
      }
      show(next, { id: rowId, results: kept.results, style: kept.style });
      setTurns([{ role: "user", text: kept.title }, { role: "tool", text: next === words && kept.kind !== "text" ? t("onlyWords") : t("openedAgain") }]);
    } finally {
      setBusy(null);
    }
  }

  // -- translating --
  async function run(from: Source, languages: readonly string[], known: Results) {
    if (languages.length === 0 || busy) return;
    const controller = new WorkController();
    abort.current = controller;
    let keepId = id;
    let fileId = from.fileId;
    let all = known;
    let done = 0;
    for (const language of languages) {
      setBusy({ what: "run", language });
      try {
        // The original is kept in the person's own files the first time, so that the page opens again another day.
        if (from.file && from.bytes && !fileId && !keepId) {
          const up = await uploadFile(from.file, { error: "", storageMissing: "", storagePolicy: "" }, { anyType: true }).catch(() => null);
          fileId = up?.ok ? up.file.id : null;
          if (fileId) setSource((s) => (s ? { ...s, fileId } : s));
        }
        const res = await fetch("/api/translate/pieces", { method: "POST", headers: controller.headers({ "Content-Type": "application/json" }), signal: controller.signal, body: JSON.stringify({ id: keepId, title: from.name, kind: from.kind, fileId, from: from.from, target: language, style, glossary: terms, pieces: from.pieces }) });
        const data = await res.json().catch(() => null);
        refreshCredits();
        if (!res.ok || !data?.ok) { say("tool", refusal(String(data?.code ?? ""), data)); break; }
        all = { ...all, [language]: data.translations };
        setResults(all);
        setShown(language);
        done++;
        if (data.id) {
          if (!keepId) arrived({ kind: "translation", id: String(data.id) }, from.pieces.map((piece) => piece.text).join(" "));
          if (data.id !== keepId) setRows((prev) => [{ id: data.id, title: from.name, updatedAt: new Date().toISOString() }, ...prev.filter((r) => r.id !== data.id)]);
          keepId = data.id;
          setId(data.id);
        } else setNotKept(true);
      } catch {
        say("tool", controller.signal.aborted ? t("stopped") : tOld("errors.failed"));
        break;
      }
    }
    abort.current = null;
    setBusy(null);
    if (done > 0) say("tool", tOld("done", { count: done }));
  }

  const keeping = useRef<Promise<void>>(Promise.resolve());
  function keepPiece(language: string, piece: number, text: string) {
    setResults((prev) => ({ ...prev, [language]: prev[language].map((v, i) => (i === piece ? text : v)) }));
    if (!id) return;
    const row = id;
    keeping.current = keeping.current.then(async () => {
      const res = await fetch(`/api/translate/${row}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ target: language, piece, text }) }).catch(() => null);
      if (!res?.ok) addToast(t("notSaved"), "error");
    });
  }
  async function change(instruction: string) {
    if (!source || picked === null || !shown || !now || busy) return;
    const controller = new WorkController();
    abort.current = controller;
    setBusy({ what: "edit" });
    say("user", instruction);
    try {
      const res = await fetch("/api/translate/pieces/edit", { method: "POST", headers: controller.headers({ "Content-Type": "application/json" }), signal: controller.signal, body: JSON.stringify({ target: shown, style, glossary: terms, original: source.pieces[picked].text, paragraph: pickedText, instruction }) });
      const data = await res.json().catch(() => null);
      refreshCredits();
      if (!res.ok || !data?.ok) return say("tool", refusal(String(data?.code ?? "")));
      keepPiece(shown, picked, data.text);
      say("tool", t("changed", { n: picked + 1 }));
    } catch {
      say("tool", controller.signal.aborted ? t("stopped") : tOld("errors.failed"));
    } finally {
      abort.current = null;
      setBusy(null);
    }
  }
  function send(text: string) {
    if (adding === "term") { addTerm(text); setAdding(null); return; }
    if (source) {
      if (picked === null || !now) return addToast(t("pickFirst"), "error");
      return void change(text);
    }
    const subtitles = parseSubtitles(text);
    const pieces = plain(splitParagraphs(text).filter(Boolean));
    if (pieces.length === 0) return addToast(tOld("errors.nothing"), "error");
    const from = resolveLanguage(text.slice(0, 6_000), "en");
    const name = pieces[0].text.length > 60 ? `${pieces[0].text.slice(0, 57).trimEnd()}...` : pieces[0].text;
    const next: Source = { kind: subtitles ? "srt" : "text", name, from, pieces, bytes: null, file: null, office: null, pdf: null, subtitles, fileId: null };
    const languages = targets.filter((l) => l !== from);
    say("user", text.length > 400 ? `${text.slice(0, 397).trimEnd()}...` : text);
    setSource(next);
    setPicked(null);
    setResults({});
    setShown(null);
    const to = languages.length > 0 ? languages : [from === "en" ? "el" : "en"];
    setTargets(to);
    void run(next, to, {});
  }

  // -- the two pages --
  const [before, setBefore] = useState<View | null>(null);
  const [after, setAfter] = useState<View | null>(null);
  useEffect(() => {
    let live = true;
    setBefore(null);
    void (async () => {
      if (!source) return;
      if (source.office) { const { bytes } = await writeOffice(source.office, [], { from: source.from, to: source.from, mark: true }); if (live) setBefore({ bytes, places: [] }); }
      else if (source.pdf) setBefore({ bytes: source.bytes, places: source.pdf.blocks.filter((b) => b.piece !== null).map((b) => ({ piece: b.piece!, page: b.page, x: b.x, y: b.y, w: b.w, h: b.h })) });
    })();
    return () => { live = false; };
    // The plan is made once a file: its name or where it is kept changing does not draw it again.
  }, [source?.office, source?.pdf]); // eslint-disable-line react-hooks/exhaustive-deps
  async function make(language: string, mark: boolean): Promise<View> {
    const list = (results[language] ?? []).map((v) => v);
    if (source?.office) { const { bytes } = await writeOffice(source.office, list, { from: source.from, to: language, mark }); return { bytes, places: [] }; }
    if (source?.pdf) {
      const [{ lib, fontkit }, fonts] = await Promise.all([loadPdfWriter(), loadPdfFonts(language)]);
      const made = await writePdf(lib, fontkit, source.pdf, list, fonts);
      return { bytes: made.bytes, places: made.places };
    }
    return { bytes: null, places: [] };
  }
  useEffect(() => {
    let live = true;
    if (!shown || !now || (!source?.office && !source?.pdf)) { setAfter(null); return; }
    void make(shown, true).then((v) => { if (live) setAfter(v); }, () => { if (live) addToast(t("pageFailed"), "error"); });
    return () => { live = false; };
  }, [shown, now, source?.office, source?.pdf]); // eslint-disable-line react-hooks/exhaustive-deps

  const base = (source?.name ?? "translation").replace(/\.\w{2,4}$/, "").replace(/[^\p{L}\p{N} ._-]/gu, "").trim().slice(0, 80).replace(/[. ]+$/, "") || "translation";
  async function fileFor(language: string): Promise<File> {
    if (source?.office || source?.pdf) {
      const { bytes } = await make(language, false);
      return new File([bytes as BlobPart], `${base}.${language}.${source.kind}`, { type: TYPES[source.kind] });
    }
    const texts = source!.pieces.map((p, i) => results[language]?.[i] ?? p.text);
    if (source?.subtitles) return new File([assembleSubtitles(source.subtitles, texts)], `${base}.${language}.${source.subtitles.format}`, { type: "text/plain" });
    return new File([`${texts.join("\n\n")}\n`], `${base}.${language}.txt`, { type: "text/plain" });
  }
  async function download() {
    if (!shown || busy) return;
    setBusy({ what: "make" });
    try {
      const file = await fileFor(shown);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(file);
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch {
      addToast(t("notMade"), "error");
    } finally {
      setBusy(null);
    }
  }
  async function toFiles() {
    if (!shown || busy) return;
    setBusy({ what: "make" });
    try {
      const up = await uploadFile(await fileFor(shown), { error: tOld("errors.failed"), storageMissing: tOld("errors.failed"), storagePolicy: tOld("errors.failed") }, { anyType: true });
      addToast(up.ok ? t("inMyStuff") : up.error, up.ok ? "success" : "error");
    } catch {
      addToast(t("notMade"), "error");
    } finally {
      setBusy(null);
    }
  }
  async function toDocument() {
    if (!shown || !source || busy) return;
    setBusy({ what: "make" });
    try {
      const html = source.pieces.map((p, i) => `<p>${escapeHtml(plainOf(results[shown]?.[i] ?? p.text)).replace(/\n/g, "<br>")}</p>`).join("");
      const made = await fetch("/api/documents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: `${base} · ${labelOf(shown)}` }) }).then((r) => r.json());
      const newId = made?.id ?? made?.document?.id;
      const saved = newId ? await fetch(`/api/documents/${newId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: { html, locale: shown } }) }) : null;
      if (!saved?.ok) throw new Error("document");
      if (id) tie({ kind: "document", id: String(newId) }, { kind: "translation", id });
      router.push(`/dashboard/documents/${newId}`);
    } catch {
      addToast(tOld("errors.failed"), "error");
    } finally {
      setBusy(null);
    }
  }

  async function removeRow(rowId: string) {
    const res = await fetch(`/api/translate/${rowId}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return addToast(tOld("errors.failed"), "error");
    setRows((prev) => prev.filter((r) => r.id !== rowId));
    if (id === rowId) fresh();
  }
  async function renameRow(rowId: string, title: string) {
    const res = await fetch(`/api/translate/${rowId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title }) }).catch(() => null);
    if (!res?.ok) return addToast(tOld("errors.failed"), "error");
    setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, title } : r)));
    if (id === rowId) setSource((s) => (s ? { ...s, name: title } : s));
  }
  function fresh() {
    setSource(null);
    setId(null);
    setResults({});
    setShown(null);
    setPicked(null);
    setTurns([]);
    setNotKept(false);
  }

  const pages = source?.pdf ? source.pdf.pages.length : null;
  const tabs = source ? [...new Set([...Object.keys(results), ...wanted])] : [];
  const measure = source ? (pages !== null ? t("pages", { count: pages }) : t("words", { count: source.pieces.reduce((n, p) => n + plainOf(p.text).split(/\s+/).filter(Boolean).length, 0) })) : "";
  const tooLong = source ? charsOf(source.pieces) > MAX_FILE_CHARS_TO_TRANSLATE : false;

  const settings = useMemoPanel();
  function useMemoPanel() {
    return (
      <>
        <section aria-label={t("languages")}>
          <h3 className="mb-2 text-xs text-muted">{t("languages")}</h3>
          <div className="flex flex-wrap gap-2" data-testid="translate-languages">
            {targets.map((l) => (
              <button key={l} type="button" aria-pressed disabled={busy !== null} onClick={() => targets.length > 1 && setTargets(targets.filter((x) => x !== l))} className="editor-pill gap-1.5" data-testid="translate-target" data-language={l}>
                {labelOf(l)}
                {targets.length > 1 && <X className="h-3 w-3" aria-hidden="true" />}
              </button>
            ))}
            {targets.length < MAX_TRANSLATE_TARGETS && (
              <button type="button" aria-expanded={choosing} disabled={busy !== null} onClick={() => setChoosing((v) => !v)} className="editor-pill gap-1.5" data-testid="translate-add-language">
                <Plus className="h-3 w-3" aria-hidden="true" />
                {t("add")}
              </button>
            )}
          </div>
          {choosing && (
            <div className="mt-2 flex flex-wrap gap-2" data-testid="translate-language-list">
              {LANGUAGES.filter((l) => !targets.includes(l.code) && l.code !== source?.from).map((l) => (
                <button key={l.code} type="button" onClick={() => { setTargets([...targets, l.code]); setChoosing(false); }} className="editor-pill" data-testid="translate-language" data-language={l.code}>{l.label}</button>
              ))}
            </div>
          )}
        </section>
        <section aria-label={t("tone")}>
          <h3 className="mb-2 text-xs text-muted">{t("tone")}</h3>
          <div className="flex flex-wrap gap-2">
            {TRANSLATE_STYLES.map((s) => (
              <button key={s} type="button" aria-pressed={style === s} disabled={busy !== null} onClick={() => setStyle(s)} className="editor-pill" data-testid="translate-tone" data-tone={s}>{styleNames[s]}</button>
            ))}
          </div>
          {now && <button type="button" disabled={busy !== null || !source} onClick={() => source && shown && void run(source, [shown], results)} data-testid="translate-again" className={`${OPTION} mt-2`}>{t("again", { language: labelOf(shown!), count: perLanguage.credits })}</button>}
        </section>
        <section aria-label={t("kept")}>
          <h3 className="mb-2 text-xs text-muted">{t("kept")}</h3>
          <div className="flex flex-wrap gap-2" data-testid="translate-terms">
            {terms.map((term) => (
              <button key={term} type="button" aria-label={tOld("glossaryRemove", { term })} onClick={() => keepTerms(terms.filter((x) => x !== term))} className="editor-pill gap-1.5 text-muted" data-testid="translate-term">
                <span className="max-w-[10rem] truncate">{term}</span>
                <X className="h-3 w-3 shrink-0" aria-hidden="true" />
              </button>
            ))}
            {brand && <button type="button" onClick={() => addTerm(brand)} className="editor-pill gap-1.5" data-testid="translate-term-brand"><Plus className="h-3 w-3" aria-hidden="true" />{brand}</button>}
            {terms.length < MAX_GLOSSARY_TERMS && (
              <button type="button" onClick={() => { setAdding("term"); composer.current?.focus(); }} className="editor-pill gap-1.5" data-testid="translate-add-term"><Plus className="h-3 w-3" aria-hidden="true" />{t("add")}</button>
            )}
          </div>
          <p className="mt-2 text-xs text-muted">{t("keptWhy")}</p>
        </section>
        {(source?.office || source?.pdf) && (
          <p className="flex items-start gap-2 text-[13px] text-body">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
            {source.kind === "xlsx" ? t("sameSheet") : t("sameLayout")}
          </p>
        )}
        {notKept && <p role="status" className="text-xs text-warning" data-testid="translate-not-kept">{t("notKept")}</p>}
        {source && (
          <p className="mt-auto flex items-center justify-between gap-3 rounded-card bg-panel px-3 py-3 text-[13px]" data-testid="translate-price">
            <span className="text-muted">{missing.length > 0 ? t("measure", { what: measure, count: missing.length }) : measure}</span>
            <span className="text-foreground">{missing.length > 0 ? t("credits", { count: price }) : t("ready")}</span>
          </p>
        )}
      </>
    );
  }

  const primary = source
    ? missing.length > 0
      ? { label: busy?.what === "run" ? t("translating", { language: labelOf(busy.language ?? missing[0]) }) : missing.length === 1 ? t("translateTo", { language: labelOf(missing[0]) }) : t("translateAll", { count: missing.length }), icon: <Languages className="h-4 w-4" aria-hidden="true" />, onClick: () => void run(source, missing, results), busy: busy?.what === "run", disabled: busy !== null || tooLong }
      : { label: t("download", { kind: source.subtitles ? source.subtitles.format.toUpperCase() : source.office || source.pdf ? { docx: "Word", pptx: "PowerPoint", xlsx: "Excel", pdf: "PDF" }[source.kind as "docx"] : "TXT" }), icon: <Download className="h-4 w-4" aria-hidden="true" />, onClick: () => void download(), busy: busy?.what === "make", disabled: busy !== null || !now }
    : null;

  const page = (side: "from" | "to") => {
    if (!source) return null;
    const label = side === "from" ? t("original", { language: labelOf(source.from) }) : labelOf(shown ?? wanted[0] ?? "");
    const props = { picked, onPick: (n: number) => { setPicked((was) => (was === n ? null : n)); composer.current?.focus(); }, label };
    const list = side === "from" ? source.pieces.map((p) => plainOf(p.text)) : source.pieces.map((p, i) => plainOf(now?.[i] ?? p.text));
    const view = side === "from" ? before : after;
    if (side === "to" && !now) return (
      <div className="flex min-h-[16rem] flex-1 flex-col items-center justify-center gap-3 rounded-item bg-panel p-6 text-center text-sm text-muted" data-testid="translate-waiting">
        {busy?.what === "run" ? <><ThinkingIndicator size="sm" />{t("translating", { language: labelOf(busy.language ?? "") })}</> : tooLong ? tOld("errors.tooLong", { chars: charsOf(source.pieces), limit: MAX_FILE_CHARS_TO_TRANSLATE }) : t("notYet")}
      </div>
    );
    if (source.office || source.pdf) {
      if (!view?.bytes) return <div className="flex min-h-[16rem] items-center justify-center"><ThinkingIndicator size="sm" /></div>;
      if (source.pdf) return <PdfPages {...props} bytes={view.bytes} plan={source.pdf} places={view.places} />;
      return source.kind === "docx" ? <DocxPages {...props} bytes={view.bytes} /> : source.kind === "pptx" ? <SlidePages {...props} bytes={view.bytes} /> : <SheetPages {...props} bytes={view.bytes} />;
    }
    return <TextPages {...props} paragraphs={list} lang={side === "from" ? source.from : (shown ?? "")} />;
  };

  const tabRow = tabs.length > 0 ? (
    <div role="group" aria-label={t("languages")} data-testid="translate-tabs" className="inline-flex max-w-full items-center gap-0.5 self-start overflow-x-auto rounded-full bg-panel p-0.5">
      {tabs.map((l) => (
        <button key={l} type="button" aria-pressed={shown === l} disabled={!results[l]} onClick={() => setShown(l)} data-testid="translate-tab" data-language={l} className={`min-h-[44px] whitespace-nowrap rounded-full px-3 text-xs font-medium disabled:opacity-40 ${shown === l ? "bg-foreground text-background" : "text-muted hover:text-foreground"}`}>{labelOf(l)}</button>
      ))}
    </div>
  ) : null;
  const work = source
    ? {
        title: source.name,
        status: notKept ? t("notKeptShort") : null,
        controls: tabRow,
        primary,
        actions: (
          <>
            {now && (
              <MoreMenu
                label={t("sendTo")}
                backLabel={tShell("editor.more")}
                testId="translate-send"
                icon={<SquareArrowOutUpRight className="h-4 w-4" aria-hidden="true" />}
                items={[
                  { id: "document", label: t("toDocument"), icon: <FileText className="h-4 w-4" aria-hidden="true" />, onSelect: () => void toDocument(), disabled: busy !== null, testId: "translate-to-document" },
                  { id: "files", label: t("toFiles"), icon: <FolderUp className="h-4 w-4" aria-hidden="true" />, onSelect: () => void toFiles(), disabled: busy !== null, testId: "translate-to-files" },
                ]}
              />
            )}
            {!editor && primary && (
              <button type="button" disabled={primary.disabled} onClick={primary.onClick} className={OPTION} data-testid="translate-primary">
                {primary.icon}
                {primary.label}
              </button>
            )}
          </>
        ),
        panel: settings,
        body: (
          <div className="flex w-full flex-1 flex-col gap-4" data-testid="translate-stage">
            {!editor && tabRow}
            <div className="grid flex-1 items-start gap-6 xl:grid-cols-2">
              <figure className="flex min-w-0 flex-col gap-2">
                <figcaption className="text-xs text-muted">{t("original", { language: labelOf(source.from) })}</figcaption>
                {page("from")}
              </figure>
              {/* One under the other, on a phone, the translation is what was asked for: it comes first. */}
              <figure className={`flex min-w-0 flex-col gap-2 ${now ? "max-xl:order-first" : ""}`} data-testid="translate-after">
                <figcaption className="text-xs text-muted">{labelOf(shown ?? wanted[0] ?? "")}</figcaption>
                {page("to")}
              </figure>
            </div>
            {now && shown && <Pronounce text={picked !== null ? plainOf(pickedText) : source.pieces.slice(0, 40).map((p, i) => plainOf(now[i] ?? p.text)).join("\n")} lang={shown} />}
            {!editor && <div className="flex flex-col gap-5">{settings}</div>}
          </div>
        ),
      }
    : null;

  const shellTurns: ShellTurn[] = turns.map((turn, i) => ({ id: `${turn.role}${i}`, role: turn.role, text: turn.text }));
  return (
    <>
      <input ref={picker} type="file" hidden accept={ACCEPT} onChange={(e) => void openFile([...(e.target.files ?? [])])} data-testid="translate-file" />
      <ToolShell
        ref={composer}
        name={tNames("translate")}
        turns={shellTurns}
        initialText={initialText}
        working={busy && !work ? <span className="inline-flex items-center gap-2 text-sm text-muted"><ThinkingIndicator size="sm" />{busy.what === "open" ? t("opening") : t("translating", { language: labelOf(busy.language ?? "") })}</span> : null}
        placeholder={adding ? tOld("glossaryPlaceholder") : source ? (now ? (picked !== null ? tOld("editPlaceholder") : t("pickFirst")) : t("notYet")) : tOld("placeholder")}
        sending={busy?.what === "run" || busy?.what === "edit"}
        holdSend={busy?.what === "open" || busy?.what === "make"}
        onSend={send}
        onStop={() => stopWork(abort.current)}
        onLengthChange={setLength}
        attach={{ accept: ACCEPT, label: t("openFile"), onFiles: (files) => void openFile(files) }}
        options={source ? [] : [
          <button key="file" type="button" disabled={busy !== null} onClick={() => picker.current?.click()} className={OPTION} data-testid="translate-open">
            <FolderUp className="h-3.5 w-3.5" aria-hidden="true" />
            {t("openFile")}
          </button>,
          <label key="language" className={OPTION}>
            <span className="sr-only">{t("languages")}</span>
            <select value={targets[0]} onChange={(e) => setTargets([e.target.value, ...targets.slice(1).filter((l) => l !== e.target.value)])} data-testid="translate-first-language" className="bg-transparent outline-none">
              {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
            </select>
          </label>,
        ]}
        empty={{
          heading: tOld("empty.heading"),
          why: t("why"),
          examples: [{ key: "a", label: tOld("empty.examples.a") }, { key: "b", label: tOld("empty.examples.b") }, { key: "c", label: tOld("empty.examples.c") }],
        }}
        footer={
          <>
            {adding && <ChosenBox label={tOld("glossaryAdding")} onClear={() => setAdding(null)} />}
            {!adding && picked !== null && now && <ChosenBox label={t("paragraph", { n: picked + 1 })} onClear={() => setPicked(null)} />}
            {busy === null && !adding && length > 0 && (source ? picked !== null && now ? <CostEstimateHint credits={editPrice.credits} /> : null : <CostEstimateHint credits={typedPrice.credits * Math.max(1, targets.length)} />)}
          </>
        }
        history={{
          open: historyOpen,
          onToggle: () => setHistoryOpen((v) => !v),
          onNew: () => { fresh(); composer.current?.focus(); },
          newLabel: t("new"),
          column: <ShellHistoryColumn rows={rows.map((r) => ({ id: r.id, title: r.title, status: relative(r.updatedAt) }))} activeId={id} onOpen={(rowId) => void openRow(rowId)} onRename={renameRow} onDelete={removeRow} onNavigate={() => { if (window.innerWidth < 768) setHistoryOpen(false); }} />,
        }}
        work={work}
        onCloseWork={fresh}
      />
    </>
  );
}
