"use client";

import { useEffect, useState } from "react";
import { APP_SANDBOX, sealApp } from "@/lib/rebuild/rebuild-html";
import { TRY_LIMIT_MS, readTry, tryScript, tryVerdict, type TryReport, type TryVerdict } from "@/lib/rebuild/try-out";

export type TryOut = { state: "idle" } | { state: "trying" } | { state: "done"; verdict: TryVerdict };

/**
 * Tries `html` by itself as soon as `run` names it (lib/rebuild/try-out.ts), in a frame of
 * its own, out of sight and sealed as the app always is. Another app, or none, stops it.
 */
export function useTryOut(run: { key: string; html: string } | null): TryOut {
  const [out, setOut] = useState<TryOut>({ state: "idle" });
  const key = run?.key ?? null;
  useEffect(() => {
    if (!run) { setOut({ state: "idle" }); return; }
    setOut({ state: "trying" });
    const token = crypto.randomUUID(), frame = document.createElement("iframe");
    frame.setAttribute("sandbox", APP_SANDBOX);
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    // Its own size, out of sight: an app that measures its window must find one.
    frame.style.cssText = "position:fixed;left:-2000px;top:0;width:900px;height:1400px;opacity:0;border:0;pointer-events:none";
    const end = (report: TryReport | null) => { stop(); setOut({ state: "done", verdict: tryVerdict(report) }); };
    const hear = (e: MessageEvent) => { if (e.source === frame.contentWindow) { const report = readTry(e.data, token); if (report) end(report); } };
    const limit = window.setTimeout(() => end(null), TRY_LIMIT_MS);
    const stop = () => { window.removeEventListener("message", hear); window.clearTimeout(limit); frame.remove(); };
    window.addEventListener("message", hear);
    frame.srcdoc = sealApp(run.html, tryScript(token));
    document.body.appendChild(frame);
    return stop;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` names this writing of the app; the rest travels with it
  }, [key]);
  return out;
}
