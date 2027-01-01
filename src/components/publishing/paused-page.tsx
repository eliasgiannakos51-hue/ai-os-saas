import { getTranslations } from "next-intl/server";

/**
 * What a stranger sees where an app or a game is paused for a while (the owner's «31», part 7:
 * «ουδέτερη σελίδα χωρίς αναφορά σε πληρωμή»). It says nothing of why: that is between the account
 * and IONEXA. Sites have the same words in src/app/s/[subdomain]/route.ts.
 */
export async function PausedPage() {
  const t = await getTranslations("billingProblem");
  return (
    <main data-testid="paused-page" className="flex min-h-[100dvh] flex-col items-center justify-center gap-2 bg-background px-6 text-center">
      <h1 className="text-lg font-semibold text-foreground">{t("closedTitle")}</h1>
      <p className="text-sm text-muted">{t("closedBody")}</p>
    </main>
  );
}
