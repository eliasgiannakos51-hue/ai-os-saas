import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { pageTitle } from "@/lib/page-title";
import { appGate } from "@/lib/apps/app-access";
import { readDefinition } from "@/lib/apps/app-plan";
import { AppOpen } from "@/components/app-builder/app-open";
import { AppRunner } from "@/components/app-builder/app-runner";
import { AppPublicPanel } from "@/components/app-builder/app-public-panel";

export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("dashboard.tools.names.apps");
}

/**
 * ONE APP, RUNNING (the owner's list of 510: 163-165, 170, 171;
 * 2026-12-19): the approved plan as screens that save and read rows
 * (components/app-builder/app-runner.tsx, api/apps/[id]/records). The
 * same switch and plan gate as the builder; an app that is not yours, or
 * not approved yet, is not drawn — the builder is where a plan is
 * approved.
 */
export default async function AppRunPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!(await isFeatureOn("apps-tool", user))) redirect("/dashboard/app-builder");
  const gate = await appGate(user);
  if (!gate.ok) redirect("/dashboard/app-builder");
  const supabase = await createClient();
  const { data: app, error } = await supabase.from("user_apps").select("id, definition, status").eq("id", id).eq("user_id", user.id).maybeSingle();
  // A failed read is not "not yours": it is thrown to the error page, never turned into a redirect.
  if (error) throw error;
  if (!app) notFound();
  const definition = readDefinition(app.definition);
  if (!definition || app.status !== "approved") redirect("/dashboard/app-builder");
  if (await isFeatureOn("apps-stage", user)) return <AppOpen appId={app.id} definition={definition} />;
  // The public address and its visitors (numbers 169 and 172), only while
  // "apps-public" is open to this reader; without it the runner is exactly
  // what it was.
  // public_slug is read on its own, and a failed read is "no address yet":
  // until 20261222000000_app_public.sql is run the runner must still open
  // (the 2026-09-04 lesson in CLAUDE.md — a column nobody pasted broke a
  // whole screen at its last step).
  let publicPanel: React.ReactNode = null;
  if (await isFeatureOn("apps-public", user)) {
    const { data: published } = await supabase.from("user_apps").select("public_slug").eq("id", app.id).eq("user_id", user.id).maybeSingle();
    publicPanel = <AppPublicPanel appId={app.id} definition={definition} initialSlug={(published?.public_slug as string | null | undefined) ?? null} />;
  }
  return <AppRunner appId={app.id} definition={definition} publicPanel={publicPanel} />;
}
