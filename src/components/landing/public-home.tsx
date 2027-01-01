import Image from "next/image";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { BuildField } from "@/components/landing/build-field";
import { DeletedAccountBanner } from "@/components/landing/deleted-account-banner";
import { Earth } from "@/components/brand/earth";
import { Logo } from "@/components/logo";
import { getPlan } from "@/lib/billing/plans";
import { FOOTER_LINKS } from "@/lib/footer-links";
import { signupHref } from "@/lib/landing/first-ask";

/**
 * THE FRONT PAGE (docs/QUEUE.md PS1, the owner's directive 38): one field, the tools as they are, and
 * three things that are true. The pictures are the product's own screens, taken from a real build by
 * scripts/generate-home-shots.mjs with the data of the browser tests, and each says «Παράδειγμα».
 *
 * NO REVIEW, NO NUMBER OF USERS, NO STAR: nobody has written one. What a free account gets is read
 * from the plans (lib/billing/plans.ts) and not typed here.
 */
export const SHOT_SIZE = { width: 1120, height: 700 };

export async function PublicHome() {
  const t = await getTranslations("landing.home"), tPage = await getTranslations("landing"), tPromise = await getTranslations("promise");
  const examples = [t("example1"), t("example2"), t("example3")];
  const tools = [
    { id: "site", title: t("site.title"), body: t("site.body") }, { id: "document", title: t("document.title"), body: t("document.body") },
    { id: "analyze", title: t("analyze.title"), body: t("analyze.body") }, { id: "slides", title: t("slides.title"), body: t("slides.body") },
    { id: "posts", title: t("posts.title"), body: t("posts.body") }, { id: "meetings", title: t("meetings.title"), body: t("meetings.body") },
  ];
  const how = [{ title: t("how1.title"), body: t("how1.body") }, { title: t("how2.title"), body: t("how2.body") }, { title: t("how3.title"), body: t("how3.body") }];
  return (
    <div className="min-h-[100dvh] bg-background">
      {/* The language is in the corner of every public page (src/components/global-controls.tsx): on a phone this row leaves it its place. */}
      <header className="mx-auto flex max-w-6xl items-center gap-2 py-4 pe-20 ps-4 sm:pe-24 sm:ps-6 xl:pe-6">
        <Link href="/" className="inline-flex min-h-[44px] items-center" aria-label="Ionexa"><Logo px={28} /></Link>
        <nav className="ms-auto flex items-center gap-1 text-sm">
          <Link href="/pricing" className="hidden min-h-[44px] items-center px-3 text-muted transition-colors hover:text-foreground sm:inline-flex">{tPage("footer.pricing")}</Link>
          <Link href="/login" className="btn-outline inline-flex min-h-[44px] items-center px-4">{tPage("logIn")}</Link>
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
        <DeletedAccountBanner />
        <section className="flex flex-col items-center pb-16 pt-10 text-center sm:pt-16">
          <Earth variant="large" px={120} label="" />
          <h1 className="mt-8 max-w-3xl text-balance text-3xl font-semibold tracking-tight text-foreground sm:text-5xl">{tPromise("oneSentence")}</h1>
          <p className="mt-5 max-w-xl text-pretty text-base leading-relaxed text-muted">{tPage("description")}</p>
          <div className="mt-10 w-full"><BuildField examples={examples} /></div>
        </section>

        <section aria-labelledby="tools-title" className="py-12">
          <h2 id="tools-title" className="text-2xl font-semibold text-foreground">{t("toolsTitle")}</h2>
          <p className="mt-2 text-muted">{t("toolsLead")}</p>
          <ul className="mt-8 grid gap-6 md:grid-cols-2">
            {tools.map(({ id, title, body }, i) => (
              <li key={id} data-testid="home-tool" className="overflow-hidden rounded-card bg-panel">
                <Image src={`/marketing/tools/${id}.webp`} alt="" {...SHOT_SIZE} sizes="(min-width: 768px) 560px, 100vw" priority={i === 0} className="block h-auto w-full" />
                <div className="p-5">
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="font-semibold text-foreground">{title}</h3>
                    <span className="shrink-0 text-xs text-muted">{t("sample")}</span>
                  </div>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted">{body}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="how-title" className="py-12">
          <h2 id="how-title" className="text-2xl font-semibold text-foreground">{t("howTitle")}</h2>
          <div className="mt-8 grid gap-8 md:grid-cols-3">
            {how.map(({ title, body }) => (
              <div key={title}>
                <h3 className="font-semibold text-foreground">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{body}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-8 rounded-card bg-panel px-6 py-10 text-center">
          <h2 className="text-2xl font-semibold text-foreground">{t("freeTitle")}</h2>
          <p className="mx-auto mt-3 max-w-xl text-muted">{t("freeBody", { credits: getPlan("free")?.monthlyCredits ?? 0 })}</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link href={signupHref("")} className="btn-outline inline-flex min-h-[44px] items-center px-5 font-semibold">{tPage("signUp")}</Link>
            <Link href="/pricing" className="inline-flex min-h-[44px] items-center px-4 text-muted underline underline-offset-4 transition-colors hover:text-foreground">{t("prices")}</Link>
          </div>
        </section>
      </main>
      <footer className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-5 px-4 pb-10 text-xs text-muted sm:px-6">
        {FOOTER_LINKS.map(({ href, labelKey }) => <Link key={href} href={href} className="inline-flex min-h-[44px] items-center transition-colors hover:text-foreground">{tPage(labelKey)}</Link>)}
      </footer>
    </div>
  );
}
