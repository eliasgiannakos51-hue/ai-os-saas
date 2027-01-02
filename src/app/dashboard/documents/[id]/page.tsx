import type { Metadata } from "next";
import { pageTitle } from "@/lib/page-title";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { createClient } from "@/lib/supabase/server";
import { DocumentEditor } from "@/components/documents/document-editor";
import { loadFavoriteIds } from "@/lib/favorites";
import { isFeatureOn } from "@/lib/flags/flags";
import { createAdminClient } from "@/lib/supabase/admin";
import { commonDocument } from "@/lib/team/together-store";
import type { UserDocument } from "@/types/document";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("pageTitle.document");
}

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

export default async function DocumentEditorPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const supabase = await createClient();

  const user = await getCurrentUser();

  if (!user) {
    redirect("/login");
  }

  // RLS already scopes this to the caller's own rows — a doc belonging to
  // someone else (or a bad id) just comes back null, same as "not found".
  const { data: doc } = await supabase
    .from("user_documents")
    .select("id, title, content, updated_at")
    .eq("id", params.id)
    .maybeSingle();

  if (!doc) {
    notFound();
  }

  // A document that their team writes too is written on the team's page: this older one saves over whatever is there (docs/QUEUE.md CO51.1).
  const common = await commonDocument(createAdminClient, user, params.id);
  if (common) redirect(`/dashboard/team?item=${common.id}&write=1`);

  const favorited = await loadFavoriteIds(supabase, user.id, "user_documents", [doc.id as string]);

  return (
    <DocumentEditor
      doc={doc as Pick<UserDocument, "id" | "title" | "content" | "updated_at">}
      initialFavorited={favorited.has(doc.id as string)}
      translate={await isFeatureOn("translate", user)}
    />
  );
}
