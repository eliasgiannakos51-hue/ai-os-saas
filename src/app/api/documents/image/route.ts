import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { isImagePath } from "@/lib/pdf/blocks";
import { ACCEPTED_ATTACHMENT_IMAGE_TYPES, CREATE_ATTACHMENT_BUCKET } from "@/lib/create-attachment-image";

export const dynamic = "force-dynamic";

/**
 * A PICTURE IN A DOCUMENT, at an address that does not expire. The page
 * (components/documents/document-page.tsx) keeps `<img data-file="…">` with
 * this as its `src`; a signed address would be dead the next day. Only the
 * person's own folder, read on their own client.
 */
export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "not_signed_in" }, { status: 401 });
  const { allowed } = await checkRateLimit({ scope: "document_picture", identifier: user.id, maxAttempts: 600, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const path = new URL(request.url).searchParams.get("path");
  if (!isImagePath(path) || !path.startsWith(`${user.id}/`)) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const { data: blob, error } = await supabase.storage.from(CREATE_ATTACHMENT_BUCKET).download(path);
  if (error || !blob || !(ACCEPTED_ATTACHMENT_IMAGE_TYPES as readonly string[]).includes(blob.type)) {
    if (error) logApiError("/api/documents/image", error, { stage: "download" });
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  return new NextResponse(blob, {
    // The path is new for every upload, so the picture behind one never changes.
    headers: { "Content-Type": blob.type, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" },
  });
}
