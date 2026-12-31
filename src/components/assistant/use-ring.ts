"use client";

import { useCallback, useEffect, useState } from "react";
import { detectPlatform, isApplePhoneOrTablet } from "@/lib/pwa/platform";
import { readDisplayMode } from "@/lib/pwa/telemetry";
import { pushIsOn, pushPossible, turnOnPush } from "@/lib/push/browser";

/**
 * DO THE REMINDERS RING HERE WITH THE PAGE CLOSED? What this browser can do,
 * said plainly: on; off, one press away; blocked by the person; an iPhone that
 * first has to add IONEXA to its Home Screen; no way at all in this browser;
 * or not set up on our side yet (no VAPID keys).
 */
export type Ring = "looking" | "on" | "off" | "blocked" | "failed" | "install" | "never" | "notSet";

export function useRing(vapidPublicKey: string | null) {
  const [ring, setRing] = useState<Ring>("looking");
  useEffect(() => {
    let live = true;
    const put = (r: Ring) => { if (live) setRing(r); };
    if (!vapidPublicKey) { put("notSet"); return; }
    const apple = isApplePhoneOrTablet(detectPlatform(navigator.userAgent, { maxTouchPoints: navigator.maxTouchPoints, platformHint: navigator.platform }));
    if (!pushPossible(vapidPublicKey)) { put(apple && readDisplayMode() === "browser" ? "install" : "never"); return; }
    if (Notification.permission === "denied") { put("blocked"); return; }
    pushIsOn().then((on) => put(on ? "on" : "off"), () => put("off"));
    return () => { live = false; };
  }, [vapidPublicKey]);

  /** From a press: the browser asks the person, and this device is kept. */
  const turnOn = useCallback(async () => {
    if (!vapidPublicKey) return;
    setRing("looking");
    const got = await turnOnPush(vapidPublicKey).catch(() => ({ state: "failed" as const }));
    setRing(got.state);
  }, [vapidPublicKey]);
  return { ring, turnOn };
}
