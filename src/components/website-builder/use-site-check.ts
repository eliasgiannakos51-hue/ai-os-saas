"use client";

import { useEffect, useState } from "react";
import { CHECK_LIMIT_MS, CHECK_SANDBOX, CHECK_WIDTHS, readCheck, together, watchedPage, type Finding } from "@/lib/website-builder/site-check";

export type SiteCheck = { state: "looking" } | { state: "done"; found: Finding[] } | { state: "none" };

/** Looks a page over by itself (lib/website-builder/site-check.ts), once for each writing of it, in frames of its own, out of sight. A frame that never answers says nothing was found in it: this informs, it never stands in the way. */
export function useSiteCheck(page: { key: string; html: string } | null): SiteCheck {
  const [out, setOut] = useState<SiteCheck>({ state: "none" });
  const key = page?.key ?? null;
  useEffect(() => {
    if (!page) { setOut({ state: "none" }); return; }
    setOut({ state: "looking" });
    let off = false;
    const frames: HTMLIFrameElement[] = [], stops: (() => void)[] = [];
    const look = (width: number) => new Promise<NonNullable<ReturnType<typeof readCheck>>>((done) => {
      const token = crypto.randomUUID(), frame = document.createElement("iframe");
      const end = (seen: NonNullable<ReturnType<typeof readCheck>>) => { stop(); done(seen); };
      const hear = (e: MessageEvent) => { if (e.source !== frame.contentWindow) return; const seen = readCheck(e.data, token); if (seen) end(seen); };
      const limit = window.setTimeout(() => end([]), CHECK_LIMIT_MS);
      const stop = () => { window.clearTimeout(limit); window.removeEventListener("message", hear); frame.remove(); };
      stops.push(stop);
      window.addEventListener("message", hear);
      frame.setAttribute("sandbox", CHECK_SANDBOX);
      frame.setAttribute("aria-hidden", "true");
      frame.tabIndex = -1;
      frame.style.cssText = `position:fixed;left:-4000px;top:0;width:${width}px;height:900px;opacity:0;border:0;pointer-events:none`;
      frame.srcdoc = watchedPage(page.html, token);
      frames.push(frame);
      document.body.appendChild(frame);
    });
    // A moment after the page is drawn: looking it over is never what the person waits for.
    const start = window.setTimeout(() => {
      void Promise.all(CHECK_WIDTHS.map(look)).then(([phone, computer]) => { if (!off) setOut({ state: "done", found: together(phone, computer, new Blob([page.html]).size) }); });
    }, 600);
    return () => { off = true; window.clearTimeout(start); stops.forEach((stop) => stop()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` names this writing of the page; its words travel with it
  }, [key]);
  return out;
}
