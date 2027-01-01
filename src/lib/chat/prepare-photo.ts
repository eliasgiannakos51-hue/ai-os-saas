/**
 * A PHOTO BEFORE IT LEAVES THE DEVICE («HEIC μόνα τους, αφαίρεση τοποθεσίας», docs/QUEUE.md
 * 32; the switch "chat-stage"). It is drawn once on this page and written again: as big as
 * the model can use and no bigger, the right way up, and with nothing in it but the picture —
 * no place, no hour, no phone. A phone's own photo is often over the five megabytes a message
 * takes, and was refused; an iPhone's HEIC was refused by name. Nothing is sent for this.
 */
export const PHOTO_SIDE = 2048;
/** What the phone may hand over, before it is made small. */
export const MAX_PHOTO_BYTES = 60 * 1024 * 1024;
/** What goes up: under MAX_ATTACHMENT_IMAGE_BYTES, with room to spare. */
const GOES = 4.5 * 1024 * 1024;

const ENDING = /\.(?:jpe?g|png|webp|gif|avif|bmp|heic|heif)$/i, HEIC = /^image\/hei[cf]$|\.hei[cf]$/i;
export const isPhoto = (f: { type: string; name: string }) => (f.type.startsWith("image/") && f.type !== "image/svg+xml") || (!f.type && ENDING.test(f.name));
export const isHeic = (f: { type: string; name: string }) => HEIC.test(f.type) || HEIC.test(f.name);

/** The size it is drawn at: whole, never made bigger. */
export function photoSize(width: number, height: number, side = PHOTO_SIDE): { width: number; height: number } {
  const k = Math.min(1, side / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}
/** Its name, with the ending of what it became. */
export const photoName = (name: string, type: string) => `${name.replace(/\.[a-z0-9]{2,5}$/i, "") || "photo"}.${type === "image/png" ? "png" : "jpg"}`;

async function decode(file: File): Promise<ImageBitmap | HTMLImageElement | null> {
  try { return await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { /* Safari opens some of them only as a picture on the page */ }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}
const write = (canvas: HTMLCanvasElement, type: string, quality?: number) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality));

export async function preparePhoto(file: File): Promise<{ ok: true; file: File } | { ok: false; why: "heic" | "photo" }> {
  const picture = await decode(file), width = picture ? ("naturalWidth" in picture ? picture.naturalWidth : picture.width) : 0, height = picture ? ("naturalHeight" in picture ? picture.naturalHeight : picture.height) : 0;
  if (!picture || width === 0 || height === 0) return { ok: false, why: isHeic(file) ? "heic" : "photo" };
  try {
    // A screenshot stays a PNG: small letters do not survive a photograph's compression.
    const sharp = file.type === "image/png";
    for (const side of [PHOTO_SIDE, 1568, 1024]) {
      const size = photoSize(width, height, side), canvas = document.createElement("canvas"), g = canvas.getContext("2d");
      canvas.width = size.width; canvas.height = size.height;
      if (!g) break;
      for (const type of sharp ? ["image/png", "image/jpeg"] : ["image/jpeg"]) {
        if (type === "image/jpeg") { g.fillStyle = "white"; g.fillRect(0, 0, size.width, size.height); }
        g.drawImage(picture, 0, 0, size.width, size.height);
        const blob = await write(canvas, type, 0.88);
        if (blob && blob.type === type && blob.size <= GOES) return { ok: true, file: new File([blob], photoName(file.name, type), { type }) };
      }
    }
    return { ok: false, why: "photo" };
  } finally { if ("close" in picture) picture.close(); }
}
