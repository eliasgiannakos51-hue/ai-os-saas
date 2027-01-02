"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import Link from "next/link";
import { ArrowUp, LayoutGrid, Paperclip, Plus, Square } from "lucide-react";
import { useTranslations } from "next-intl";
import { takeSent } from "@/lib/my-stuff/send";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { VoiceInput } from "@/components/voice/voice-input";
import { VoiceDictation, type DictationHandle } from "@/components/voice/voice-dictation";
import { useVoiceAvailability } from "@/components/voice/voice-availability";
import { joinHeard } from "@/lib/voice/dictation";
import { SlashList, useSlash } from "@/components/skills/skill-slash";

/**
 * The chat's text box, owning its own keystrokes.
 *
 * WHAT WAS REPORTED. "When I type there is a visible delay before the
 * letters appear." Measured (input-latency.prodtest.mjs, Event Timing
 * API): with a 40-message thread open, p50 was 128ms and p95 192ms per
 * keystroke — because `input` lived in ChatWorkspace, so every letter
 * re-rendered the ENTIRE workspace: the thread, the sidebar, the header.
 * The memoised message bubbles skipped their markdown re-parse but the
 * reconciliation of the whole tree still ran, per key.
 *
 * Moving the input state HERE means a keystroke re-renders this component
 * alone. The parent gets the text exactly once, on send. For the two
 * places that need to write INTO the box from outside (the example
 * prompts on the empty screen, the mentor prefill), the parent uses the
 * imperative handle rather than owning the value — the classic
 * uncontrolled-with-a-handle trade, chosen deliberately: those writes
 * happen once per click, keystrokes happen constantly.
 */
export type ChatComposerHandle = {
  setText: (text: string) => void;
  focus: () => void;
};

export const ChatComposer = forwardRef<
  ChatComposerHandle,
  {
    sending: boolean;
    onSend: (text: string) => void;
    /** THE STOP BUTTON — V4.6. While a reply streams, the send button
     *  becomes this: one press aborts the request, keeps what has
     *  arrived, and hands the box back at once. The server charges only
     *  what was produced (api/chat/route.ts). */
    onStop?: () => void;
    initialText?: string;
    /** Extra lines rendered inside the form, under the box (the free-
     *  message counter, the large-message price). They re-render on THEIR
     *  changes, which are rare, not on keystrokes. */
    children?: React.ReactNode;
    /** A button drawn inside the field, after the microphone — the
     *  voice conversation's, «δεύτερο κουμπί δίπλα στο μικρόφωνο»
     *  (docs/MASTER.md, Μέρος 13.2). Drawn by the parent, which knows
     *  whether it can start. */
    beside?: React.ReactNode;
    /** A control drawn at the OTHER end of the field, immediately before
     *  the send button — Coding's own «Ισχύς» (the owner's message,
     *  2026-10-23): "δίπλα το κουμπί αποστολής". Positioned as its own
     *  sibling rather than inside a wrapper around send/stop, so neither
     *  button's own className changes — scripts/tests/conversation-
     *  design.test.mjs matches the send button's exact class string, and
     *  a wrapper would still satisfy it, but leaving the button alone is
     *  the smaller diff. Undrawn when omitted, every other field unchanged. */
    trailingBeside?: React.ReactNode;
    /** The box's placeholder; Chat's own when not given. The tool shell
     *  (components/shell/tool-shell.tsx) passes each tool's. */
    placeholder?: string;
    /** Called with the text's length on every keystroke, for a tool whose
     *  price depends on it (the estimate shown before sending). Chat does
     *  not pass it, so a keystroke there still re-renders this box alone. */
    onLengthChange?: (length: number) => void;
    /** Files given to the message (package 9): the «+» beside the grid,
     *  and files pasted into the box or dropped on it. Drawn only when
     *  given — Chat passes it behind the switch "chat-attachments". */
    attach?: { accept: string; label: string; onFiles: (files: File[]) => void };
    /** What the message carries, drawn above the text (the chips). */
    tray?: React.ReactNode;
    /** Send waits: a file is still being read. Enter does nothing either. */
    holdSend?: boolean;
    /** THE TWO SHAPES OF THE EDITOR'S FIELD (docs/design/approved/,
     *  components/shell/editor-shell.tsx, behind the switch "editor-shell").
     *  "chat" — the default — is this field exactly as every screen has it.
     *  "landing" is M00-Start.png: the text on top, and one row under it
     *  of «+», the tool's options (`beside`), the price (`trailingBeside`)
     *  and send. "inline" is 08-Site.png / 14-Image.png: one row of «+»,
     *  the selected piece (`leading`), the text, the price and send.
     *  Both are the SAME textarea and the SAME send button, re-flowed by
     *  class — never a second field and never a second filled button
     *  (scripts/tests/one-primary-action.test.mjs counts the tags). The
     *  All tools grid is not in either: the approved field has none, and
     *  the sidebar and the phone's tab bar both carry All tools. */
    shape?: "chat" | "landing" | "inline";
    /** The selected piece's chip: after «+» in the "inline" shape, a row
     *  of its own above the text in the "landing" one. */
    leading?: React.ReactNode;
    /** «/» lists the person's skills (components/skills/skill-slash.tsx). The Chat's alone. */
    slash?: boolean;
  }
