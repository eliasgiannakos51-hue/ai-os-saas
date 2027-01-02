"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { X, Mic } from "lucide-react";
import { useToast } from "@/components/toast/toast-context";
import { useCredits } from "@/components/credits/credits-context";
import { useChatFailureWords } from "@/components/chat/use-chat-failure-words";
import { readNdjsonStream } from "@/lib/ndjson-stream";
import { useRecorder } from "@/components/voice/use-recorder";
import { useSight } from "@/components/voice/use-sight";
import { VoiceSight } from "@/components/voice/voice-sight";
import { uploadChatImages } from "@/lib/chat/attach-client";
import type { ChatAttachment } from "@/lib/chat/attachment-types";
import { useAudioLevel, type AudioLevelSource } from "@/components/voice/use-audio-level";
import { VoiceOrb } from "@/components/voice/voice-orb";
import { useVoiceAvailability } from "@/components/voice/voice-availability";
import { useVoiceErrorText } from "@/components/voice/use-voice-error-text";
import { MAX_SPEAK_CHARS } from "@/lib/voice/voice-pricing";
import { readReading } from "@/lib/voice/reading";
import type { VoiceState } from "@/lib/voice/voice-visual";
import { resolveBrowserTimeZone } from "@/lib/agents/cron-expression";

/**
 * PRESS ONCE, TALK, IT ANSWERS, KEEP GOING (#2).
 *
 * The loop is: listening -> thinking -> speaking -> listening. Each turn
 * ends by itself on silence (lib/voice/voice-config.ts's SILENCE rules);
 * the whole thing ends when the user closes it. There is no wake word
 * and no listening between turns — the microphone opens for a turn and
 * closes at the end of it, which is what makes "is it listening?" a
 * question the orb can answer truthfully.
 *
 * INTERRUPTION. Tapping anywhere while it is speaking stops the playback
 * and starts listening immediately. That is the difference between a
 * conversation and a pair of monologues, and it is the one interaction
 * people try within the first ten seconds.
 *
 * THE TRANSCRIPT IS ON SCREEN THE WHOLE TIME. Voice is an addition to
 * the text, never a replacement for it: somebody who mishears, or who
 * turns the sound off halfway through, still has the exchange in front
 * of them.
 *
 * WHAT THIS IS NOT: streaming speech-to-text. The clip is recorded,
 * ended by silence, then transcribed — the provider used here is a
 * batch transcription API, not a realtime socket. That costs one round
 * trip per turn and is stated rather than hidden, because the latency
 * budget in the brief (<1.5s) is a claim about a path this environment
 * cannot measure.
 */
