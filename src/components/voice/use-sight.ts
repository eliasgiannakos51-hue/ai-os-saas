"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SIGHT_QUALITY, frameSize, sightRefusal, type SightKind } from "@/lib/voice/sight";

/** The camera or the screen of a voice conversation (lib/voice/sight.ts): open only after a press, drawn on this page alone, and let go the moment it is closed, here or by the browser's own «stop sharing». */
export function useSight() {
  const [kind, setKind] = useState<SightKind | null>(null), [refused, setRefused] = useState<"denied" | "none" | "failed" | null>(null), [opening, setOpening] = useState(false), [facing, setFacing] = useState<"environment" | "user">("environment");
  const stream = useRef<MediaStream | null>(null), video = useRef<HTMLVideoElement | null>(null), gone = useRef(false), shown = useRef<SightKind | null>(null);

  const close = useCallback(() => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    shown.current = null;
    if (video.current) video.current.srcObject = null;
    setKind(null);
  }, []);
  /** The video element comes and goes with the picture: whichever is later joins the two. */
  const attach = useCallback((element: HTMLVideoElement | null) => {
    video.current = element;
    if (element && stream.current && element.srcObject !== stream.current) { element.srcObject = stream.current; void element.play().catch(() => undefined); }
  }, []);

  async function open(next: SightKind, side: "environment" | "user" = facing) {
    close();
    setRefused(null); setOpening(true);
    try {
      const got = next === "screen" ? await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false }) : await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: side }, width: { ideal: 1920 } }, audio: false });
      if (gone.current) { got.getTracks().forEach((track) => track.stop()); return; }
      stream.current = got;
      shown.current = next;
      got.getVideoTracks()[0]?.addEventListener("ended", close);
      setFacing(side); setKind(next);
      attach(video.current);
    } catch (err) {
      setRefused(sightRefusal(err instanceof Error ? err.name : ""));
    } finally { setOpening(false); }
  }

  /** What is in front of it now, as one small JPEG with nothing in it but the picture; null when nothing is open or nothing has been drawn yet. */
  async function frame(): Promise<File | null> {
    const v = video.current, k = shown.current, size = v && k ? frameSize(v.videoWidth, v.videoHeight, k) : null;
    if (!v || !k || !size) return null;
    const canvas = document.createElement("canvas");
    canvas.width = size.width; canvas.height = size.height;
    canvas.getContext("2d")?.drawImage(v, 0, 0, size.width, size.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", SIGHT_QUALITY));
    return blob && new File([blob], `${k}.jpg`, { type: "image/jpeg" });
  }

  useEffect(() => { gone.current = false; return () => { gone.current = true; stream.current?.getTracks().forEach((track) => track.stop()); stream.current = null; }; }, []);
  return { kind, refused, opening, facing, open, close, attach, frame, flip: () => void open("camera", facing === "environment" ? "user" : "environment") };
}
export type Sight = ReturnType<typeof useSight>;
