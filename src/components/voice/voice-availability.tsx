"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

/**
 * IS VOICE AVAILABLE HERE, AT ALL, RIGHT NOW.
 *
 * Read ONCE per session and shared, because every mic button and every
 * "Listen" button in the app needs the same three answers and a fetch
 * per button is a fetch per button.
 *
 * WHAT `configured` MEANS AND WHY IT IS NOT AN IMPLEMENTATION DETAIL.
 * The two provider keys are optional to a deployment and mandatory to
 * the feature. A microphone that renders on a deployment without them is
 * a button that takes somebody's breath and gives back "something went
 * wrong" — so the buttons do not render at all, and the settings screen
 * says why.
 *
 * Fails to UNAVAILABLE. A voice control that renders because a status
 * call failed is the same broken promise one step later.
 */

export type VoiceAvailability = {
  loaded: boolean;
  transcribeAvailable: boolean;
  speakAvailable: boolean;
  /** False when the plan does not include voice at all, which is a
   *  different sentence from "you have used this month's minutes". */
  included: boolean;
  /**
   * WHETHER THE DEPLOYMENT HAS EACH PROVIDER'S KEY, ON ITS OWN — not
   * folded together with `included`.
   *
   * THE STATE THIS EXISTS FOR. OPENAI_API_KEY set, ELEVENLABS_API_KEY
   * not: the microphone works everywhere and every "Listen" button
   * silently does not render. Before this field there was no way to say
   * so, because both `transcribeAvailable` and `speakAvailable` are
   * `configured && included` and the settings screen only had one
   * question to ask — "is ANY of this on?" — which answered yes. So the
   * screen showed the usage bar and BOTH prices, quoting a per-minute
   * rate for having answers read to you on a deployment where nothing
   * can read anything. A price for a feature that cannot run is worse
   * than silence: silence is at least not a claim.
   *
   * Kept separate from `included` because they call for different
   * sentences. "Not on your plan" is something the reader can act on by
   * upgrading; "not set up on this deployment" is not their doing at
   * all.
   */
  configured: { transcribe: boolean; speak: boolean };
  hasMinutes: boolean;
  limitMinutes: number;
  usedSeconds: number;
  remainingSeconds: number;
  creditsPerMinute: { transcribe: number; speak: number };
  /** The live conversation (FS1): whether it is offered to this account
   *  on this deployment, what a minute of it costs, and how long one
   *  call may run. Read from the same /api/voice/usage answer. */
  live: { available: boolean; creditsPerMinute: number; maxMinutes: number };
  /** The microphone writes into the field while the person talks (components/voice/voice-dictation.tsx). */
  dictation: boolean;
  refresh: () => void;
};

const EMPTY: Omit<VoiceAvailability, "refresh"> = {
  loaded: false,
  transcribeAvailable: false,
  speakAvailable: false,
  included: false,
  configured: { transcribe: false, speak: false },
  hasMinutes: false,
  limitMinutes: 0,
  usedSeconds: 0,
  remainingSeconds: 0,
  creditsPerMinute: { transcribe: 0, speak: 0 },
  live: { available: false, creditsPerMinute: 0, maxMinutes: 0 },
  dictation: false,
};

const VoiceAvailabilityContext = createContext<VoiceAvailability | null>(null);

/** WHAT THE SERVER KNOWS BEFORE THE PAGE ASKS (docs/QUEUE.md D.11b): which keys are here and what the plan includes. With it the microphone is in
 *  the field from the first paint; without it the button came when the answer did, and pushed the field's row aside. */
export type FirstVoice = { transcribe: boolean; speak: boolean; minutes: number };

function fromTheServer(first: FirstVoice | undefined): typeof EMPTY {
  if (!first || first.minutes <= 0) return EMPTY;
  // The minutes that are left are not known yet: the route that transcribes counts them, whatever is said here.
  return { ...EMPTY, included: true, hasMinutes: true, limitMinutes: first.minutes, remainingSeconds: first.minutes * 60, configured: { transcribe: first.transcribe, speak: first.speak }, transcribeAvailable: first.transcribe, speakAvailable: first.speak };
}

export function VoiceAvailabilityProvider({ first, children }: { first?: FirstVoice; children: React.ReactNode }) {
  const [state, setState] = useState(() => fromTheServer(first));
  const [nonce, setNonce] = useState(0);

  const refresh = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/voice/usage");
        const data = await response.json();
        if (cancelled) return;
        if (!data.ok) {
          setState({ ...EMPTY, loaded: true });
          return;
        }
        const included = data.included === true;
        const remainingSeconds = Number(data.remainingSeconds ?? 0);
        setState({
          loaded: true,
          // BOTH HALVES MUST BE TRUE. A configured provider on a plan
          // that does not include voice is still not a microphone
          // somebody can use.
          transcribeAvailable: data.configured?.transcribe === true && included,
          speakAvailable: data.configured?.speak === true && included,
          included,
          configured: {
            transcribe: data.configured?.transcribe === true,
            speak: data.configured?.speak === true,
          },
          hasMinutes: included && remainingSeconds > 0,
          limitMinutes: Number(data.limitMinutes ?? 0),
          usedSeconds: Number(data.usedSeconds ?? 0),
          remainingSeconds,
          creditsPerMinute: {
            transcribe: Number(data.creditsPerMinute?.transcribe ?? 0),
            speak: Number(data.creditsPerMinute?.speak ?? 0),
          },
          live: {
            available: data.live?.available === true && included,
            creditsPerMinute: Number(data.live?.creditsPerMinute ?? 0),
            maxMinutes: Number(data.live?.maxMinutes ?? 0),
          },
          dictation: data.dictation === true,
        });
      } catch {
        // No answer is no reason to take away what the server said at first.
        if (!cancelled) setState((was) => ({ ...was, loaded: true }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [nonce]);

  const value = useMemo<VoiceAvailability>(() => ({ ...state, refresh }), [state, refresh]);

  return (
    <VoiceAvailabilityContext.Provider value={value}>{children}</VoiceAvailabilityContext.Provider>
  );
}

/**
 * Outside the provider this returns the UNAVAILABLE shape rather than
 * throwing. A voice control is an enhancement, and a page that renders
 * one without the provider should lose the button — not crash.
 */
export function useVoiceAvailability(): VoiceAvailability {
  const ctx = useContext(VoiceAvailabilityContext);
  const noop = useCallback(() => {}, []);
  return ctx ?? { ...EMPTY, loaded: true, refresh: noop };
}
