"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AudioLines, ImagePlus, Mic, Send, Square, User } from "lucide-react";
import { MessageContent } from "@/components/chat/message-content";
import { useWords } from "@/components/assistant/words";
import type { Brain, Line } from "@/components/assistant/use-brain";
import { sentences, speakable } from "@/lib/assistant/speakable";

/** What it is doing now, in one or two words. */
export function useStateWords(brain: Brain): string {
  return useWords().state[brain.phase];
}

/** The words being heard or said, live: said ones bright, the rest still to come. */
export function Captions({ brain, big = false }: { brain: Brain; big?: boolean }) {
  const t = useTranslations("dashboard.assistant");
  const words = useStateWords(brain);
  const { caption, interim, phase } = brain;
  const line = caption
    ? <><span className="jv-said">{caption.text.slice(0, caption.said)}</span><span className="jv-unsaid">{caption.text.slice(caption.said)}</span></>
    : interim ? <span className="jv-main">{interim}</span>
    : phase === "sleeping" ? <span className="jv-soft">{t("callHint", { name: brain.name })}</span>
    : phase === "idle" ? <span className="jv-soft">{t("pressHint")}</span>
    : phase === "off" ? <span className="jv-soft">{t("startHint")}</span> : null;
  return (
    <div className={big ? "min-h-[84px] text-center" : "min-w-0"} data-testid="assistant-captions">
      <p className="jv-main text-xs font-semibold" role="status" data-testid="assistant-status">{words}</p>
      <p className={`mt-1 ${big ? "text-balance text-xl font-medium leading-snug md:text-2xl" : "line-clamp-2 text-[15px] leading-snug"}`}>{line}</p>
    </div>
  );
}

/** One line of the conversation, whoever said it. */
function Said({ brain, l }: { brain: Brain; l: Line }) {
  const t = useTranslations("dashboard.assistant");
  const locale = useLocale();
  return (
    <div className="jv-in flex gap-3" data-who={l.who} data-kind={l.kind}>
          {l.who === "you"
            ? <span className="jv-raised flex h-9 w-9 shrink-0 items-center justify-center rounded-full"><User className="h-4 w-4" aria-hidden="true" /></span>
            : <span className="jv-mark h-9 w-9 shrink-0" aria-hidden="true" />}
          <div className="min-w-0 flex-1">
            <p className="mb-1.5 text-[13px]"><span className="font-semibold">{l.who === "you" ? t("you") : brain.name}</span> <span className="jv-soft ms-1.5 text-xs">{new Date(l.at).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}</span></p>
            <div className={`rounded-card px-4 py-3 text-[15px] leading-relaxed ${l.who === "you" ? "jv-raised" : "jv-card"} ${l.kind === "error" ? "jv-hot" : ""}`}>
              {l.image && (
                // eslint-disable-next-line @next/next/no-img-element -- a blob on this device, not a file Next can size
                <img src={l.image} alt="" className="mb-2 max-h-44 rounded-item" />
              )}
              {l.who === "you" ? <p className="whitespace-pre-wrap break-words">{l.text}</p>
                : l.text ? <MessageContent content={l.text} />
                : <span className="flex gap-1.5 py-1.5" aria-label={t("state.thinking")}>{[0, 1, 2].map((i) => <span key={i} className="jv-dot" data-level="busy" style={{ animationDelay: `${i * 160}ms` }} />)}</span>}
            </div>
          </div>
        </div>
  );
}

/** A job for the computer, waiting for a yes. */
export function Confirm({ brain }: { brain: Brain }) {
  const t = useTranslations("dashboard.assistant");
  if (brain.askedGoal) return (
    <div className="jv-card jv-on jv-in space-y-3 p-4" data-testid="assistant-confirm">
      <p className="text-sm font-semibold">{t("team.ask", { count: brain.askedGoal.big ? brain.teamPrice.big : brain.teamPrice.usual })}</p>
      <div className="flex gap-2">
        <button type="button" onClick={() => void brain.startTeam(brain.askedGoal!.goal, brain.askedGoal!.big)} className="jv-go min-h-[44px] rounded-item px-5 text-sm" data-testid="assistant-confirm-send">{t("confirm")}</button>
        <button type="button" onClick={brain.cancelPending} className="jv-raised jv-press min-h-[44px] rounded-item px-4 text-sm">{t("computer.cancel")}</button>
      </div>
    </div>
  );
  if (!brain.pending) return null;
  return (
    <div className="jv-card jv-on jv-in space-y-3 p-4" data-testid="assistant-confirm">
          <p className="text-sm font-semibold">{t("computer.ask")}</p>
          <ol className="list-decimal space-y-1 ps-5 text-sm" aria-label={t("computer.steps")}>{brain.pending.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
          <div className="flex gap-2">
            <button type="button" onClick={() => void brain.runJob(brain.pending!)} className="jv-go min-h-[44px] rounded-item px-5 text-sm" data-testid="assistant-confirm-send">{t("confirm")}</button>
            <button type="button" onClick={brain.cancelPending} className="jv-raised jv-press min-h-[44px] rounded-item px-4 text-sm">{t("computer.cancel")}</button>
          </div>
        </div>
  );
}

/** The last thing asked and what came of it: what a room shows of the conversation, without taking the room. */
export function Exchange({ brain }: { brain: Brain }) {
  const from = brain.lines.map((l) => l.who).lastIndexOf("you");
  const lines = brain.lines.slice(Math.max(0, from));
  if (lines.length === 0 && !brain.pending && !brain.askedGoal) return null;
  return <div className="jv-card space-y-5 p-4" data-testid="assistant-history" aria-live="polite">{lines.map((l) => <Said key={l.id} brain={brain} l={l} />)}<Confirm brain={brain} /></div>;
}

/** The conversation; the newest line stays in sight. */
export function Conversation({ brain }: { brain: Brain }) {
  const end = useRef<HTMLDivElement>(null);
  const last = brain.lines[brain.lines.length - 1];
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [brain.lines.length, last?.text.length, brain.pending]);
  return (
    <div className="space-y-5" data-testid="assistant-history" aria-live="polite">
      {brain.lines.map((l) => (
        <Said key={l.id} brain={brain} l={l} />
      ))}
      <Confirm brain={brain} />
      <div ref={end} />
    </div>
  );
}

