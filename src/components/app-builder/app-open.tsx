"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft } from "lucide-react";
import { AppFace } from "@/components/app-builder/app-face";
import { routeData } from "@/lib/apps/app-data";
import type { AppDefinition } from "@/lib/apps/app-plan";

/** The app on a page of its own, for the person who owns it: every screen of it, on its own rows, as big as the device (src/app/dashboard/app-builder/[id]/page.tsx). */
export function AppOpen({ appId, definition }: { appId: string; definition: AppDefinition }) {
  const t = useTranslations("dashboard.appBuilder.run");
  const [screen, setScreen] = useState<string | null>(null), data = useMemo(() => routeData(`/api/apps/${appId}/records`), [appId]);
  return (
    <div className="mx-auto flex h-[calc(100dvh-8rem)] w-full max-w-xl flex-col gap-3 px-4 py-4 md:h-[calc(100vh-4rem)]" data-testid="app-open-page">
      <h1 className="sr-only">{definition.title}</h1>
      <Link href={`/dashboard/app-builder?record=${appId}`} className="btn-quiet w-fit" data-testid="app-run-back"><ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />{t("back")}</Link>
      <div className="app-open-frame min-h-0 flex-1"><AppFace title={definition.title} screens={definition.screens} collections={definition.collections} look={definition.look} data={data} screenKey={screen} onScreen={setScreen} /></div>
    </div>
  );
}
