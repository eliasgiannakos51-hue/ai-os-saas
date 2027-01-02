import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ChevronRight } from "lucide-react";
import type { CommonProject } from "@/lib/team/project";

/** A PROJECT THE TEAM HAS IN COMMON (docs/QUEUE.md TM46.3; lib/team/project.ts): what it is for, its notes, and what is in it at this moment. What can be drawn here opens; of the rest, the name. */
export async function TeamProject({ id, project }: { id: string; project: CommonProject }) {
  const t = await getTranslations("teamSpace.project"), say = await getTranslations();
  return (
    <div data-testid="team-project" className="mt-6 flex flex-col gap-8">
      {project.goal && <section><h2 className="text-[13px] font-medium text-muted">{t("goal")}</h2><p dir="auto" className="mt-1 whitespace-pre-line break-words text-sm text-body">{project.goal}</p></section>}
      <section aria-labelledby="team-project-things">
        <h2 id="team-project-things" className="text-base font-semibold text-foreground">{t("things")}</h2>
        {project.things.length === 0 ? <p data-testid="team-project-empty" className="mt-2 text-sm text-body">{t("empty")}</p> : (
          <ul className="mt-2 flex flex-col">
            {project.things.map((x) => {
              const words = <><span dir="auto" className="block break-words text-sm text-foreground">{x.title || t("unnamed")}</span><span className="block text-[13px] text-muted">{say(x.titleKey as never)}</span></>;
              return (
                <li key={x.key} data-testid="team-project-thing" data-opens={x.opens}>
                  {x.opens ? <Link href={`/dashboard/team?item=${id}&thing=${encodeURIComponent(x.key)}`} className="flex min-h-[52px] items-center justify-between gap-3 rounded-item py-1.5 hover:underline"><span className="min-w-0">{words}</span><ChevronRight className="h-4 w-4 shrink-0 text-muted rtl:rotate-180" aria-hidden="true" /></Link> : <div className="flex min-h-[52px] flex-col justify-center py-1.5">{words}</div>}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {project.notes && <section><h2 className="text-[13px] font-medium text-muted">{t("notes")}</h2><p dir="auto" className="mt-1 whitespace-pre-line break-words text-sm text-body">{project.notes}</p></section>}
    </div>
  );
}
