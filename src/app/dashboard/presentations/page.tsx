import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/auth/current-user";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { resolveEffectivePlanSlug } from "@/lib/billing/credits";
import { accountHasCapability } from "@/lib/billing/capability-gate";
import { upgradeWallProps } from "@/lib/billing/feature-catalog";
import { UpgradeRequired } from "@/components/billing/upgrade-required";
import { createClient } from "@/lib/supabase/server";
import { pageTitle } from "@/lib/page-title";
import { MODULE_TITLE_KEYS } from "@/lib/search/module-title-keys";
import { PageHeader } from "@/components/dashboard/page-header";
import { readExampleParam } from "@/lib/overview/first-screen-examples";
import { readRequestedId } from "@/lib/library/requested";
import { MODULE_ICONS } from "@/lib/module-icons";
import { CREATE_ATTACHMENT_BUCKET } from "@/lib/create-attachment-image";
import { isUnsplashConfigured } from "@/lib/unsplash";
import { parseStoredDeck } from "@/lib/presentations/deck";
import { isFeatureOn } from "@/lib/flags/flags";
import { PresentationsShell } from "@/components/presentations/presentations-shell";
import type { DeckRow, NoteRow } from "@/components/presentations/presentations-workspace";

export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  // NOT the literal: the key already lives in MODULE_TITLE_KEYS for the
  // search filter chips, and — as with coding and data-analysis — this
  // makes it the only place it lives.
  return pageTitle(MODULE_TITLE_KEYS.presentations);
}

/** Signed URLs live this long; the page is re-rendered on every visit. */
const OWN_IMAGE_URL_TTL_SECONDS = 60 * 60;

// /dashboard/presentations was a CRUD form for noting decks the user
// would go and make elsewhere. This is the version that makes them: a
// brief in, slides out, .pptx and PDF on the way out — and four things it
// still does not do, stated on the screen by PresentationsShell
// rather than left to the name.
// `?record=<id>` IS READ HERE. A starred presentation links to
// /dashboard/presentations?record=<id> (lib/favoritable.ts), and the
// tracker's GenericList used to open that row; a page that took over the
// route and dropped the id would be the defect scripts/tests/
// deep-links.test.mjs was written for — the link works, the page loads,
// and the reader sees the newest deck instead of theirs.
export default async function PresentationsPage(
  props: {
    searchParams?: Promise<{ record?: string; brief?: string; data?: string }>;
  }
) {
  const searchParams = await props.searchParams;
  const t = await getTranslations("presentations");
  const requestedRecord = typeof searchParams?.record === "string" ? searchParams.record : null;
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  // THE WALL, BEFORE THE BUTTON. The route refuses too
  // (api/presentations/generate), and that is the line that actually protects
  // the spend — this one exists so a person on the wrong plan reads a
  // sentence naming the plan and its price instead of pressing a button
  // that returns 403.
  const isAdmin = isAdminEmail(user.email);
  const planSlug = await resolveEffectivePlanSlug(user);
  if (!accountHasCapability(planSlug, "presentations", isAdmin)) {
    return (
      <div className="min-h-full">
        <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
          <PageHeader icon={MODULE_ICONS.presentations} title={t("title")} helpKey="help.presentations" />
          <UpgradeRequired {...upgradeWallProps("presentations", t("title"))!} />
        </div>
      </div>
    );
  }

  // RLS scopes this to the caller. The hand-typed notes from the old
  // form are in here too, marked `source = 'note'` — see the 20260929
  // migration.
  const PRESENTATION_COLUMNS = "id, title, description, slide_count, slides, image_source, source, error, credits_charged, created_at";
  // A TABLE SENT FROM SHEETS (components/sheets/sheets-stage.tsx): already in Analyze, so the
  // field opens with it as if it had been given here.
  const table = readRequestedId(searchParams?.data);
  const [{ data: listed }, { data: given }] = await Promise.all([
    supabase
      .from("ai_presentations")
      .select(PRESENTATION_COLUMNS)
      .order("created_at", { ascending: false })
      .limit(40),
    table ? supabase.from("data_analyses").select("id, file_name, row_count").eq("id", table).eq("user_id", user.id).maybeSingle() : { data: null },
  ]);
  // A DECK OLDER THAN THE NEWEST 40 STILL OPENS from the Library or a
  // star: read on its own, by id AND owner, when the list does not have it.
  const rows = [...(listed ?? [])];
  const wanted = readRequestedId(requestedRecord);
  if (wanted && !rows.some((r) => String(r.id) === wanted)) {
    const { data: one } = await supabase
      .from("ai_presentations")
      .select(PRESENTATION_COLUMNS)
      .eq("id", wanted)
      .eq("user_id", user.id)
      .maybeSingle();
    if (one) rows.push(one);
  }

  const decks: DeckRow[] = [];
  const notes: NoteRow[] = [];
  for (const row of rows) {
    if (row.source === "generated") {
      decks.push({
        id: String(row.id),
        title: String(row.title ?? ""),
        deck: parseStoredDeck(row.slides),
        error: (row.error as string | null) ?? null,
        creditsCharged: Number(row.credits_charged ?? 0),
        createdAt: String(row.created_at ?? ""),
      });
    } else {
      notes.push({
        id: String(row.id),
        title: String(row.title ?? ""),
        description: (row.description as string | null) ?? null,
        slideCount: (row.slide_count as number | null) ?? null,
        createdAt: String(row.created_at ?? ""),
      });
    }
  }

  // The person's own photos live in a PRIVATE bucket; the viewer gets a
  // signed URL per path, minted through the same session client, so a
  // path that is not theirs signs nothing.
  const ownPaths = [
    ...new Set(
      decks.flatMap((d) => d.deck?.slides.map((s) => (s.image?.kind === "own" ? s.image.path : null)) ?? [])
    ),
  ].filter((p): p is string => Boolean(p));
  const ownImageUrls: Record<string, string> = {};
  if (ownPaths.length > 0) {
    const { data: signed } = await supabase.storage
      .from(CREATE_ATTACHMENT_BUCKET)
      .createSignedUrls(ownPaths, OWN_IMAGE_URL_TTL_SECONDS);
    for (const entry of signed ?? []) {
      if (entry.path && entry.signedUrl) ownImageUrls[entry.path] = entry.signedUrl;
    }
  }

  // THE SHELL, FOR EVERYBODY (MASTER 14.3, package 3; its switch was removed
  // 2026-10-23): the same decks, notes and photographs, drawn as
  // conversation and work.
  return (
    <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
      <PresentationsShell
        initialDescription={readExampleParam(searchParams?.brief)}
        initialOpenId={wanted}
        initialData={given ? { id: String(given.id), name: String(given.file_name ?? ""), rows: Number(given.row_count ?? 0) } : undefined}
        decks={decks}
        notes={notes}
        ownImageUrls={ownImageUrls}
        unsplashConfigured={isUnsplashConfigured()}
        chartsFromFile={await isFeatureOn("slides-charts", user)}
        stage={await isFeatureOn("slides-stage", user)}
        client={await isFeatureOn("client-link", user)}
      />
    </div>
  );
}
