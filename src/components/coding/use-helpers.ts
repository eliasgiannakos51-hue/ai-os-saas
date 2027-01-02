"use client";

import { useMemo, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { useTranslations } from "next-intl";
import { useCostOf } from "@/components/credits/use-cost-estimate";
import { again, markOf, pieceAsk, pieceWords, readJob, readReview, resumed, reviewMessage, settled, startable, without, type Finding, type Job, type Piece, type Review } from "@/lib/coding/job";
import { modelForPower, type PowerLevel } from "@/lib/coding/power";
import { pickFiles, projectChars, type ChangedFile } from "@/lib/coding/project";
import { asSource, toStored, withChanges, type Talk, type WorkFile } from "@/lib/coding/stage";
import { WorkController } from "@/lib/work/client";

/**
 * THE HELPERS OF A BIG JOB, FROM THE PAGE (docs/QUEUE.md CD52; lib/coding/job.ts says who may start and when). The page asks for
 * each piece apart and puts what comes back into the files as they stand at that moment: two helpers never bring the same
 * file, so the order they finish in changes nothing. What came is kept after every piece, and a page that closes in the
 * middle finds the plan as it was, with what was being worked on marked as stopped.
 */
export type HelperWork = null | "plan" | "helpers" | "review";
type Now = { files: WorkFile[]; talk: Talk[]; saved: { id: string | null; title: string } };
type Answer = { ok?: boolean; code?: string; creditsCharged?: number; say?: string; changed?: ChangedFile[]; findings?: Finding[]; left?: number; id?: string | null; title?: string; talk?: Talk[] } | null;

export function useHelpers(p: {
  now: MutableRefObject<Now>;
  talk: Talk[];
  files: WorkFile[];
  power: PowerLevel;
  locale: string;
  systemChars: number;
  abort: MutableRefObject<AbortController | null>;
  setTalk: Dispatch<SetStateAction<Talk[]>>;
  setWork: (work: HelperWork) => void;
  put: (files: WorkFile[], more?: { keep?: string }) => void;
  keep: () => void;
  /** The conversation has a row of its own now. */
  onSaved: (id: string | null, title: string) => void;
  onBrought: (files: WorkFile[], first: string | null) => void;
  refreshCredits: () => void;
  errorText: (code: string) => string;
}) {
  const t = useTranslations("coding.helpers"), costOf = useCostOf("codeChange"), model = modelForPower(p.power), running = useRef(false);
  const read = (talk: readonly Talk[]): Job | null => readJob(talk.findLast((turn) => turn.job !== undefined)?.job);
  // While nobody works here, «working» is what a closed page left behind.
  const job = useMemo(() => { const j = read(p.talk); return j && !running.current ? resumed(j) : j; }, [p.talk]);
  const review = useMemo(() => readReview(p.talk.findLast((turn) => turn.review !== undefined)?.review), [p.talk]);

  const write = (talk: Talk[]) => { p.now.current = { ...p.now.current, talk }; p.setTalk(talk); };
  /** The plan, as it is at that moment and not as it was drawn: helpers finish while the page is being drawn. */
  function change(next: (j: Job) => Job | null) {
    const { talk } = p.now.current, at = talk.findLastIndex((turn) => turn.job !== undefined), j = at < 0 ? null : readJob(talk[at].job);
    if (!j) return;
    const made = next(j);
    write(talk.map((turn, i) => { if (i !== at) return turn; const { job: _was, ...rest } = turn; return made ? { ...rest, job: made } : rest; }));
  }
  const piece = (at: number, more: Partial<Piece>) => change((j) => ({ ...j, pieces: j.pieces.map((q, i) => (i === at ? { ...q, ...more } : q)) }));

  async function ask(body: Record<string, unknown>, controller: WorkController): Promise<Answer> {
    const { files, saved } = p.now.current;
    const d = (await fetch("/api/coding/helpers", { method: "POST", headers: controller.headers({ "Content-Type": "application/json" }), signal: controller.signal, body: JSON.stringify({ id: saved.id, files: toStored(files), power: p.power, language: p.locale, ...body }) }).then((r) => r.json()).catch(() => null)) as Answer;
    p.refreshCredits();
    return d;
  }
  /** One press of Stop is for all of them: they carry one name (lib/work/client.ts). */
  function begin(work: HelperWork): WorkController {
    const controller = new WorkController();
    p.abort.current = controller;
    p.setWork(work);
    return controller;
  }
  const finish = () => { p.abort.current = null; p.setWork(null); };
  const why = (d: Answer, controller: WorkController) => p.errorText(controller.signal.aborted ? "stopped" : String(d?.code ?? ""));

  async function plan(words: string) {
    const before = p.now.current.talk, controller = begin("plan");
    p.setTalk([...before, { role: "user", text: words }]);
    const d = await ask({ act: "plan", ask: words, title: p.now.current.saved.title || undefined, talk: before }, controller);
    if (d?.ok && d.talk) {
      write(d.talk);
      change((j) => ({ ...j, limit: j.pieces.reduce((n, q) => n + priceOf(j, q).hold, 0) }));
      p.onSaved(d.id ?? null, String(d.title ?? ""));
      p.keep();
    } else write([...before, { role: "user", text: words }, { role: "tool", text: why(d, controller) }]);
    finish();
  }

  /** The same count of letters as the server holds for (api/coding/helpers). */
  function priceOf(j: Pick<Job, "ask" | "pieces">, q: Piece): { credits: number; hold: number } {
    const at = j.pieces.indexOf(q), sent = pickFiles(asSource(p.now.current.files), pieceWords(q), q.files[0]).sent;
    return costOf({ inputChars: p.systemChars + projectChars(sent, pieceAsk(j, at).length), model });
  }

  async function start() {
    const first = read(p.now.current.talk);
    if (!first || running.current) return;
    running.current = true;
    const controller = begin("helpers");
    // What was there is a restore point before anybody writes.
    p.put(p.now.current.files, { keep: t("point") });
    change((j) => ({ ...j, pieces: again(j.pieces) }));
    const atWork = new Set<Promise<void>>();
    const one = async (at: number) => {
      const j = read(p.now.current.talk);
      if (!j) return;
      const d = await ask({ act: "piece", job: j, at }, controller);
      if (d?.ok) {
        const changed = d.changed ?? [];
        piece(at, { state: changed.length > 0 ? "done" : "nothing", credits: j.pieces[at].credits + (d.creditsCharged ?? 0), said: d.say ?? "", why: "" });
        if (changed.length > 0) { const next = withChanges(p.now.current.files, changed); p.put(next); p.onBrought(next, changed[0].path); } else p.keep();
      } else piece(at, { state: controller.signal.aborted ? "stopped" : "failed", credits: j.pieces[at].credits + (d?.creditsCharged ?? 0), why: controller.signal.aborted ? "" : String(d?.code ?? "failed") });
    };
    for (;;) {
      const j = read(p.now.current.talk);
      if (j && !controller.signal.aborted) for (const at of startable(j, (q) => priceOf(j, q).hold)) {
        piece(at, { state: "working", why: "", said: "" });
        const work: Promise<void> = one(at).finally(() => atWork.delete(work));
        atWork.add(work);
      }
      if (atWork.size === 0) break;
      await Promise.race(atWork);
    }
    change((j) => ({ ...j, pieces: controller.signal.aborted ? j.pieces.map((q) => (q.state === "waiting" ? { ...q, state: "stopped" as const } : q)) : settled(j) }));
    running.current = false;
    finish();
    p.keep();
    return !controller.signal.aborted;
  }

  const wanted = (): string => read(p.now.current.talk)?.ask ?? p.now.current.talk.findLast((turn) => turn.role === "user")?.text ?? "";
  const reviewPrice = useMemo(() => costOf({ inputChars: p.systemChars + reviewMessage(p.files, "").message.length, model: modelForPower(p.power === "fast" ? "normal" : p.power) }).credits, [p.files, p.power, p.systemChars, costOf]);
  async function look() {
    const controller = begin("review"), mark = markOf(p.now.current.files), d = await ask({ act: "review", ask: wanted() }, controller), { talk } = p.now.current;
    if (d?.ok && d.findings) write([...talk, { role: "tool", text: t("review.found", { count: d.findings.length }), review: { findings: d.findings, mark, left: d.left ?? 0 } satisfies Review }]);
    else write([...talk, { role: "tool", text: why(d, controller) }]);
    finish();
    p.keep();
  }
  /** It goes back to Ionexa as any other request, and is not offered twice. */
  function sent(f: Finding) {
    const { talk } = p.now.current, at = talk.findLastIndex((turn) => turn.review !== undefined), r = at < 0 ? null : readReview(talk[at].review);
    if (r) write(talk.map((turn, i) => (i === at ? { ...turn, review: { ...r, findings: r.findings.map((x) => (x.path === f.path && x.what === f.what ? { ...x, sent: true } : x)) } } : turn)));
  }

  return {
    job, review, reviewPrice,
    fresh: review !== null && review.mark === markOf(p.files),
    price: (q: Piece) => (job ? priceOf(job, q).credits : 0),
    plan, start, look, sent,
    limit: (limit: number) => change((j) => ({ ...j, limit })),
    drop: (at: number) => { change((j) => (j.pieces.length > 1 ? { ...j, pieces: without(j.pieces, at) } : null)); p.keep(); },
    leave: () => { change(() => null); p.keep(); },
  };
}
