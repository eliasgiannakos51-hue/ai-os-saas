/**
 * IS EVERYTHING WORKING, AND IF NOT, WHAT EXACTLY (the owner, 2026-12-31:
 * «πάντα βγάζει error»). Start runs these checks and the System card keeps
 * showing them: each part is fine, works with a limit, or is not working, with
 * the one sentence that says why and what to press. The sentences are
 * dashboard.assistant.check.* in messages/.
 *
 * Pure: scripts/tests/assistant-day.test.mjs runs it.
 */
export type Level = "ok" | "warn" | "bad" | "off";
export type CheckKey = "brain" | "mic" | "ears" | "voice" | "camera" | "computer";
export type Check = { key: CheckKey; level: Level; say: string };

export type Facts = {
  /** The account's state came back from the server. */
  server: boolean;
  /** No answer from Chat worked last time, or null when none was asked yet. */
  chatFailed: boolean | null;
  credits: number | null;
  unlimited: boolean;
  mic: "unknown" | "ok" | "denied" | "none";
  /** This browser can recognise speech; the server can when `recorder`. */
  ears: boolean;
  earsBroken: boolean;
  recorder: boolean;
  /** A voice for the language on this device; null while the browser has not said. */
  voice: boolean | null;
  studio: boolean;
  camera: "off" | "ok" | "denied" | "none" | "busy" | "tracker";
  computer: "unknown" | "ok" | "none";
};

export function diagnose(f: Facts): Check[] {
  const brain: Check = !f.server ? { key: "brain", level: "bad", say: "brainOffline" }
    : f.credits !== null && f.credits <= 0 && !f.unlimited ? { key: "brain", level: "bad", say: "brainCredits" }
    : f.chatFailed ? { key: "brain", level: "warn", say: "brainFailed" } : { key: "brain", level: "ok", say: "brainOk" };
  const mic: Check = f.mic === "ok" ? { key: "mic", level: "ok", say: "micOk" }
    : f.mic === "denied" ? { key: "mic", level: "bad", say: "micDenied" }
    : f.mic === "none" ? { key: "mic", level: "bad", say: "micNone" } : { key: "mic", level: "off", say: "micAsk" };
  const ears: Check = f.ears && !f.earsBroken ? { key: "ears", level: "ok", say: "earsOk" }
    : f.recorder ? { key: "ears", level: "ok", say: "earsServer" }
    : { key: "ears", level: "bad", say: f.ears ? "earsBroken" : "earsNone" };
  const voice: Check = f.studio ? { key: "voice", level: "ok", say: "voiceStudio" }
    : f.voice === false ? { key: "voice", level: "warn", say: "voiceMissing" } : { key: "voice", level: "ok", say: "voiceOk" };
  const camera: Check = { key: "camera", level: f.camera === "ok" ? "ok" : f.camera === "off" ? "off" : "bad", say: { off: "cameraOff", ok: "cameraOk", denied: "cameraDenied", none: "cameraNone", busy: "cameraBusy", tracker: "cameraTracker" }[f.camera] };
  const computer: Check = { key: "computer", level: f.computer === "ok" ? "ok" : "off", say: f.computer === "ok" ? "computerOk" : f.computer === "unknown" ? "computerLooking" : "computerNone" };
  return [brain, mic, ears, voice, camera, computer];
}

/** Can it hold a spoken conversation right now? */
export const canTalk = (checks: readonly Check[]): boolean => checks.every((c) => c.level !== "bad" || c.key === "camera");
