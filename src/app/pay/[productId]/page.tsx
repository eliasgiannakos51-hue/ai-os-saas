import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { PayPage } from "@/components/payments/pay-page";
import { createAdminClient } from "@/lib/supabase/admin";
import { soldPrice, type Sold } from "@/lib/payments/shop";

/**
 * WHERE A CUSTOMER PAYS, /pay/<product> (docs/QUEUE.md PAR-19). Opened by whoever has the address: from a site, from a business card, from a message.
 * It says what is paid, how much and to whom, in the reader's own language, and the one button opens Stripe's page, where the card is written.
 *
 * NO SESSION: who pays has no account here. The product and its account are in tables that no browser reads, so the server reads them, and takes
 * out what the page says and nothing else.
 */
export const dynamic = "force-dynamic";
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Shown = Sold & { payments_accounts: { business_name: string | null; charges_enabled: boolean } | null };

async function load(id: string): Promise<Shown | null> {
  if (!ID.test(id)) return null;
  const { data } = await createAdminClient().from("payments_products").select("id, name, description, price_cents, currency, is_recurring, recurring_interval, payments_accounts!inner(business_name, charges_enabled)").eq("id", id).eq("is_active", true).maybeSingle();
  const one = data as unknown as Shown | null;
  return one?.payments_accounts?.charges_enabled ? one : null;
}

export async function generateMetadata({ params }: { params: Promise<{ productId: string }> }): Promise<Metadata> {
  const product = await load((await params).productId).catch(() => null);
  return { title: product?.name ?? (await getTranslations("shop"))("gone"), robots: { index: false, follow: false } };
}

export default async function PayProductPage({ params, searchParams }: { params: Promise<{ productId: string }>; searchParams: Promise<{ cancelled?: string; problem?: string }> }) {
  const [{ productId }, was, t, locale] = [await params, await searchParams, await getTranslations("shop"), await getLocale()];
  const product = await load(productId);
  // A product that is no longer sold is a page that says so, and not «404»: the address is on a site or in a message that somebody trusted.
  if (!product) return <PayPage title={t("gone")} madeWith={t("madeWith")}><p className="mt-3 text-base leading-relaxed text-body">{t("goneWhy")}</p></PayPage>;
  const price = soldPrice(product, locale), every = product.is_recurring ? t(product.recurring_interval === "year" ? "aYear" : "aMonth") : "";
  return (
    <PayPage from={product.payments_accounts?.business_name} title={product.name} madeWith={t("madeWith")}>
      {product.description && <p className="mt-3 whitespace-pre-line break-words text-base leading-relaxed text-body">{product.description}</p>}
      <p data-testid="pay-price" className="mt-6 text-3xl font-semibold tabular-nums text-foreground">{price}{every && <span className="ms-2 text-base font-normal text-muted">{every}</span>}</p>
      {(was.cancelled || was.problem) && <p role="status" data-testid="pay-note" className="mt-4 text-sm text-body">{t(was.problem ? "problem" : "cancelled")}</p>}
      <form action={`/api/pay/${product.id}`} method="POST" className="mt-6">
        <button type="submit" data-testid="pay-go" className="inline-flex min-h-[48px] w-full items-center justify-center rounded-item bg-button px-5 text-base font-semibold text-button-ink hover:opacity-90">{t("pay", { price })}</button>
      </form>
      <p className="mt-4 text-[13px] leading-relaxed text-muted">{t("stripe")}</p>
    </PayPage>
  );
}
