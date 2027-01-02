import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { pageTitle } from "@/lib/page-title";
import { createClient } from "@/lib/supabase/server";
import { RESET_PAGE, needsSecondStep } from "@/lib/auth/second-step";
import { backTo } from "@/lib/nav/after-sign-in";
import { SecondStepForm } from "./second-step-form";

export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("secondStep.title");
}

/** The six digits after the password, for an account that asked for them (src/proxy.ts sends it here; docs/QUEUE.md SA3). */
export default async function SecondStepPage(props: { searchParams: Promise<{ next?: string }> }) {
  const { next: asked } = await props.searchParams, next = asked === RESET_PAGE ? RESET_PAGE : (backTo(asked) ?? "/dashboard/overview");
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: { session } } = await supabase.auth.getSession();
  if (!needsSecondStep(user, session?.access_token)) redirect(next);
  return <SecondStepForm next={next} />;
}
