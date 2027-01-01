import { Clock, ExternalLink, Mail, MapPin, Phone } from "lucide-react";
import { useTranslations } from "next-intl";
import { dayNames, localNow, openNow, priceText, spansText, type Profile } from "@/lib/business/profile";
import { callHref, cardLook, latinName, mapHref } from "@/lib/business/card-look";

/**
 * THE CARD OF A BUSINESS (docs/MASTER.md, Part 18 §5.2 and §6: «καθαρή, φωτεινή εμφάνιση με τα χρώματα
 * του Brand Kit, όχι το σκούρο θέμα του Ionexa»). Drawn on the page where it is written and at its own
 * address by this one component, so what its owner sees is what a customer opens. What was not
 * written is not there: no empty heading and no «coming soon».
 */
export function BusinessCard({ profile: p, logo, locale, now, live }: { profile: Omit<Profile, "tone" | "answered">; logo: string | null; locale: string; /** When it is read, for «open now». */ now: string; /** At its own address its buttons call and open; beside the editor they are only seen. */ live: boolean }) {
  const t = useTranslations("business.card"), look = cardLook(p.colours), at = new Date(now), open = openNow(p, at), today = localNow(at, p.timezone).day, days = dayNames(locale);
  const act = "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold";
  const press = (href: string, outside = false) => (live ? { href, ...(outside ? { target: "_blank", rel: "noopener noreferrer" } : {}) } : {});
  return (
    <div data-testid="business-card" className="business-card flex min-h-full flex-col bg-background text-body" style={{ "--card-accent": look.accent, "--card-ink": look.ink } as React.CSSProperties}>
      <header className="business-card-band px-6 pb-8 pt-10 text-center">
        {logo ? (
          // eslint-disable-next-line @next/next/no-img-element -- a signed address of the owner's own picture
          <img src={logo} alt="" className="mx-auto h-20 w-20 rounded-card bg-paper object-contain p-2" />
        ) : null}
        <h1 className="mt-4 break-words text-3xl font-semibold leading-tight">{p.name || t("noName")}</h1>
        {/* Somebody who does not read Greek can say it, and show it to a taxi. */}
        {locale !== "el" && /\p{Script=Greek}/u.test(p.name) && <p data-testid="card-latin" lang="el-Latn" className="mt-1 text-lg opacity-90">{latinName(p.name)}</p>}
        {p.kind && <p className="mt-1.5 text-base opacity-90">{p.kind}</p>}
        {open && (
          <p data-testid="card-open" className="mt-4 inline-flex items-center gap-2 text-sm font-semibold">
            <Clock className="h-4 w-4" aria-hidden="true" />
            {open.open ? t("openUntil", { time: open.until ?? "" }) : t("closedNow")}
          </p>
        )}
      </header>
      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-9 px-6 py-8">
        {(p.phone || p.address || p.links.length > 0) && (
          <nav aria-label={t("contact")} className="flex flex-wrap justify-center gap-2">
            {p.phone && <a {...press(callHref(p.phone))} className={`${act} business-card-main`}><Phone className="h-4 w-4" aria-hidden="true" />{t("call")}</a>}
            {p.address && <a {...press(mapHref(p.name, p.address), true)} className={`${act} bg-panel text-foreground`}><MapPin className="h-4 w-4" aria-hidden="true" />{t("map")}</a>}
            {p.links.map((l) => <a key={l.url} {...press(l.url, true)} className={`${act} bg-panel text-foreground`}><ExternalLink className="h-4 w-4" aria-hidden="true" />{l.label || new URL(l.url).hostname}</a>)}
          </nav>
        )}
        {p.about && <p className="whitespace-pre-line text-center text-base leading-relaxed">{p.about}</p>}
        {p.products.length > 0 && (
          <section aria-labelledby="card-prices">
            <h2 id="card-prices" className="text-lg font-semibold text-foreground">{t("prices")}</h2>
            <ul className="mt-3">
              {p.products.map((x) => (
                <li key={x.id} data-testid="card-product" className="flex items-baseline justify-between gap-4 border-b border-divider py-3 last:border-0">
                  <span className="min-w-0 break-words"><span className="font-semibold text-foreground">{x.name}</span>{x.note && <span className="block text-sm text-muted">{x.note}</span>}</span>
                  {x.price !== null && <span className="shrink-0 font-semibold tabular-nums text-foreground">{priceText(x.price, p.currency, locale)}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
        {p.hours && (
          <section aria-labelledby="card-hours">
            <h2 id="card-hours" className="text-lg font-semibold text-foreground">{t("hours")}</h2>
            <dl className="mt-3 grid gap-2">
              {p.hours.map((spans, i) => (
                <div key={i} className={`flex justify-between gap-4 ${i === today ? "font-semibold text-foreground" : ""}`}>
                  <dt>{days[i]}</dt>
                  <dd className="tabular-nums">{spans.length ? spansText(spans) : t("closed")}</dd>
                </div>
              ))}
            </dl>
            {p.closed.length > 0 && <p className="mt-3 text-sm text-muted">{t("alsoClosed", { days: p.closed.map((d) => new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`))).join(", ") })}</p>}
          </section>
        )}
        {p.faq.length > 0 && (
          <section aria-labelledby="card-faq">
            <h2 id="card-faq" className="text-lg font-semibold text-foreground">{t("faq")}</h2>
            <div className="mt-2">
              {p.faq.map((f) => (
                <details key={f.q} className="border-b border-divider last:border-0">
                  <summary className="flex min-h-[44px] cursor-pointer items-center py-2 font-semibold text-foreground">{f.q}</summary>
                  <p className="whitespace-pre-line pb-4 leading-relaxed">{f.a}</p>
                </details>
              ))}
            </div>
          </section>
        )}
        {(p.address || p.phone || p.email) && (
          <address className="grid gap-2 text-sm not-italic text-muted">
            {p.address && <span className="flex items-center gap-2"><MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />{p.address}</span>}
            {p.phone && <span className="flex items-center gap-2"><Phone className="h-4 w-4 shrink-0" aria-hidden="true" /><bdi>{p.phone}</bdi></span>}
            {p.email && <span className="flex items-center gap-2"><Mail className="h-4 w-4 shrink-0" aria-hidden="true" />{live ? <a href={`mailto:${p.email}`} className="inline-flex min-h-[44px] items-center underline underline-offset-4">{p.email}</a> : p.email}</span>}
          </address>
        )}
      </div>
    </div>
  );
}
