import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { SharedView } from "@/components/client-link/shared-view";
import { SlideCanvas } from "@/components/presentations/slide-canvas";
import { BoardPicture } from "@/components/whiteboard/board-picture";
import { TeamComments, type Proposals } from "@/components/team/team-comments";
import { TeamCopy } from "@/components/team/team-copy";
import { TeamProject } from "@/components/team/team-project";
import type { CommonProject } from "@/lib/team/project";
import type { SharedItem } from "@/lib/client-link/store";
import type { Drawn } from "@/lib/team/space-store";
import type { TeamComment } from "@/lib/team/comments";
import type { TeamKind } from "@/lib/team/space";

/** Something the team has in common, as it is now (docs/QUEUE.md TM46.3), drawn as the page behind a link draws it: nothing of it is written here, and whoever wants to change it makes it their own. */
export async function TeamItemView({ id, kind, title, by, item, project = null, thing = null, mayCopy, mayWrite, talk }: { /** What a common project holds (lib/team/project.ts). */ project?: CommonProject | null; /** One thing of a project, by its key. */ thing?: string | null; id: string; kind: TeamKind; title: string; by: string; item: Drawn | null; mayCopy: boolean; /** Several may write in it at once (components/team/team-write.tsx). */ mayWrite: boolean; talk: { first: TeamComment[]; people: string[]; me: string; mayWrite: boolean; mayTakeAny: boolean; proposals: Proposals | null } }) {
  const t = await getTranslations("teamSpace"), say = await getTranslations("teamTalk"), parts = (item?.parts ?? []).map((p) => ({ key: p.key, name: p.name }));
  // A sheet and a dashboard are spoken of as a whole; a document by its sections and a presentation by its slides, and both as a whole too.
  const about = (part: string, label: string) => <TeamComments item={id} part={part} label={label} parts={kind === "sheet" || kind === "dashboard" || kind === "whiteboard" || kind === "project" ? [] : parts} first={talk.first} people={talk.people} me={talk.me} mayWrite={talk.mayWrite} mayTakeAny={talk.mayTakeAny} proposals={talk.proposals} />;
  // For whoever only looks, where nobody has said anything of the whole there is nothing under its heading.
  const ofWhole = talk.mayWrite || talk.first.some((c) => c.part === "");
  return (
    <div data-testid="team-item-view" data-kind={kind} className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <Link href={thing ? `/dashboard/team?item=${id}` : "/dashboard/team"} data-testid="team-back" className="inline-flex min-h-[44px] items-center text-sm text-muted underline underline-offset-4 hover:text-foreground">{thing ? t("project.back") : t("back")}</Link>
      <h1 dir="auto" className="mt-2 break-words text-2xl font-semibold text-foreground">{project?.name || item?.title || title}</h1>
      {by && <p className="mt-1 text-sm text-muted">{t("by", { name: by })}</p>}
      {project ? (
        <>
          <TeamProject id={id} project={project} />
          {ofWhole && <section aria-labelledby="team-whole" className="mt-10">
            <h2 id="team-whole" className="text-base font-semibold text-foreground">{say("whole")}</h2>
            {about("", project.name || title)}
          </section>}
        </>
      ) : !item ? <p data-testid="team-item-gone" className="mt-6 text-sm text-body">{t("gone")}</p> : (
        <>
          {mayWrite && (
            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1">
              <Link href={`/dashboard/team?item=${id}&write=1`} data-testid="team-write-open" className="btn-outline">{t("write")}</Link>
              <p className="min-w-0 flex-1 basis-52 text-[13px] text-muted">{t("writeWhy")}</p>
            </div>
          )}
          {mayCopy && <TeamCopy id={id} thing={thing} />}
          {kind === "whiteboard" ? item.board && <div className="mt-6"><BoardPicture board={item.board} label={item.title || title} /></div> : kind === "sheet" || kind === "dashboard" ? <div className="-mx-4 sm:-mx-6"><SharedView item={item} kind={kind} /></div> : (
            <div className="mt-6 flex flex-col gap-8">
              {item.parts.map((p, i) => (
                <section key={p.key} data-testid="team-part" aria-label={p.name || undefined}>
                  {p.is === "words" && <div className="client-words text-body" dangerouslySetInnerHTML={{ __html: p.html }} />}
                  {p.is === "slide" && item.deck && <div className="overflow-hidden rounded-card bg-panel p-1.5"><SlideCanvas deck={item.deck} index={p.index} imageUrl={pictureIn(item, p.index)} label={p.name || String(i + 1)} /></div>}
                  {about(p.key, p.name || String(i + 1))}
                </section>
              ))}
            </div>
          )}
          {!thing && ofWhole && (
            <section aria-labelledby="team-whole" className="mt-10">
              <h2 id="team-whole" className="text-base font-semibold text-foreground">{say("whole")}</h2>
              {about("", item.title || title)}
            </section>
          )}
        </>
      )}
    </div>
  );
}
const pictureIn = (item: SharedItem, index: number): string | null => { const image = item.deck?.slides[index]?.image; return image?.kind === "own" ? image.path : ((image as { url?: string } | null | undefined)?.url ?? null); };
