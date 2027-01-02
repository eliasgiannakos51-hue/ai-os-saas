import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PayPage } from "@/components/payments/pay-page";

/** Where a customer lands when Stripe has taken the payment. It reads nothing and promises nothing: what was paid is in Stripe's own message and in the seller's Payments. */
export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("shop"))("paid"), robots: { index: false, follow: false } };
}

export default async function PaidPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  // Whoever comes back from Stripe's page for their subscription may have paid nothing there.
  const t = await getTranslations("shop"), looked = (await searchParams).from === "subscription";
  return <PayPage title={t(looked ? "looked" : "paid")} madeWith={t("madeWith")}><p className="mt-3 text-base leading-relaxed text-body">{t(looked ? "lookedWhy" : "paidWhy")}</p></PayPage>;
}
