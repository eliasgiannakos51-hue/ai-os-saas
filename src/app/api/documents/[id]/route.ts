import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { commonDocument, writeOver } from "@/lib/team/together-store";
import { logApiError } from "@/lib/log-error";
import { SITTING_MINUTES, keepVersion } from "@/lib/work/versions";
import { htmlToBlocks } from "@/lib/pdf/blocks";
import { CREATE_ATTACHMENT_BUCKET } from "@/lib/create-attachment-image";

export const dynamic = "force-dynamic";

const MAX_TITLE_LENGTH = 200;
// Generous ceiling on the editor's raw HTML — matches the pattern used
// elsewhere in the app (see e.g. website-builder's field limits) of a high
// but finite cap rather than no cap at all.
const MAX_CONTENT_LENGTH = 500_000;

// Auto-saved by the editor (components/documents/document-editor.tsx) on a
// ~2s debounce after the user stops typing — title and content are always
// sent together so a save never partially overwrites one without the
// other. RLS on user_documents already scopes every query to auth.uid(),
// so .eq("id", id) here is just for a precise 404 vs. a silent no-op.
const notFound = () => NextResponse.json({ ok: false, error: "Document not found." }, { status: 404 });

export async function PATCH(request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const gone = () => NextResponse.json({ ok: false, error: "Document not found." }, { status: 404 });
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ ok: false, error: "Not authenticated." }, { status: 401 });
    }

    let title: string | undefined;
    let html: string | undefined, rev = -1;
    try {
      const body = await request.json();
      if (typeof body?.title === "string") {
        title = body.title.trim().slice(0, MAX_TITLE_LENGTH) || "Untitled";
      }
      if (Number.isInteger(body?.rev)) rev = Number(body.rev);
      if (typeof body?.content?.html === "string") {
        html = body.content.html.slice(0, MAX_CONTENT_LENGTH);
      }
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid request body." }, { status: 400 });
    }

    if (title === undefined && html === undefined) {
      return NextResponse.json({ ok: false, error: "Nothing to update." }, { status: 400 });
    }

    // A DOCUMENT THAT THEIR TEAM WRITES TOO (docs/QUEUE.md CO51.1) is never written over: the page is given what it has become, puts
    // the two together and sends again (components/documents/documents-shell.tsx).
    const common = html === undefined ? null : await commonDocument(createAdminClient, user, params.id);
    if (common && html !== undefined) {
      const done = await writeOver(createAdminClient(), { item: common, user, rev, html, title });
      if (done === null) return notFound();
      if (done !== "not_ready") return NextResponse.json({ ok: done.ok, ...done.now }, { status: done.ok ? 200 : 409 });
    }

    const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (title !== undefined) update.title = title;
    if (html !== undefined) {
      // WHAT ELSE IS KNOWN ABOUT IT STAYS. This wrote `{ html }` alone until
      // 2027-01-01, so one letter typed into a document the writer had made
      // threw away its language and what kind of document it is.
      const { data: before, error: readError } = await supabase.from("user_documents").select("title, content").eq("id", params.id).eq("user_id", user.id).maybeSingle();
      if (readError) throw readError;
      if (!before) return notFound();
      const content = before.content && typeof before.content === "object" ? (before.content as Record<string, unknown>) : {};
      if (content.html === html && (title === undefined || title === before.title)) return NextResponse.json({ ok: true });
      if (typeof content.html === "string" && content.html.trim()) {
        await keepVersion(supabase, { userId: user.id, tool: "document", itemId: params.id, title: String(before.title ?? ""), content, everyMinutes: SITTING_MINUTES });
      }
      update.content = { ...content, html };
    }

    const { data, error } = await supabase
      .from("user_documents")
      .update(update)
      .eq("id", params.id)
      .eq("user_id", user.id)
      .select("id")
      .maybeSingle();

    if (error) {
      logApiError("/api/documents/[id]", error, { stage: "update" });
      return NextResponse.json({ ok: false, error: "Could not save document." }, { status: 500 });
    }
    if (!data) {
      return notFound();
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    logApiError("/api/documents/[id]", err, { stage: "unhandled" });
    return NextResponse.json({ ok: false, error: "Something went wrong." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ ok: false, error: "Not authenticated." }, { status: 401 });
    }

    // What goes with it: its earlier versions, and the pictures that only they and it pointed at, in the person's own folder.
    const { data: kept } = await supabase.from("work_versions").select("content").eq("user_id", user.id).eq("tool", "document").eq("item_id", params.id);
    const { data, error } = await supabase
      .from("user_documents")
      .delete()
      .eq("id", params.id)
      .eq("user_id", user.id)
      .select("id, content")
      .maybeSingle();

    if (error) {
      logApiError("/api/documents/[id]", error, { stage: "delete" });
      return NextResponse.json(
        { ok: false, error: "Could not delete document." },
        { status: 500 }
      );
    }
    if (!data) {
      return notFound();
    }

    const html = [data, ...(kept ?? [])].map((v) => String((v.content as { html?: unknown } | null)?.html ?? ""));
    const pictures = [...new Set(html.flatMap(htmlToBlocks).flatMap((b) => (b.kind === "image" && b.path.startsWith(`${user.id}/`) ? [b.path] : [])))];
    const { error: left } = await supabase.from("work_versions").delete().eq("user_id", user.id).eq("tool", "document").eq("item_id", params.id);
    if (left && left.code !== "42P01" && left.code !== "PGRST205") logApiError("/api/documents/[id]", left, { stage: "delete-versions" });
    if (pictures.length > 0) {
      const { error: stayed } = await supabase.storage.from(CREATE_ATTACHMENT_BUCKET).remove(pictures);
      if (stayed) logApiError("/api/documents/[id]", stayed, { stage: "delete-pictures" });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    logApiError("/api/documents/[id]", err, { stage: "unhandled" });
    return NextResponse.json({ ok: false, error: "Something went wrong." }, { status: 500 });
  }
}
