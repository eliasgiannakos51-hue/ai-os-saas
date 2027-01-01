"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { formatNumber } from "@/lib/format-number";
import { WAITING_CHANGED } from "@/lib/waiting/list";

const AGAIN_MS = 60_000;

/** HOW MANY WAIT FOR A YES, beside Settings and never a row of its own (docs/MASTER.md, Part 18 §6). Nothing at all when nothing waits. Counted when a page opens, at most once a minute, and after every answer. */
export function WaitingNumber({ className = "", words = false, onClick }: { className?: string; words?: boolean; onClick?: () => void }) {
  const t = useTranslations("waiting"), locale = useLocale(), pathname = usePathname();
  const [count, setCount] = useState(0), asked = useRef(0);
  useEffect(() => {
    const ask = () => {
      asked.current = Date.now();
      void fetch("/api/waiting").then((r) => r.json()).then((d) => { if (d?.ok) setCount(d.items.length); }).catch(() => undefined);
    };
    if (Date.now() - asked.current > AGAIN_MS) ask();
    window.addEventListener(WAITING_CHANGED, ask);
    return () => window.removeEventListener(WAITING_CHANGED, ask);
  }, [pathname]);
  if (!count) return null;
  return (
    <Link href="/dashboard/waiting" onClick={onClick} data-testid="waiting-number" aria-label={t("number", { count })} className={words ? "chip-link" : `flex h-11 min-w-[44px] items-center justify-center rounded-item px-2 text-xs font-medium tabular-nums text-foreground hover:bg-panel-hover ${className}`}>
      {words ? t("number", { count }) : formatNumber(count, locale)}
    </Link>
  );
}
