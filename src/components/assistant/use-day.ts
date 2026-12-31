"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { resolveBrowserTimeZone } from "@/lib/agents/cron-expression";
import { liveDevice, type Device } from "@/lib/assistant/computer-client";
import type { AssistantState } from "@/lib/assistant/day";
import type { Weather } from "@/lib/assistant/weather";

/** How often the screen looks again while it is visible: the account's rows and the computer, and Google's calendar and the weather more rarely. */
const LOOK_MS = 20_000;
const SLOW_EVERY = 15;

/** What the panels show (api/assistant/state), kept fresh while the page is looked at. */
export function useDay() {
  const [state, setState] = useState<AssistantState | null>(null);
  const [failed, setFailed] = useState(false);
  /** The state route's own round trip: how long IONEXA took to answer. */
  const [ping, setPing] = useState<number | null>(null);
  const [computer, setComputer] = useState<Device | null | undefined>(undefined);
  const [weather, setWeather] = useState<{ city: string; now: Weather } | null>(null);
  const looks = useRef(0);

  const look = useCallback(async () => {
    const slow = looks.current++ % SLOW_EVERY === 0;
    const tz = encodeURIComponent(resolveBrowserTimeZone());
    const from = performance.now();
    const [res, device] = await Promise.all([
      fetch(`/api/assistant/state?tz=${tz}${slow ? "&calendar=1" : ""}`).catch(() => null),
      liveDevice().catch(() => null),
    ]);
    const body = res?.ok ? ((await res.json().catch(() => null)) as { state?: AssistantState } | null) : null;
    setComputer(device);
    setFailed(!body?.state);
    if (body?.state) {
      setPing(Math.round(performance.now() - from));
      // Between the slow looks the calendar stays as it was last read.
      setState((old) => ({ ...body.state!, events: slow ? body.state!.events : old?.events ?? null, mail: slow ? body.state!.mail : old?.mail ?? null }));
    }
    if (slow) {
      const w = (await fetch(`/api/assistant/weather?tz=${tz}`).then((r) => r.json()).catch(() => null)) as { city?: string; weather?: Weather | null } | null;
      if (w?.city && w.weather) setWeather({ city: w.city, now: w.weather });
    }
  }, []);

  useEffect(() => {
    void look();
    const id = window.setInterval(() => { if (!document.hidden) void look(); }, LOOK_MS);
    return () => window.clearInterval(id);
  }, [look]);

  return { state, failed, ping, computer, weather, look };
}
