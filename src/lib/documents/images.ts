import "server-only";
import sharp from "sharp";
import type { SupabaseClient } from "@supabase/supabase-js";
import { downloadAttachmentImage } from "@/lib/attachment-image-server";
import type { PdfBlock } from "@/lib/pdf/blocks";

export type DocPicture = { bytes: Buffer; type: "png" | "jpg"; width: number; height: number };

/** The most pictures one file carries: each is read and drawn while somebody waits. */
const MAX_PICTURES = 20;

/**
 * A document's pictures, read once for the Word file or the PDF. Read on the
 * person's own client, so storage decides whose they are; one that cannot be
 * read is left out of the file and its words stay.
 */
export async function loadDocPictures(supabase: SupabaseClient, blocks: readonly PdfBlock[], from: string): Promise<Map<string, DocPicture>> {
  const paths = [...new Set(blocks.flatMap((b) => (b.kind === "image" ? [b.path] : [])))].slice(0, MAX_PICTURES);
  const out = new Map<string, DocPicture>();
  await Promise.all(
    paths.map(async (path) => {
      const image = await downloadAttachmentImage(supabase, path, from);
      if (!image) return;
      const bytes = Buffer.from(image.base64, "base64");
      const size = await sharp(bytes).metadata().catch(() => null);
      if (!size?.width || !size.height) return;
      out.set(path, { bytes, type: image.mediaType === "image/png" ? "png" : "jpg", width: size.width, height: size.height });
    })
  );
  return out;
}
