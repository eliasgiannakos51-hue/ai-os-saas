"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { arrived } from "@/lib/origin/carry";
import { useLocale, useTranslations } from "next-intl";
import { ChevronDown, FileDown, FilePlus2, Headphones, PenLine } from "lucide-react";
import { useToast } from "@/components/toast/toast-context";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { saveFileResponse } from "@/components/ui/download-pdf-button";
import { CostEstimateHint, useCostEstimate } from "@/components/credits/cost-estimate";
import { ToolShell, ChosenBox, OPTION, ACTION, workIsBeside, type ShellTurn } from "@/components/shell/tool-shell";
import { useEditorShell } from "@/components/shell/editor-shell-context";
import { ShellHistoryColumn } from "@/components/shell/shell-history-column";
import { DocumentPdfButton } from "@/components/documents/document-pdf-button";
import { DocumentPage, type PageHands, type PickedPart } from "@/components/documents/document-page";
import { useHandSave } from "@/components/shell/use-hand-save";
import { together } from "@/lib/team/merge";
import { ClientLinkMenu } from "@/components/client-link/client-link-menu";
import { VersionsMenu } from "@/components/shell/versions-menu";
import { TranslateButton } from "@/components/translate/translate-button";
import type { ChatComposerHandle } from "@/components/chat/chat-composer";
import { htmlToBlocks, type PdfBlock } from "@/lib/pdf/blocks";
import { createClient } from "@/lib/supabase/client";
import { ACCEPTED_ATTACHMENT_IMAGE_TYPES, CREATE_ATTACHMENT_BUCKET, MAX_ATTACHMENT_IMAGE_BYTES, buildAttachmentImagePath } from "@/lib/create-attachment-image";
import { WorkController, stopWork } from "@/lib/work/client";
import {
  DOC_KINDS,
  MAX_DOC_DESCRIPTION_CHARS,
  MAX_DOC_INSTRUCTION_CHARS,
  blockText,
  blocksToHtml,
  docEditEstimateInputChars,
  sectionsOf,
  docEstimateInputChars,
  type DocKind,
} from "@/lib/documents/writer";

export type WrittenDocRow = { id: string; title: string; blocks: PdfBlock[]; updatedAt: string };
type Open = { id: string; title: string; blocks: PdfBlock[] };

/**
 * DOCUMENT IN THE SHELL (MASTER 16, package 14), behind the switch
 * "document-writer": «παίρνω έγγραφο από περιγραφή, αλλάζω μία παράγραφο με
 * λόγια, και το κατεβάζω σε Word και PDF».
 *
 * The first thing said in the field writes a document
 * (/api/documents/generate); while one is open, what is said next changes
 * it (/api/documents/[id]/edit) — the whole of it, or, with a box pressed,
 * that paragraph alone. The document opens beside the conversation as its
 * blocks, with Word, PDF and the editor on top. Three options under the
 * field: what kind of document, what was written before, a new one.
 */
