"use client";

import { ART_SIDE, MAX_ART_CHARS } from "@/lib/games/game-art";

/** The largest file read at all: a phone's photograph, not a video called .jpg. */
const MOST_BYTES = 20 * 1024 * 1024;

/**
 * A picture of the person's own, small enough to travel inside a game: no side
 * over ART_SIDE, see-through where it was, and smaller again until it fits. Null for a file that
 * is no picture the browser can open.
 */
export async function shrinkPicture(file: File): Promise<{ width: number; height: number; data: string } | null> {
  if (file.size > MOST_BYTES || !/^image\/(png|jpeg|webp|gif)$/.test(file.type)) return null;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap || bitmap.width === 0 || bitmap.height === 0) return null;
  try {
    for (const most of [ART_SIDE, 256, 192, 128]) {
      const k = Math.min(1, most / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * k));
      const height = Math.max(1, Math.round(bitmap.height * k));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d")?.drawImage(bitmap, 0, 0, width, height);
      // A browser that cannot write webp answers with a png: both are taken.
      const data = canvas.toDataURL("image/webp", 0.9);
      if (data.length <= MAX_ART_CHARS) return { width, height, data };
    }
    return null;
  } finally {
    bitmap.close();
  }
}
