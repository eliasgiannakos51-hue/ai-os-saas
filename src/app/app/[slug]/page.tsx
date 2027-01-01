import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ToastProvider } from "@/components/toast/toast-context";
import { PausedPage } from "@/components/publishing/paused-page";
import { ReportLink } from "@/components/reports/report-link";
import { PublicApp } from "@/components/app-builder/public-app";
import { publicView } from "@/lib/apps/app-public";
import { loadPublicApp } from "@/lib/apps/app-public-server";

export const dynamic = "force-dynamic";

/**
 * AN APP AT ITS PUBLIC ADDRESS (numbers 169 and 172 of the owner's list;
 * 2026-12-20). No session is read: lib/apps/app-public-server.ts decides
 * whether this address answers at all, on every request, and
 * lib/apps/app-public.ts decides which screens a stranger sees. Not in
 * search results: an app's customers come by its link.
 */
export async function generateMetadata(props: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await props.params;
  const app = await loadPublicApp(slug).catch(() => null);
  return { title: app?.definition.title ?? "Ionexa", robots: { index: false, follow: false } };
}

export default async function PublicAppPage(props: { params: Promise<{ slug: string }> }) {
  const { slug } = await props.params;
  const app = await loadPublicApp(slug);
  if (!app) notFound();
  if (app.paused) return <PausedPage />;
  const view = publicView(app.definition);
  if (view.screens.length === 0) notFound();
  return (
    <ToastProvider>
      <main>
        <PublicApp slug={app.slug} view={view} dressed={app.dressed} />
        <p className="flex justify-center pb-6 text-xs text-muted"><ReportLink path={`/app/${slug}`} /></p>
      </main>
    </ToastProvider>
  );
}
