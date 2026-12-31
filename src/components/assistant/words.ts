"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import type { Nudge } from "@/lib/assistant/nudges";

/**
 * THE ASSISTANT'S SENTENCES THAT ARE CHOSEN BY A VALUE — which check failed,
 * which agent is working, what part of the day it is — each key written out
 * once, here, so the message slicer can see which ones this screen needs
 * (scripts/tests/message-slices.test.mjs) and a missing one fails the build's
 * type check instead of showing its own name.
 */
export function useWords() {
  const t = useTranslations("dashboard.assistant");
  return useMemo(() => ({
    part: { brain: t("check.brain"), mic: t("check.mic"), ears: t("check.ears"), voice: t("check.voice"), camera: t("check.camera"), computer: t("check.computer") },
    check: {
      brainOk: t("check.brainOk"), brainOffline: t("check.brainOffline"), brainCredits: t("check.brainCredits"), brainFailed: t("check.brainFailed"),
      micOk: t("check.micOk"), micAsk: t("check.micAsk"), micDenied: t("check.micDenied"), micNone: t("check.micNone"),
      earsOk: t("check.earsOk"), earsServer: t("check.earsServer"), earsBroken: t("check.earsBroken"), earsNone: t("check.earsNone"),
      voiceOk: t("check.voiceOk"), voiceStudio: t("check.voiceStudio"), voiceMissing: t("check.voiceMissing"), cameraOff: t("check.cameraOff"),
      cameraOk: t("check.cameraOk"), cameraDenied: t("check.cameraDenied"), cameraNone: t("check.cameraNone"), cameraBusy: t("check.cameraBusy"),
      cameraTracker: t("check.cameraTracker"), computerOk: t("check.computerOk"), computerLooking: t("check.computerLooking"), computerNone: t("check.computerNone"),
    } as Record<string, string>,
    state: { off: t("offlineState"), idle: t("state.idle"), sleeping: t("state.sleeping"), listening: t("state.listening"), thinking: t("state.thinking"), working: t("state.working"), speaking: t("state.speaking") },
    greet: { morning: t("greet.morning"), afternoon: t("greet.afternoon"), evening: t("greet.evening") },
    look: { denied: t("look.denied"), unsupported: t("look.unsupported"), failed: t("look.failed") },
    role: { research: t("team.role.research"), planning: t("team.role.planning"), data: t("team.role.data"), coding: t("team.role.coding"), creative: t("team.role.creative"), security: t("team.role.security") },
    does: { research: t("team.does.research"), planning: t("team.does.planning"), data: t("team.does.data"), coding: t("team.does.coding"), creative: t("team.does.creative"), security: t("team.does.security") },
    did: { planned: t("team.did.planned"), started: t("team.did.started"), finished: t("team.did.finished"), failed: t("team.did.failed"), checking: t("team.did.checking"), answered: t("team.did.answered") },
    /** What it brings up by itself, as a sentence; lib/assistant/nudges.ts found it. */
    nudge: (n: Nudge): string => {
      const title = n.title, count = n.count ?? 0;
      switch (n.kind) {
        case "soon": return t("nudge.soon", { title, count: n.minutes ?? 0 });
        case "clash": return t("nudge.clash", { title, other: n.other ?? "" });
        case "late": return t("nudge.late", { title, count });
        case "mail": return t("nudge.mail", { title: title || "–", from: n.other ?? "" });
        case "failing": return t("nudge.failing", { title });
        case "action": return t("nudge.action", { title, count });
        case "stuck": return t("nudge.stuck", { title, count });
        case "credits": return t("nudge.credits", { count });
      }
    },
    nudgeAsk: (n: Nudge): string => (n.act.kind === "prepare" ? t("nudge.askPrepare") : t("nudge.askShow")),
    nudgeDo: (n: Nudge): string => (n.act.kind === "prepare" ? t("nudge.doPrepare") : t("nudge.doShow")),
    ring: { looking: t("ring.looking"), on: t("ring.on"), off: t("ring.off"), blocked: t("ring.blocked"), failed: t("ring.failed"), install: t("ring.install"), never: t("ring.never"), notSet: t("ring.notSet") },
    accent: { cyan: t("set.accent.cyan"), violet: t("set.accent.violet"), emerald: t("set.accent.emerald"), crimson: t("set.accent.crimson"), amber: t("set.accent.amber"), ice: t("set.accent.ice") },
    shape: { reactor: t("set.shape.reactor"), pearl: t("set.shape.pearl"), neural: t("set.shape.neural") },
  }), [t]);
}
