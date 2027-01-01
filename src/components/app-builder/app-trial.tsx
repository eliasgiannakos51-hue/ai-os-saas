"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AppFace } from "@/components/app-builder/app-face";
import { memoryData } from "@/lib/apps/app-data";
import type { AppDefinition } from "@/lib/apps/app-plan";
import { tryApp, type AppVerdict } from "@/lib/apps/try-app";

/** The app drawn once more, out of sight and on nothing but this page's memory, for the hand that tries it (lib/apps/try-app.ts). Says what came of it, once. */
export function AppTrial({ definition, onVerdict }: { definition: AppDefinition; onVerdict: (verdict: AppVerdict) => void }) {
  const root = useRef<HTMLDivElement>(null), data = useMemo(() => memoryData(), []), say = useRef(onVerdict);
  const [screen, setScreen] = useState<string | null>(definition.screens[0]?.key ?? null);
  say.current = onVerdict;
  useEffect(() => {
    let off = false;
    const day = new Date().toISOString().slice(0, 10);
    void tryApp(root.current!, definition, day, () => off).then((verdict) => { if (!off) say.current(verdict); });
    return () => { off = true; };
  }, [definition]);
  return (
    <div ref={root} hidden aria-hidden="true" data-testid="app-trial">
      <AppFace title={definition.title} screens={definition.screens} collections={definition.collections} data={data} screenKey={screen} onScreen={setScreen} />
    </div>
  );
}