/** What it is saying, or said last, in one line; a press opens the conversation. */
export function LastWords({ brain, onOpen }: { brain: Brain; onOpen: () => void }) {
  const words = useStateWords(brain);
  const last = [...brain.lines].reverse().find((l) => l.who === "assistant" && l.text);
  const text = brain.caption?.text ?? (brain.interim || (last ? sentences(speakable(last.text))[0] : "")) ?? "";
  return (
    <button type="button" onClick={onOpen} data-testid="assistant-last-words" className="jv-card jv-press mb-2 flex min-h-[44px] w-full items-center gap-3 px-4 py-2 text-start text-sm">
      <span className="jv-main shrink-0 text-xs font-semibold">{words}</span><span className="min-w-0 flex-1 truncate">{text}</span>
    </button>
  );
}

/** The one field and the one microphone, under every screen. */
export function Composer({ brain }: { brain: Brain }) {
  const t = useTranslations("dashboard.assistant");
  const [text, setText] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const busy = brain.phase === "speaking" || brain.phase === "thinking" || brain.phase === "working";
  const hearing = brain.phase === "listening";
  const submit = () => {
    const said = text.trim();
    if (!said) return;
    setText("");
    // With the screen or the camera open, a question is about what it shows.
    if (brain.sight.open) void brain.look(brain.sight.open, said);
    else void brain.run(said);
  };
  return (
    <div>
      {brain.notice && <p className="jv-hot mb-2 text-sm" role="alert" data-testid="assistant-notice">{brain.notice}</p>}
      <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="jv-field flex items-end gap-1 p-1.5" data-testid="assistant-composer">
        <span className={`flex h-11 w-11 shrink-0 items-center justify-center ${hearing || brain.phase === "speaking" ? "jv-main" : "jv-soft"}`} aria-hidden="true"><AudioLines className="h-5 w-5" /></span>
        <textarea
          value={text} rows={1} maxLength={4000} data-testid="assistant-input"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
          placeholder={t("typePlaceholder")} aria-label={t("typePlaceholder")}
          className="max-h-32 min-h-[44px] min-w-0 flex-1 resize-none bg-transparent py-2.5 text-[15px] outline-none [field-sizing:content]"
        />
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) { void brain.lookAtFile(f, text.trim() || t("aboutPicture")); setText(""); } }} />
        <button type="button" onClick={() => file.current?.click()} aria-label={t("attach")} title={t("attach")} className={`jv-soft jv-press h-11 w-11 shrink-0 ${busy ? "hidden sm:flex" : "flex"} items-center justify-center rounded-item`}><ImagePlus className="h-5 w-5" aria-hidden="true" /></button>
        {busy && <button type="button" onClick={() => void brain.stop()} aria-label={t("stop")} title={t("stop")} data-testid="assistant-stop" className="jv-raised jv-press flex h-11 w-11 shrink-0 items-center justify-center rounded-item"><Square className="h-4 w-4" aria-hidden="true" /></button>}
        <button type="button" onClick={brain.on ? brain.talk : () => void brain.start()} aria-label={t("talk")} title={t("talk")} aria-pressed={hearing} data-testid="assistant-talk" className={`jv-raised jv-press flex h-11 w-11 shrink-0 items-center justify-center rounded-item ${hearing ? "jv-on" : ""}`}><Mic className="h-5 w-5" aria-hidden="true" /></button>
        <button type="submit" disabled={!text.trim()} aria-label={t("send")} data-testid="assistant-send" className="jv-go flex h-11 w-11 shrink-0 items-center justify-center rounded-item"><Send className="h-5 w-5" aria-hidden="true" /></button>
      </form>
    </div>
  );
}
