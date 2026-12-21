/**
 * FRAMES OUT OF THE PERSON'S OWN VIDEO, ON THE DEVICE (2026-12-21). A
 * hidden <video> of the file is sought to each second that frameTimes()
 * gives (lib/editing/watch.ts) and drawn, at most 768 pixels on its long
 * side, into a JPEG. Only these small pictures go to api/editing/watch;
 * the video does not leave the device.
 */
import { WATCH_FRAME_EDGE, frameTimes, type WatchFrame } from "@/lib/editing/watch";

function seek(video: HTMLVideoElement, at: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = () => {
      video.removeEventListener("seeked", done);
      video.removeEventListener("error", fail);
      resolve();
    };
    const fail = () => reject(new Error("seek"));
    video.addEventListener("seeked", done);
    video.addEventListener("error", fail);
    video.currentTime = at;
  });
}

export async function sampleFrames(src: string, onProgress?: (share: number) => void): Promise<{ frames: WatchFrame[]; duration: number }> {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = src;
  await new Promise<void>((resolve, reject) => {
    video.onloadedmetadata = () => resolve();
    video.onerror = () => reject(new Error("load"));
  });
  const duration = video.duration;
  const times = frameTimes(duration);
  const scale = Math.min(1, WATCH_FRAME_EDGE / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  const frames: WatchFrame[] = [];
  for (let i = 0; i < times.length; i++) {
    await seek(video, times[i]);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    frames.push({ at: times[i], data: canvas.toDataURL("image/jpeg", 0.7).split(",")[1] });
    onProgress?.((i + 1) / times.length);
  }
  video.removeAttribute("src");
  video.load();
  return { frames, duration };
}