>(function ChatComposer({ sending, onSend, onStop, initialText = "", children, beside, trailingBeside, placeholder, onLengthChange, attach, tray, holdSend = false, shape = "chat", leading, slash = false }, ref) {
  const editor = shape !== "chat";
  const t = useTranslations("dashboard.chat");
  const tRail = useTranslations("sidebar.rail");
  const [input, setInput] = useState(initialText);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  // WRITTEN WHILE IT IS SAID (components/voice/voice-dictation.tsx): where the
  // switch "chat-stage" is on, this field's microphone adds each sentence here
  // as it ends. What was typed or corrected meanwhile stays: a sentence is
  // added to what the field has, never written over it.
  const live = useVoiceAvailability().dictation;
  const voice = useRef<DictationHandle>(null);
  const [talking, setTalking] = useState(false), [settling, setSettling] = useState(false);
  const written = useRef(input);
  written.current = input;
  function hear(text: string) {
    const next = joinHeard(written.current, text);
    written.current = next;
    setInput(next);
    onLengthChange?.(next.length);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      resize(el);
      el.scrollTop = el.scrollHeight;
    });
  }

  // A pasted screenshot or a file dropped on the field is the same as one
  // chosen with «+»; text pasted is still text.
  function takeFiles(list: FileList | null | undefined): boolean {
    const files = Array.from(list ?? []);
    if (!attach || files.length === 0) return false;
    attach.onFiles(files);
    return true;
  }
  function handlePaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    if (takeFiles(e.clipboardData?.files)) e.preventDefault();
  }
  function handleDrop(e: DragEvent<HTMLDivElement>) {
    setDragging(false);
    if (takeFiles(e.dataTransfer?.files)) e.preventDefault();
  }

  function resize(el: HTMLTextAreaElement) {
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }

  // AN EMPTY EDITOR FIELD IS AS TALL AS WHAT IT SAYS. Chromium counts a
  // wrapped placeholder in scrollHeight (measured 2026-11-05: three lines
  // of Site's at 200px read 84px), so sizing the empty box to it means a
  // placeholder that runs to two lines on a phone is never cut in half —
  // in the one-row shape as well as the stacked one, whose min-h-16 was
  // the first answer to the same thing (5031899). Re-measured when the
  // words change and when the width does, in the next frame, so the
  // observer never sees the size it caused.
  useLayoutEffect(() => {
    if (!editor) return;
    const el = textareaRef.current;
    if (!el) return;
    const fit = () => {
      if (!el.value) resize(el);
    };
    fit();
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      requestAnimationFrame(fit);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [editor, placeholder]);

  // WORDS THAT WERE PUT IN IT and not typed: as tall as they are once they are really there. Measured before the value landed, a document sent
  // from My Stuff left the box at its empty height (seen 2027-01-02, scripts/tests/made-from.prodtest.mjs).
  useLayoutEffect(() => {
    if (input && textareaRef.current) resize(textareaRef.current);
  }, [input]);

  // WORDS SENT HERE FROM ANOTHER SCREEN (lib/my-stuff/send.ts, «Send to…»): in the
  // field as if they had been typed, once, and nothing is sent on before the person does.
  useEffect(() => {
    const sent = takeSent(window.location.pathname);
    if (!sent) return;
    setInput(sent);
    onLengthChange?.(sent.length);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      resize(el);
      el.focus();
      el.setSelectionRange(0, 0);
      el.scrollTop = 0;
    });
    // Once, as the field appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useImperativeHandle(ref, () => ({
    setText: (text: string) => {
      setInput(text);
      onLengthChange?.(text.length);
      const el = textareaRef.current;
      if (el) {
        // The value lands on the next render; resize after it has.
        requestAnimationFrame(() => {
          if (textareaRef.current) resize(textareaRef.current);
        });
        el.focus();
      }
    },
    focus: () => textareaRef.current?.focus(),
  }));

  function handleInput(e: ChangeEvent<HTMLTextAreaElement>) {
    setInput(e.target.value);
    onLengthChange?.(e.target.value.length);
    resize(e.target);
  }

  const named = useSlash(slash, input);
  function pickSkill(name: string) {
    const next = `/${name} `;
    written.current = next;
    setInput(next);
    onLengthChange?.(next.length);
    textareaRef.current?.focus();
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (settling) return;
    // Sent in the middle of a sentence: it is heard to its end first, so the
    // last words go with the message and not into the next one.
    if (!sending && talking && voice.current) {
      setSettling(true);
      await voice.current.finish();
      setSettling(false);
    }
    // Enter while a reply streams is a stop, not a queued second send: the
    // person wants the box back, and the fastest way to say so is the key
    // they already have their hand on.
    if (sending) {
      onStop?.();
      return;
    }
    const text = written.current.trim();
    if (!text || holdSend) return;
    setInput("");
    written.current = "";
    onLengthChange?.(0);
    if (textareaRef.current) {
      const el = textareaRef.current;
      el.style.height = "auto";
      // Emptied by the send: back to the placeholder's own height (above).
      if (editor) requestAnimationFrame(() => {
        if (!el.value) resize(el);
      });
    }
    onSend(text);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (named.list.length > 0) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); return named.move(e.key === "ArrowDown" ? 1 : -1); }
      if (e.key === "Escape") { e.preventDefault(); return named.close(); }
      if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") { e.preventDefault(); return pickSkill(named.list[named.at].name); }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void submit(e as unknown as FormEvent);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)}>
      {tray}
      <div
        // The editor's field draws its own frame (`.editor-field`,
        // globals.css) and lays the same children out in a row; the
        // textarea inside it drops the frame it carries in Chat.
        className={editor ? `editor-field flex flex-wrap items-center gap-1 p-1.5 ${dragging ? "ring-1 ring-foreground/60" : ""}` : "relative"}
        data-shape={editor ? shape : undefined}
        onDragOver={attach ? (e) => { if (e.dataTransfer?.types?.includes("Files")) { e.preventDefault(); setDragging(true); } } : undefined}
        onDragLeave={attach ? () => setDragging(false) : undefined}
        onDrop={attach ? handleDrop : undefined}
      >
        {slash && <SlashList list={named.list} at={named.at} onPick={(s) => pickSkill(s.name)} />}
        <textarea
          ref={textareaRef}
          {...(named.list.length > 0 ? { "aria-controls": "skill-slash", "aria-activedescendant": `skill-slash-${named.at}` } : {})}
          value={input}
          onChange={handleInput}
          onKeyDown={handleKeyDown}
          onPaste={attach ? handlePaste : undefined}
          placeholder={placeholder ?? t("composerPlaceholder")}
          rows={1}
          // max-h-40 (160px) was the whole complaint: a long message scrolled
          // inside a box a quarter the height of the thread above it. A
          // viewport-relative cap grows with the screen instead of
          // pinning the composer to one small absolute size.
          // THE SAME FIELD AS HOME'S (docs/CONTEXT.md, «ΣΥΝΟΜΙΛΙΑ»: «Το
          // πεδίο μένει κάτω, ίδιο με της αρχικής»): the controls sit on
          // a row under the text — voice bottom-left, send bottom-right —
          // so the text has the full width and never runs under a button.
          className={
            editor
              ? // The stacked shape's text is two lines tall: on a 390px
                // phone a tool's placeholder runs to two lines (Site's
                // does), and at one line it was cut in half (measured
                // 2026-11-05, scripts/tests/editor-shell.prodtest.mjs).
                `max-h-40 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent px-2 py-3 text-sm text-foreground outline-none placeholder:text-muted ${shape === "landing" ? "min-h-16 basis-full" : "min-h-[44px] min-w-[8rem]"}`
              : `focus-glow block max-h-[45vh] min-h-[6.5rem] w-full resize-none overflow-y-auto rounded-field border border-border bg-panel px-4 pb-14 pt-3.5 text-sm text-foreground outline-none placeholder:text-muted focus:border-foreground/60 ${dragging ? "ring-1 ring-foreground/60" : ""}`
          }
          // Not over open work (the one-row shape): there the page is what
          // the person came back to, and a field focused on arrival drew
          // its 2px ring round the field before anything was pressed
          // (ED2, 2026-11-05). The start screen and Chat still open on it.
          autoFocus={shape !== "inline"}
        />
        {/* The ground of the controls' row: a message longer than the box scrolls, and its lines went behind the icons (seen 2027-01-02). */}
        {!editor && <span aria-hidden="true" className="pointer-events-none absolute inset-x-px bottom-px h-[3.25rem] rounded-b-field bg-panel" />}
        {/* THE MICROPHONE SITS BESIDE THE BOX, NEVER INSTEAD OF IT, and
            what it produces lands in the textarea for the user to read
            and fix — it does not send. Renders nothing at all when the
            deployment has no transcription provider or the plan does not
            include voice (components/voice/voice-input.tsx). */}
        {/* THE GRID THAT OPENS ALL TOOLS (ΣΥΣΤΗΜΑ DESIGN §5, «Πεδίο κάτω,
            ίδιο παντού»), before the microphone. A link, so it opens in a
            new tab like any other and needs nothing from this component.
            The «+» after it gives the message a PDF or an image (package
            9), when the screen passes `attach`. */}
        <div
          className={`absolute bottom-2 start-2 flex items-center gap-1 ${talking ? "max-w-[calc(100%-4.5rem)]" : ""} ${editor ? "!static" : ""} ${shape === "inline" ? "order-first max-lg:-order-1" : ""} ${shape === "landing" ? "min-w-0 flex-1 flex-wrap" : ""}`}
        >
          {!editor && (
          <Link
            href="/dashboard/tools"
            aria-label={tRail("allTools")}
            title={tRail("allTools")}
            data-testid="composer-all-tools"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-item text-muted transition-colors duration-150 hover:bg-panel-hover hover:text-foreground"
          >
            <LayoutGrid className="h-4 w-4" aria-hidden="true" />
          </Link>
          )}
          {attach && (
            <>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                aria-label={attach.label}
                title={attach.label}
                data-testid="composer-attach"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-item text-muted transition-colors duration-150 hover:bg-panel-hover hover:text-foreground"
              >
                {editor ? <Plus className="h-4 w-4" aria-hidden="true" /> : <Paperclip className="h-4 w-4" aria-hidden="true" />}
              </button>
              <input
                ref={fileRef}
                type="file"
                accept={attach.accept}
                multiple
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                data-testid="composer-attach-input"
                onChange={(e) => {
                  takeFiles(e.target.files);
                  e.target.value = "";
                }}
              />
            </>
          )}
          {live ? <VoiceDictation ref={voice} disabled={sending} onText={hear} field={() => written.current} onBusy={setTalking} /> : <VoiceInput
            disabled={sending}
            onTranscript={(text) => {
              setInput((current) => (current.trim() ? `${current.trim()} ${text}` : text));
              const el = textareaRef.current;
              if (el) {
                requestAnimationFrame(() => {
                  if (textareaRef.current) {
                    resize(textareaRef.current);
                    textareaRef.current.focus();
                  }
                });
              }
            }}
          />}
          {beside}
        </div>
        {/* After the controls in the source, and `order-first` like them,
            so on one row it lands right after «+» (equal `order` keeps
            source order); in the stacked shape, where the controls are not
            first, it is a row of its own above the text. */}
        {editor && leading ? (
          // On a phone the chip is a row of its own, and the FIRST row —
          // above «+», the text and send (M14-Image.png).
          <div className={`order-first flex min-w-0 items-center ${shape === "landing" ? "basis-full px-1 pt-0.5" : "max-lg:-order-2 max-lg:basis-full"}`}>{leading}</div>
        ) : null}
        {trailingBeside && (
          <div className={`absolute bottom-2 end-14 flex items-center ${editor ? "!static shrink-0" : ""}`}>{trailingBeside}</div>
        )}
        {sending && onStop ? (
          <button
            type="button"
            onClick={onStop}
            aria-label={t("stop")}
            title={t("stop")}
            data-testid="chat-stop"
            className={`absolute bottom-2 end-2 flex h-11 w-11 items-center justify-center rounded-full border border-foreground/60 bg-panel text-foreground transition-all duration-200 hover:bg-foreground/15 ${editor ? "!static ms-auto shrink-0" : ""}`}
          >
            <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={sending || settling || holdSend || (!input.trim() && !talking)}
            aria-label={t("send")}
            className={`absolute bottom-2 end-2 flex h-11 w-11 items-center justify-center rounded-full bg-button text-button-ink transition-all duration-200 hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 ${editor ? "!static ms-auto shrink-0" : ""}`}
          >
            {sending || settling ? (
              <ThinkingIndicator size="sm" tone="inherit" />
            ) : (
              <ArrowUp className="h-4 w-4" />
            )}
          </button>
        )}
      </div>
      {children}
    </form>
  );
});
