"use client";

import { useTranslations } from "next-intl";
import { isRefusedFor, type RefusedFor } from "@/lib/safety/rules";

/** What is said when something is not made (lib/safety/content-check.ts): why, and that nothing was paid. Null for every other answer. */
export function useNotAllowed(): (data: unknown) => string | null {
  const t = useTranslations("notAllowed");
  const why: Record<RefusedFor, string> = { child: t("child"), sexual: t("sexual"), violence: t("violence"), person: t("person"), political: t("political"), fake_event: t("fakeEvent"), copied: t("copied"), watermark: t("watermark") };
  return (data) => {
    const d = data as { code?: unknown; reason?: unknown } | null;
    return d?.code === "not_allowed" && isRefusedFor(d.reason) ? `${why[d.reason]} ${t("free")}` : null;
  };
}