export function VoiceConversation({
  onClose,
  onExchange,
  conversationId,
  onConversationId,
  sees = false,
}: {
  onClose: () => void;
  /** Every completed turn, so the surface that opened this can put the
   *  exchange into its own history. */
  onExchange?: (turn: { question: string; answer: string; attachments?: ChatAttachment[] }) => void;
  /** The thread this belongs to. Without it every hands-free session
   *  would start a second conversation beside the one already open. */
  conversationId?: string | null;
  onConversationId?: (id: string) => void;
  /** The camera or the screen may be shown to it: the switch "voice-sight". */
  sees?: boolean;
}) {
  const t = useTranslations("voice");
  const locale = useLocale();
  const { addToast } = useToast();
  // What /api/chat says when it does not answer, in the reader's language
  // (components/chat/use-chat-failure-words.ts): a limit by its name and
  // when it opens again, out of credits with the numbers, a failure with
  // what the route says about the money.
  const chatFailure = useChatFailureWords();
  const { refresh: refreshCredits, reportUsage } = useCredits();
  const availability = useVoiceAvailability();
  const voiceError = useVoiceErrorText();
  const sight = useSight();
  const seenRef = useRef<string[]>([]);

  const [state, setState] = useState<VoiceState>("idle");
  const [turns, setTurns] = useState<{ question: string; answer: string; seen?: string }[]>([]);
  const [partial, setPartial] = useState("");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const conversationIdRef = useRef<string | null>(conversationId ?? null);
  // Set the moment the user closes or interrupts, and checked after every
  // await: without it a reply that arrives during teardown starts playing
  // into a closed dialog.
  const abandonedRef = useRef(false);

  const stopSpeaking = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.src = "";
    }
    audioRef.current = null;
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
  }, []);

  const recorder = useRecorder({
    autoStopOnSilence: true,
    onResult: ({ blob, seconds }) => void handleTurn(blob, seconds),
    onError: (reason) => {
      setState("idle");
      if (reason !== "no_speech") addToast(t(`errors.${reason}`), "error");
    },
  });

  // The orb watches the microphone while listening and the reply while
  // speaking — the same component, two different sources, which is what
  // makes "it is talking" and "I am talking" look different.
  const [levelSource, setLevelSource] = useState<AudioLevelSource>({ kind: "none" });
  const level = useAudioLevel(levelSource);

  useEffect(() => {
    if (recorder.stream) setLevelSource({ kind: "stream", stream: recorder.stream });
    else if (!audioRef.current) setLevelSource({ kind: "none" });
  }, [recorder.stream]);

  const listen = useCallback(() => {
    if (abandonedRef.current) return;
    stopSpeaking();
    setState("listening");
    void recorder.start();
  }, [recorder, stopSpeaking]);

  // PRESS ONCE (package 29). The press on «Μίλα» that opened this is the
  // press that starts the first turn: until 2026-10-08 the conversation
  // opened idle and waited for a second tap on the globe, which is two
  // presses for what the heading above promises as one.
  // scripts/tests/voice-conversation.prodtest.mjs went red on exactly that.
  const startedRef = useRef(false);
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    listen();
  }, [listen]);

  async function handleTurn(blob: Blob, seconds: number) {
    if (abandonedRef.current) return;
    setState("thinking");
    setPartial("");
    // WHAT WAS SHOWN WHEN THE PERSON STOPPED TALKING, and not when the words have been read: by then they may have put it down.
    const shown = sees ? await sight.frame() : null;
    try {
      // 1. SPEECH IN.
      const form = new FormData();
      form.append("audio", blob, "clip");
      form.append("seconds", String(seconds));
      form.append("locale", locale);
      const sttResponse = await fetch("/api/voice/transcribe", { method: "POST", body: form });
      const stt = await sttResponse.json();
      if (abandonedRef.current) return;
      if (!stt.ok) {
        addToast(voiceError(stt), "error");
        setState("idle");
        return;
      }
      const question = String(stt.text ?? "").trim();
      if (!question) {
        setState("idle");
        return;
      }
      setPartial(question);
      // The transcription's own receipt, which this component was
      // discarding in favour of a silent balance refresh.
      void reportUsage(stt);

      // The one picture of this question goes up only once there is a question, and without it the question still goes.
      const picture = shown ? await uploadChatImages([{ file: shown, name: shown.name }]).catch(() => null) : null;
      if (abandonedRef.current) return;
      if (shown && !picture?.ok) addToast(t("sight.notSent"), "error");
      const attachments = picture?.ok ? picture.attachments : [];

      // 2. THE ANSWER, streamed, so the text is on screen while the
      //    speech is still being synthesised.
      const chatResponse = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Where the person is: what «αύριο» means when Chat reads their calendar.
        body: JSON.stringify({ message: question, conversationId: conversationIdRef.current, timeZone: resolveBrowserTimeZone(), ...(attachments.length > 0 ? { attachments } : {}) }),
      });
      // A refusal comes back as JSON, not as the stream: a limit or no
      // credits is a 200 with `rateLimited`. Read as a stream it held no
      // event this loop knows, and the turn ended in silence; the route's
      // English sentence, where one was shown, was English on every screen.
      if (!(chatResponse.headers.get("content-type") ?? "").includes("application/x-ndjson") || !chatResponse.body) {
        const data = await chatResponse.json().catch(() => null);
        addToast(chatFailure.refusal(chatResponse.status, data), "error");
        setState("idle");
        return;
      }
      // THE SHARED READER, not a fourth copy of the loop.
      //
      // This component inlined its own read loop and committed the
      // answer only after that loop finished — which is the exact defect
      // lib/ndjson-stream.ts was written for and which
      // ndjson-stream.test.mjs forbids in the three consumers it names.
      // A phone moving between cells mid-answer rejected the read, jumped
      // past setTurns, and the spoken reply the user had already been
      // charged for was replaced by a generic failure toast. It was a
      // fourth consumer of the same stream and was in no gate's
      // population.
      let answer = "";
      const { interrupted } = await readNdjsonStream(chatResponse.body, (event) => {
        if (event.type === "meta" && typeof event.conversationId === "string") {
          if (event.conversationId !== conversationIdRef.current) {
            onConversationId?.(event.conversationId);
          }
          conversationIdRef.current = event.conversationId;
        } else if (event.type === "delta" && typeof event.text === "string") {
          answer += event.text;
        } else if (event.type === "error") {
          addToast(chatFailure.streamError(event), "error");
        }
      });
      if (abandonedRef.current) return;
      // An interruption is said out loud and KEEPS what arrived: the
      // question was billed, and the part of the answer that reached the
      // browser is the part the person paid for. Partial and empty are
      // different sentences, as they are in the other three consumers —
      // "this may be cut off" and "nothing came" ask for different things
      // from the reader.
      if (interrupted) {
        addToast(answer ? t("errors.streamInterruptedPartial") : t("errors.streamInterrupted"), "error");
      }
      refreshCredits();
      const turn = { question, answer: answer.trim() };
      const seen = attachments.length > 0 && shown ? URL.createObjectURL(shown) : null;
      if (seen) seenRef.current.push(seen);
      setTurns((current) => [...current, seen ? { ...turn, seen } : turn]);
      setPartial("");
      // The chat draws it from where it is kept: the address on this page ends with the conversation.
      onExchange?.(attachments.length > 0 ? { ...turn, attachments } : turn);
      if (!turn.answer) {
        setState("idle");
        return;
      }

      // 3. SPEECH OUT. Truncated to one request's worth: a long answer is
      //    read as far as it goes and the rest stays on screen, which is
      //    better than a five-minute clip nobody can interrupt cleanly.
      const speakResponse = await fetch("/api/voice/speak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: turn.answer.slice(0, MAX_SPEAK_CHARS), voice: readReading().voice }),
      });
      if (abandonedRef.current) return;
      if (!speakResponse.ok) {
        // THE ANSWER IS ALREADY ON SCREEN. A speech failure means it is
        // not read aloud, not that the turn was lost — so the loop goes
        // back to listening rather than stopping.
        listen();
        return;
      }
      refreshCredits();
      availability.refresh();
      const audioBlob = await speakResponse.blob();
      if (abandonedRef.current) return;
      const url = URL.createObjectURL(audioBlob);
      urlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;
      setLevelSource({ kind: "element", element: audio });
      setState("speaking");
      audio.onended = () => {
        if (abandonedRef.current) return;
        // 4. STRAIGHT BACK TO LISTENING. That is what makes it a
        //    conversation rather than a series of button presses.
        listen();
      };
      await audio.play().catch(() => listen());
    } catch {
      if (!abandonedRef.current) {
        addToast(t("errors.failed"), "error");
        setState("idle");
      }
    }
  }

  useEffect(() => {
    return () => {
      abandonedRef.current = true;
      stopSpeaking();
      for (const url of seenRef.current) URL.revokeObjectURL(url);
      seenRef.current = [];
    };
  }, [stopSpeaking]);

  function close() {
    abandonedRef.current = true;
    recorder.stop();
    stopSpeaking();
    sight.close();
    onClose();
  }

  // The phone's own bar stands over the last 4rem: without the room for it, what was said was written behind it.
  return (
    <div data-testid="voice-conversation" data-state={state} className="fixed inset-0 z-[70] flex flex-col bg-background/85 pb-16 backdrop-blur-sm md:pb-0">
      <div className="flex items-center justify-between px-4 py-3">
        <p className="text-xs text-muted">{t("conversation.title")}</p>
        <button
          type="button"
          onClick={close}
          aria-label={t("conversation.close")}
          className="flex h-11 w-11 items-center justify-center rounded-item text-muted transition-colors hover:text-foreground"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {/* INTERRUPTION. The whole area is the target: somebody who wants
          to cut in should not have to find a button. */}
      <button
        type="button"
        onClick={() => {
          if (state === "speaking") listen();
          else if (state === "idle") listen();
        }}
        aria-label={state === "speaking" ? t("conversation.interrupt") : t("conversation.speak")}
        data-testid="voice-conversation-area"
        className="flex flex-1 flex-col items-center justify-center gap-5 px-6"
      >
        <VoiceOrb state={state} readLevel={level.readLevel} size={200} />
        <span className="text-sm font-medium text-foreground">{t(`states.${state}`)}</span>
        <span className="max-w-xs text-center text-[11px] leading-relaxed text-muted">
          {state === "speaking"
            ? t("conversation.tapToInterrupt")
            : state === "idle"
              ? t("conversation.tapToSpeak")
              : t("conversation.hint")}
        </span>
        {state === "idle" && turns.length === 0 && (
          <span className="flex items-center gap-2 rounded-item bg-button px-4 py-2 text-sm font-semibold text-button-ink">
            <Mic className="h-4 w-4" aria-hidden="true" />
            {t("conversation.start")}
          </span>
        )}
      </button>

      {sees && <VoiceSight sight={sight} />}

      {/* THE TRANSCRIPT, ALWAYS. Voice adds to the text; it never
          replaces it. */}
      <div className="max-h-[38vh] overflow-y-auto border-t border-border px-4 py-3">
        {turns.length === 0 && !partial ? (
          <p className="text-center text-[11px] text-muted">{t("conversation.empty")}</p>
        ) : (
          <ul className="mx-auto max-w-lg space-y-3">
            {turns.map((turn, index) => (
              <li key={index} className="space-y-1">
                <p className="text-[11px] text-foreground">{turn.question}</p>
                {/* eslint-disable-next-line @next/next/no-img-element -- a picture of this page's own, that has no address */}
                {turn.seen && <img src={turn.seen} alt={t("sight.seen")} data-testid="voice-sight-seen" className="max-h-24 rounded-item" />}
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">{turn.answer}</p>
              </li>
            ))}
            {partial && <li className="text-[11px] text-foreground">{partial}</li>}
          </ul>
        )}
      </div>
    </div>
  );
}