export function DocumentsShell({
  initialOpenId = null,
  docs,
  translate = false,
  initialText,
  stage = false,
  client = false,
  listen = false,
}: {
  initialOpenId?: string | null;
  docs: WrittenDocRow[];
  /** The switch "translate" (package 28). */
  translate?: boolean;
  /** A quick-job tile's example text, dropped into the field unsent (lib/nav/quick-jobs.ts). */
  initialText?: string;
  /** The switch "document-stage": the approved page (components/documents/document-page.tsx). */
  stage?: boolean;
  /** «Στον πελάτη» (the switch "client-link", components/client-link/client-link-menu.tsx). */
  client?: boolean;
  /** «Άκου μια σύνοψη» (the switch "listen-doc", with the voices there). */
  listen?: boolean;
}) {
  const t = useTranslations("dashboard.documents.writer"), tListen = useTranslations("dashboard.speech");
  const tPage = useTranslations("dashboard.documents.page");
  // The approved editor layout (the switch "editor-shell"): the Word file
  // is the bar's one white button there, instead of an icon among the rest.
  const editor = useEditorShell();
  const tShell = useTranslations("dashboard.toolShell");
  const tNames = useTranslations("dashboard.tools.names");
  const tSteps = useTranslations("aiSteps");
  const locale = useLocale();
  const router = useRouter();
  const { addToast } = useToast();
  const composerRef = useRef<ChatComposerHandle>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [kind, setKind] = useState<DocKind>("free");
  const [choosing, setChoosing] = useState(false);
  const [length, setLength] = useState(0);
  const [running, setRunning] = useState(false);
  const [turns, setTurns] = useState<{ id: string; role: "user" | "tool"; text: string; doc?: Open }[]>([]);
  const [open, setOpenDoc] = useState<Open | null>(() => {
    const asked = initialOpenId ? docs.find((d) => d.id === initialOpenId) : undefined;
    return asked ? { id: asked.id, title: asked.title, blocks: asked.blocks } : null;
  });
  const [box, setBox] = useState<number | null>(null);
  const [pane, setPane] = useState<"doc" | null>(() => (open ? "doc" : null));
  const [exporting, setExporting] = useState(false);
  // THE PAGE (`stage`). The part a change by words is about, and a number that
  // changes when the page must take new words in: another document, an answer, an older version.
  const [part, setPart] = useState<PickedPart | null>(null);
  const [revision, setRevision] = useState(0);
  // Each document as it is now, by id: the page's own list and a card of the
  // conversation both hold what it was, and opening one must not bring that back.
  const newest = useRef(new Map<string, Open>());
  /** What the account has of each, as far as this page knows: what its next save is made from. */
  const account = useRef(new Map<string, { rev: number; html: string }>());
  const given = (d: Open) => account.current.set(d.id, { rev: account.current.get(d.id)?.rev ?? -1, html: blocksToHtml(d.blocks) });
  const hands = useRef<PageHands>(null), openNow = useRef<string | null>(null);
  openNow.current = open?.id ?? null;
  const { saving, later: saveLater, now: saveNow, clear: clearSaving } = useHandSave<{ title: string; html: string }>(async (id, value) => {
    let html = value.html, from = account.current.get(id) ?? { rev: -1, html: value.html };
    for (let n = 0; n < 5; n++) {
      const res = await fetch(`/api/documents/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: value.title, content: { html }, rev: from.rev }), keepalive: html.length < 60_000 });
      if (res.ok) {
        const d = (await res.json().catch(() => null)) as { rev?: number; html?: string } | null;
        account.current.set(id, { rev: d?.rev ?? -1, html: d?.html ?? html });
        return true;
      }
      // THE TEAM WRITES IT TOO (docs/QUEUE.md CO51.1), and somebody was first: theirs goes in around what is typed here, and it is sent again.
      const now = res.status === 409 ? ((await res.json().catch(() => null)) as { rev?: number; html?: string } | null) : null;
      if (typeof now?.html !== "string" || typeof now.rev !== "number") return false;
      html = together(from.html, html, now.html);
      if (openNow.current === id && hands.current?.put(together(from.html, hands.current.read(), now.html))) {
        const blocks = htmlToBlocks(hands.current.read());
        setOpenDoc((d) => (d?.id === id ? { ...d, blocks } : d));
        newest.current.set(id, { id, title: value.title, blocks });
      }
      from = { rev: now.rev, html: now.html };
      account.current.set(id, from);
    }
    return false;
  }, 900);
  const setOpen = (next: Open | null) => {
    if (stage) void saveNow();
    if (next && !account.current.has(next.id)) given(next);
    setOpenDoc(next && stage ? (newest.current.get(next.id) ?? next) : next);
    setBox(null);
    setPart(null);
    setRevision((v) => v + 1);
    clearSaving();
  };
  /** A change by hand: the words are on the page already; this keeps them,
   *  written out from their blocks, so no browser's own markup is stored. */
  function typed(change: { title?: string; html?: string }) {
    if (!open) return;
    if (!account.current.has(open.id)) given(open);
    const next: Open = { ...open, ...(change.title === undefined ? {} : { title: change.title }), ...(change.html === undefined ? {} : { blocks: htmlToBlocks(change.html) }) };
    setOpenDoc(next);
    newest.current.set(open.id, next);
    saveLater(open.id, { title: next.title, html: blocksToHtml(next.blocks) });
  }
  async function addPicture(file: File): Promise<string | null> {
    if (!(ACCEPTED_ATTACHMENT_IMAGE_TYPES as readonly string[]).includes(file.type) || file.size > MAX_ATTACHMENT_IMAGE_BYTES) {
      addToast(tPage("pictureRefused"), "error");
      return null;
    }
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    const path = user ? buildAttachmentImagePath(user.id, file.name) : null;
    const { error } = path ? await supabase.storage.from(CREATE_ATTACHMENT_BUCKET).upload(path, file, { contentType: file.type }) : { error: true };
    if (error) addToast(tPage("pictureFailed"), "error");
    return error ? null : path;
  }
  /** A document deleted from the list: its versions and its pictures go with it (src/app/api/documents/[id]/route.ts). */
  async function removeDocument(id: string) {
    const gone = await fetch(`/api/documents/${id}`, { method: "DELETE" }).then((r) => r.ok).catch(() => false);
    if (!gone) {
      addToast(t("errors.failed"), "error");
      return;
    }
    newest.current.delete(id);
    if (open?.id === id) {
      setOpen(null);
      setPane(null);
    }
    router.refresh();
  }
  async function blank() {
    if (running) return;
    setRunning(true);
    try {
      const res = await fetch("/api/documents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: tPage("blankTitle") }) });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.id) {
        addToast(t("errors.failed"), "error");
        return;
      }
      setOpen({ id: String(body.id), title: tPage("blankTitle"), blocks: [] });
      setPane("doc");
      router.refresh();
    } catch {
      addToast(t("errors.failed"), "error");
    } finally {
      setRunning(false);
    }
  }
  // THE [◧] COLUMN, remembered per device — same key shape as
  // Chat's own (components/chat/chat-workspace.tsx, components/chat/conversation-column.tsx).
  const [historyOpen, setHistoryOpen] = useState(false);
  useEffect(() => {
    try {
      setHistoryOpen(window.localStorage.getItem("ionexa.documentsHistoryColumn") === "open");
    } catch {
      /* private window or storage off: closed, which is the default */
    }
  }, []);
  function toggleHistory() {
    setHistoryOpen((isOpen) => {
      const next = !isOpen;
      try {
        window.localStorage.setItem("ionexa.documentsHistoryColumn", next ? "open" : "closed");
      } catch {
        /* nothing to persist to; the toggle still works for this visit */
      }
      return next;
    });
  }

  const editing = Boolean(open);
  const estimate = useCostEstimate("documentGenerate", { inputChars: docEstimateInputChars(length) });
  const editEstimate = useCostEstimate(box === null ? "documentEdit" : "documentBlockEdit", { inputChars: open ? docEditEstimateInputChars(open.blocks, length) : 0 });

  // Literal keys, so the message slicer can bound them.
  const kindNames: Record<DocKind, string> = useMemo(
    () => ({
      free: t("kinds.free"),
      offer: t("kinds.offer"),
      letter: t("kinds.letter"),
      cv: t("kinds.cv"),
      report: t("kinds.report"),
      invoice: t("kinds.invoice"),
      script: t("kinds.script"),
    }),
    [t]
  );

  function say(role: "user" | "tool", text: string, doc?: Open) {
    setTurns((prev) => [...prev, { id: `${role}${prev.length}`, role, text, doc }]);
  }

  function refusal(code: string): string {
    switch (code) {
      case "too_short": return t("errors.tooShort");
      case "too_long": return t("errors.tooLong");
      case "insufficient_credits": return t("errors.insufficient");
      case "rate_limited": return t("errors.rateLimited");
      case "ai_unavailable":
      case "not_configured": return t("errors.unavailable");
      case "unusable": return t("errors.unusable");
      case "not_included": return t("errors.notIncluded");
      case "not_saved": return t("errors.notSaved");
      case "bad_block": return tShell("box.lost");
      default: return t("errors.failed");
    }
  }

  async function write(description: string) {
    if (running) return;
    // Said over an empty page, it fills that page: the empty one goes once the written one is there.
    const emptyPage = stage && open && !open.blocks.some((b) => blockText(b).trim()) ? open.id : null;
    say("user", description);
    setRunning(true);
    const controller = new WorkController();
    abortRef.current = controller;
    try {
      const response = await fetch("/api/documents/generate", {
        method: "POST",
        headers: controller.headers({ "Content-Type": "application/json" }),
        signal: controller.signal,
        body: JSON.stringify({ description: description.slice(0, MAX_DOC_DESCRIPTION_CHARS), kind, locale }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.ok) {
        say("tool", refusal(String(body?.code ?? "")));
        return;
      }
      const made: Open = { id: String(body.id), title: String(body.title), blocks: body.blocks as PdfBlock[] };
      say("tool", t("done", { title: made.title }), made);
      arrived({ kind: "document", id: made.id }, description);
      if (emptyPage) await fetch(`/api/documents/${emptyPage}`, { method: "DELETE" }).catch(() => null);
      setOpen(made);
      setPane("doc");
      router.refresh();
    } catch {
      say("tool", controller.signal.aborted ? tSteps("stopped") : t("errors.failed"));
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setRunning(false);
    }
  }

  async function change(instruction: string, at: PickedPart | null = part): Promise<boolean> {
    if (running || !open) return false;
    say("user", instruction);
    setRunning(true);
    const controller = new WorkController();
    abortRef.current = controller;
    try {
      // The model is shown the stored document: what was typed goes there first.
      if (stage && !(await saveNow())) {
        say("tool", tPage("notSaved"));
        return false;
      }
      const response = await fetch(`/api/documents/${open.id}/edit`, {
        method: "POST",
        headers: controller.headers({ "Content-Type": "application/json" }),
        signal: controller.signal,
        body: JSON.stringify({ instruction: instruction.slice(0, MAX_DOC_INSTRUCTION_CHARS), ...(stage && at ? { from: at.from, to: at.to } : box === null ? {} : { blockIndex: box }) }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.ok) {
        say("tool", refusal(String(body?.code ?? "")));
        return false;
      }
      const changed: Open = { id: open.id, title: String(body.title), blocks: body.blocks as PdfBlock[] };
      say("tool", stage && at ? tPage("partChanged", { name: at.name || tPage("start") }) : box === null ? t("changed") : t("blockChanged", { n: box + 1 }), changed);
      if (stage) {
        newest.current.set(changed.id, changed);
        given(changed);
        // The same part stays picked, as long as it now is.
        if (at) setPart({ ...at, to: at.to + changed.blocks.length - open.blocks.length });
        setRevision((v) => v + 1);
      }
      // The same box stays chosen: the next words are usually about it.
      setOpenDoc(changed);
      setPane("doc");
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

  async function exportDocx(id: string) {
    if (exporting) return;
    setExporting(true);
    try {
      if (stage && !(await saveNow())) {
        addToast(tPage("notSaved"), "error");
        return;
      }
      const res = await fetch(`/api/documents/${id}/docx`);
      if (!res.ok) {
        addToast(t("errors.exportFailed"), "error");
        return;
      }
      saveFileResponse(await res.blob(), res, "document.docx");
    } catch {
      addToast(t("errors.exportFailed"), "error");
    } finally {
      setExporting(false);
    }
  }

  // THE EDITOR LAYOUT'S TAG (the switch "editor-shell", 11-Document.png):
  // what the screen knows for certain about the open document — how many
  // words it has, counted as the reader's language divides words
  // (Intl.Segmenter), so a Chinese or Japanese document is not one "word"
  // per paragraph.
  const wordCount = useMemo(() => {
    if (!editor || !open) return null;
    const text = open.blocks.map((block) => (block.kind === "rule" ? "" : blockText(block))).join(" ");
    const segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter(locale, { granularity: "word" }) : null;
    if (!segmenter) return text.split(/\s+/).filter(Boolean).length;
    let n = 0;
    for (const piece of segmenter.segment(text)) if (piece.isWordLike) n++;
    return n;
  }, [editor, open, locale]);

  const shellTurns: ShellTurn[] = turns.map((turn) =>
    turn.doc
      ? {
          id: turn.id,
          role: turn.role,
          text: turn.text,
          card: {
            title: turn.doc.title,
            open: pane === "doc" && open?.id === turn.doc.id,
            onOpen: () => {
              if (!stage || open?.id !== turn.doc!.id) setOpen(turn.doc!);
              setPane("doc");
            },
          },
        }
      : { id: turn.id, role: turn.role, text: turn.text }
  );

  const work =
    pane === "doc" && open
      ? {
          title: open.title,
          status: wordCount === null ? undefined : t("words", { count: wordCount }),
          primary: { label: t("word"), icon: <FileDown className="h-4 w-4" aria-hidden="true" />, onClick: () => void exportDocx(open.id), disabled: exporting, busy: exporting },
          actions: (
            <>
              {!editor && (
              <button type="button" onClick={() => exportDocx(open.id)} disabled={exporting} aria-label={t("word")} title={t("word")} data-testid="document-docx" className={ACTION}>
                <FileDown className="h-4 w-4" aria-hidden="true" />
              </button>
              )}
              <DocumentPdfButton documentId={open.id} before={stage ? saveNow : undefined} />
              {translate && <TranslateButton kind="document" id={open.id} actionClassName={ACTION} openHref={(id) => `/dashboard/documents/${id}`} />}
              {listen && (
                <Link href={`/dashboard/audio?from=document:${open.id}`} aria-label={tListen("listen")} title={tListen("listen")} data-testid="document-listen" className={ACTION}>
                  <Headphones className="h-4 w-4" aria-hidden="true" />
                </Link>
              )}
              {client && <ClientLinkMenu kind="document" id={open.id} before={stage ? saveNow : undefined} credits={editEstimate.credits} disabled={running} onUse={(c) => change(c.body, sectionsOf(open.blocks).find((s) => c.part !== "" && (c.partName ? s.name === c.partName : s.from === Number(c.part))) ?? null)} />}
              {stage && (
                <VersionsMenu
                  tool="document"
                  id={open.id}
                  before={saveNow}
                  disabled={running}
                  onRestored={(content, title) => {
                    const html = (content as { html?: unknown } | null)?.html;
                    const back: Open = { id: open.id, title: title || open.title, blocks: htmlToBlocks(typeof html === "string" ? html : "") };
                    newest.current.set(back.id, back);
                    given(back);
                    setOpenDoc(back);
                    setPart(null);
                    setRevision((v) => v + 1);
                  }}
                />
              )}
              {!stage && <Link href={`/dashboard/documents/${open.id}`} aria-label={t("openEditor")} title={t("openEditor")} data-testid="document-open-editor" className={ACTION}>
                <PenLine className="h-4 w-4" aria-hidden="true" />
              </Link>}
            </>
          ),
          body: stage ? (
            <DocumentPage
              html={blocksToHtml(open.blocks)}
              revision={revision}
              title={open.title}
              onTitle={(title) => typed({ title })}
              onChange={(html) => typed({ html })}
              picked={part}
              onPick={setPart}
              hands={hands}
              addPicture={addPicture}
              disabled={running}
              extra={
                <p role="status" data-testid="doc-saved" data-state={saving ?? "none"} className={`min-h-4 text-center text-xs ${saving === "failed" ? "text-danger" : "text-muted"}`}>
                  {saving === "saving" ? tPage("saving") : saving === "saved" ? tPage("saved") : saving === "failed" ? tPage("notSaved") : tPage("hint")}
                </p>
              }
            />
          ) : (
            // THE PAGE, CENTRED ON THE STAGE in the editor layout
            // (11-Document.png, `.paper`: at most 740px, white, the ink on
            // it); the blocks as they always were under the old shell.
            <div data-testid="doc-page" className={editor ? "doc-paper" : undefined}>
              <p className={`mb-3 text-xs ${editor ? "text-button-ink/70" : "text-muted"}`}>{t("boxHint")}</p>
              <ol className="space-y-2">
                {open.blocks.map((block, index) => (
                  <li key={index} className={editor ? "relative" : undefined}>
                    {/* THE SELECTED PARAGRAPH'S LABEL (11-Document.png,
                        the editor layout only): the same "<name> ·
                        selected" text the Site picker draws over its box
                        (tShell("editor.selectedTag")), placed above this
                        paragraph instead, since there is no sandboxed
                        iframe here to post it into — the block IS the
                        page's own DOM. */}
                    {editor && box === index && block.kind !== "rule" && (
                      <span
                        data-testid="doc-box-selected-label"
                        className="absolute -top-2.5 start-3 rounded-full bg-button-ink px-2 py-0.5 text-[11px] font-semibold leading-none text-paper"
                      >
                        {tShell("editor.selectedTag", { name: t("block", { n: index + 1 }) })}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(event) => {
                        if (!("runs" in block)) return;
                        setBox((v) => (v === index ? null : index));
                        // In the editor layout the field is under the page
                        // on a phone too, so the page stays; and the field
                        // is focused only from the keyboard (detail 0), so
                        // a press does not draw its ring or open a phone's
                        // keyboard over the page.
                        if (!editor && !workIsBeside()) setPane(null);
                        if (!editor || event.detail === 0) composerRef.current?.focus();
                      }}
                      aria-pressed={box === index}
                      data-testid="doc-box"
                      data-kind={block.kind}
                      className={
                        editor
                          ? `block min-h-[44px] w-full rounded-item px-3 py-2 text-start ${box === index ? "bg-button-ink/5 ring-2 ring-button-ink" : "hover:bg-button-ink/5"}`
                          : `block min-h-[44px] w-full rounded-item px-3 py-2 text-start ${box === index ? "bg-panel-hover ring-1 ring-foreground" : "hover:bg-panel-hover"}`
                      }
                    >
                      {block.kind === "heading" ? (
                        <span className={`block font-semibold ${editor ? "text-button-ink" : "text-foreground"} ${block.level === 1 ? "text-lg" : "text-base"}`}>{blockText(block).replace(/\*/g, "")}</span>
                      ) : block.kind === "listItem" ? (
                        <span className={`flex gap-2 text-sm ${editor ? "text-button-ink" : "text-body"}`}>
                          <span className={editor ? "text-button-ink/70" : "text-muted"}>{block.marker}</span>
                          <span>{block.runs.map((r) => r.text).join("")}</span>
                        </span>
                      ) : block.kind === "table" || block.kind === "image" ? (
                        <span className={`block whitespace-pre-line text-sm leading-relaxed ${editor ? "text-button-ink" : "text-body"}`}>{blockText(block)}</span>
                      ) : block.kind === "rule" ? (
                        <span className={`block h-px ${editor ? "bg-button-ink/15" : "bg-border"}`} />
                      ) : (
                        <span className={`block text-sm leading-relaxed ${editor ? "text-button-ink" : "text-body"}`}>{block.runs.map((r) => r.text).join("")}</span>
                      )}
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          ),
        }
      : null;

  return (
    <ToolShell
      ref={composerRef}
      name={tNames("document")}
      initialText={initialText}
      turns={shellTurns}
      working={
        running ? (
          <span className="inline-flex items-center gap-2 text-xs text-muted">
            <ThinkingIndicator size="sm" />
            {editing ? t("changing") : t("writing")}
          </span>
        ) : null
      }
      placeholder={stage && editing && part ? (editor ? tShell("editor.changeThis") : tShell("box.placeholder", { name: part.name || tPage("start") })) : editing && box !== null ? (editor ? tShell("editor.changeThis") : tShell("box.placeholder", { name: t("block", { n: box + 1 }) })) : editing ? t("changePlaceholder") : t("placeholder")}
      sending={running}
      onSend={(text) => void (editing && !(stage && !open?.blocks.some((b) => blockText(b).trim())) ? change(text) : write(text))}
      onStop={() => stopWork(abortRef.current)}
      onLengthChange={setLength}
      // Once a document is open its kind is fixed (the option is disabled
      // then), so in the editor layout it leaves the field, which is then
      // the approved one row (11-Document.png). It comes back with «New».
      options={editor && editing ? [] : [
        <span key="kind" className="relative">
          <button type="button" onClick={() => setChoosing((v) => !v)} aria-expanded={choosing} disabled={editing} data-testid="document-kind" className={`${OPTION} disabled:opacity-40`}>
            {kindNames[kind]}
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          {choosing && (
            <div role="listbox" aria-label={t("kind")} className="surface absolute bottom-full start-0 z-10 mb-2 w-56 space-y-1">
              {DOC_KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  role="option"
                  aria-selected={k === kind}
                  onClick={() => {
                    setKind(k);
                    setChoosing(false);
                  }}
                  className={`block min-h-[44px] w-full rounded-item px-2 text-start text-sm ${k === kind ? "bg-panel-hover text-foreground" : "text-muted hover:text-foreground"}`}
                >
                  {kindNames[k]}
                </button>
              ))}
            </div>
          )}
        </span>,
        ...(stage && !editing
          ? [
              <button key="blank" type="button" onClick={() => void blank()} disabled={running} data-testid="document-blank" className={OPTION}>
                <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
                {tPage("blank")}
              </button>,
            ]
          : []),
      ]}
      empty={{
        heading: t("empty.heading"),
        examples: [
          { key: "offer", label: t("empty.examples.offer") },
          { key: "cv", label: t("empty.examples.cv") },
          { key: "letter", label: t("empty.examples.letter") },
        ],
      }}
      history={{
        open: historyOpen,
        onToggle: toggleHistory,
        onNew: () => {
          setOpen(null);
          setPane(null);
          composerRef.current?.focus();
        },
        newLabel: t("new"),
        column: (
          <ShellHistoryColumn
            rows={docs.map((row) => ({ id: row.id, title: row.title }))}
            activeId={open?.id ?? null}
            onOpen={(id) => {
              const row = docs.find((d) => d.id === id);
              if (!row) return;
              setOpen({ id: row.id, title: row.title, blocks: row.blocks });
              setPane("doc");
            }}
            onDelete={removeDocument}
            onNavigate={() => {
              if (typeof window !== "undefined" && window.innerWidth < 768) toggleHistory();
            }}
          />
        ),
      }}
      footer={
        <>
          {stage && editing && part && <ChosenBox label={part.name || tPage("start")} onClear={() => setPart(null)} />}
          {editing && box !== null && <ChosenBox label={t("block", { n: box + 1 })} onClear={() => setBox(null)} />}
          {!running && length > 0 ? <CostEstimateHint credits={editing ? editEstimate.credits : estimate.credits} /> : null}
        </>
      }
      work={work}
      onCloseWork={() => setPane(null)}
    />
  );
}
