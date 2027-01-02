"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useChartSource } from "@/components/presentations/deck-chart";
import { SlidesStage } from "@/components/presentations/slides-stage";
import { TeamHead } from "@/components/team/team-head";
import { useThing } from "@/components/team/use-thing";
import { slideNow, typedOn } from "@/lib/team/things";
import type { Deck, Slide } from "@/lib/presentations/deck";

const SAID = { tab: (n: number) => String(n) };

/** ONE PRESENTATION, WRITTEN BY SEVERAL PEOPLE AT ONCE (docs/QUEUE.md CO51.1; the switch "team-space"), on the same slides that one writes alone on (components/presentations/slides-stage.tsx). By hand only: no model and no credits. */
export function TeamSlides({ id, first, by }: { id: string; first: { rev: number; title: string; body: Deck }; /** Whose it is; empty for one's own. */ by: string }) {
  const t = useTranslations("teamWrite"), source = useChartSource(), [at, setAt] = useState(0), began = useRef<{ deck: Deck; at: number } | null>(null);
  const thing = useThing({ id, kind: "slides", first, said: SAID, moved: (was, now) => setAt((n) => slideNow(was, now, n)) }), deck = thing.body, on = Math.min(at, deck.slides.length - 1);
  const tell = (n: number) => { setAt(n); thing.at(n); };
  const picture = (slide: Slide): string | null => (!slide.image ? null : slide.image.kind === "own" ? `/api/team/picture?item=${id}&file=${encodeURIComponent(slide.image.path)}` : slide.image.url);
  const there = thing.here.filter((h) => h.place === on).map((h) => h.name);
  return (
    <div data-testid="team-slides" className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-6 sm:px-6">
      <Link href={`/dashboard/team?item=${id}`} data-testid="team-write-back" className="inline-flex min-h-[44px] items-center self-start text-sm text-muted underline underline-offset-4 hover:text-foreground">{t("back")}</Link>
      <h1 dir="auto" className="break-words text-2xl font-semibold text-foreground">{thing.title || deck.title}</h1>
      <TeamHead id={id} api="/api/team/thing" by={by} here={thing.here} stamp={thing.stamp} over={thing.over} state={thing.state} onPutBack={(d) => thing.putBack(d.body)} />
      {there.length > 0 && <p data-testid="team-slide-here" className="text-sm text-muted">{t("onSlide", { names: there.join(", "), n: on + 1 })}</p>}
      {/* What is typed is put together with what the slide was when the typing began, so nobody's words are written over. */}
      <div onFocusCapture={() => { began.current = { deck: thing.body, at: on }; }}>
        <SlidesStage
          deck={deck}
          at={on}
          onAt={tell}
          onChange={(next, to) => {
            const from = began.current;
            thing.change((now) => typedOn(from, now, next, on, SAID));
            began.current = null;
            tell(Math.min(to ?? on, next.slides.length - 1));
          }}
          onUndo={() => thing.undo()}
          canUndo={thing.canUndo}
          saving={thing.state === "writing" ? "saving" : thing.state === "saved" ? "saved" : "failed"}
          imageUrlFor={picture}
          sourceText={source}
          wide
          busy={thing.over}
          own={by === ""}
        />
      </div>
    </div>
  );
}
