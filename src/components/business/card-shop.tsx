import { getTranslations } from "next-intl/server";
import { cardLook } from "@/lib/business/card-look";
import { payPath, soldPrice, type Sold } from "@/lib/payments/shop";

/** WHAT IS SOLD ONLINE, on a business's own card (docs/QUEUE.md PAR-19): each product with its price and one button, which opens the page where it is paid. Whoever has no site has a shop all the same. */
export async function CardShop({ sold, colours, locale }: { sold: Sold[]; colours: string[]; locale: string }) {
  const t = await getTranslations("shop"), look = cardLook(colours);
  return (
    <section aria-labelledby="card-shop" data-testid="card-shop" className="mx-auto w-full max-w-xl px-6 pb-8" style={{ "--card-accent": look.accent, "--card-ink": look.ink } as React.CSSProperties}>
      <h2 id="card-shop" className="text-lg font-semibold text-foreground">{t("online")}</h2>
      <ul className="mt-3">
        {sold.map((p) => (
          <li key={p.id} data-testid="card-sold" className="flex items-center justify-between gap-4 border-b border-divider py-3 last:border-0">
            <span className="min-w-0 break-words"><span className="font-semibold text-foreground">{p.name}</span>{p.description && <span className="line-clamp-2 block text-sm text-muted">{p.description}</span>}
              <span className="mt-0.5 block text-sm tabular-nums text-body">{soldPrice(p, locale)}{p.is_recurring && ` ${t(p.recurring_interval === "year" ? "aYear" : "aMonth")}`}</span></span>
            <a href={payPath(p.id)} aria-label={t("buyOne", { name: p.name })} className="business-card-main inline-flex min-h-[44px] shrink-0 items-center rounded-full px-5 text-sm font-semibold">{t("buy")}</a>
          </li>
        ))}
      </ul>
    </section>
  );
}
