"use client";

import { useEffect, useState } from "react";
import { Camera, MonitorUp, SwitchCamera, X } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Sight } from "@/components/voice/use-sight";

/** «SHOW IT» IN A VOICE CONVERSATION (docs/QUEUE.md PAR-29): what the camera or the screen shows, small, on this page; and, beside it, what of it goes and when. */
export function VoiceSight({ sight }: { sight: Sight }) {
  const t = useTranslations("voice.sight"), { kind } = sight;
  // A phone has no screen to share from a page, and two cameras.
  const [can, setCan] = useState({ screen: false, flip: false });
  useEffect(() => setCan({ screen: typeof navigator.mediaDevices?.getDisplayMedia === "function" && !window.matchMedia("(hover: none) and (pointer: coarse)").matches, flip: window.matchMedia("(hover: none) and (pointer: coarse)").matches }), []);
  return (
    <div data-testid="voice-sight" data-kind={kind ?? "none"} className="flex flex-col items-center gap-2 px-4 pb-3">
      {kind ? (
        <>
          <div className="relative">
            <video ref={sight.attach} muted playsInline autoPlay aria-label={t(kind === "camera" ? "cameraOn" : "screenOn")} data-testid="voice-sight-video" className="max-h-[24vh] max-w-full rounded-card bg-panel object-contain" />
            <button type="button" onClick={sight.close} aria-label={t("close")} title={t("close")} data-testid="voice-sight-close" className="absolute end-1 top-1 flex h-11 w-11 items-center justify-center rounded-item bg-background/70 text-foreground"><X className="h-4 w-4" aria-hidden="true" /></button>
            {kind === "camera" && can.flip && <button type="button" onClick={sight.flip} disabled={sight.opening} aria-label={t("flip")} title={t("flip")} data-testid="voice-sight-flip" className="absolute bottom-1 end-1 flex h-11 w-11 items-center justify-center rounded-item bg-background/70 text-foreground"><SwitchCamera className="h-4 w-4" aria-hidden="true" /></button>}
          </div>
          <p data-testid="voice-sight-what" className="max-w-sm text-center text-[13px] text-muted">{t("what")}</p>
        </>
      ) : (
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" disabled={sight.opening} onClick={() => void sight.open("camera")} data-testid="voice-sight-camera" className="btn-quiet"><Camera className="h-4 w-4" aria-hidden="true" />{t("camera")}</button>
          {can.screen && <button type="button" disabled={sight.opening} onClick={() => void sight.open("screen")} data-testid="voice-sight-screen" className="btn-quiet"><MonitorUp className="h-4 w-4" aria-hidden="true" />{t("screen")}</button>}
        </div>
      )}
      {sight.refused && <p role="alert" data-testid="voice-sight-refused" className="max-w-sm text-center text-[13px] text-warning">{t(sight.refused)}</p>}
    </div>
  );
}
