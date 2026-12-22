"use client";

import { useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { BookOpen, CalendarDays, Check, ClipboardList, Download, Layers, Network, RotateCcw, X } from "lucide-react";
import { MindMap } from "@/components/learn/mind-map";
import { ToolShell, OPTION, type ShellTurn } from "@/components/shell/tool-shell";
import { CostEstimateHint } from "@/components/credits/cost-estimate";
import { useCredits } from "@/components/credits/credits-context";
import { WorkController, stopWork } from "@/lib/work/client";
import { estimateForAction } from "@/lib/billing/estimate";
import { DEFAULTS } from "@/lib/billing/pricing-config";
import { LEARN_MODEL, grade, lessonMessage, lessonSystemPrompt, planToIcs, type LearnKind, type Lesson, type Question } from "@/lib/learn/lesson";

/**
 * LEARN (2026-12-20, the owner's list of 510: 206-225, 390, 501 — a tile
 * of their own because they fitted neither Chat nor Games). Four kinds:
 * a lesson with questions that check it, a test, flashcards, a study
 * plan. The words go to api/learn; what comes back is data
 * (lib/learn/lesson.ts) that this page draws. Answers are graded here, by
 * code (grade), never by asking the model whether it was right; a plan
 * becomes a calendar file here too (planToIcs).
 */
export function LearnShell() {
  const t = useTranslations("dashboard.learn");
  const tNames = useTranslations("dashboard.tools.names");
  const locale = useLocale();
  const { accountCreditPriceEur, planSlug, refresh: refreshCredits } = useCredits();
  const [kind, setKind] = useState<LearnKind>("lesson");
  const [turns, setTurns] = useState<ShellTurn[]>([]);
  const [running, setRunning] = useState(false);
  const [length, setLength] = useState(0);
  const [lesson, setLesson] = useState<Lesson | null>(null);
  // Each answer from the model is a new set of questions: answers typed into the last one must not carry over.
  const [version, setVersion] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  // Every key written out, so the message slicer can see which ones this screen needs.
  const kindName: Record<LearnKind, string> = { lesson: t("kind.lesson"), test: t("kind.test"), cards: t("kind.cards"), plan: t("kind.plan"), map: t("kind.map") };
  const placeholder: Record<LearnKind, string> = { lesson: t("placeholder.lesson"), test: t("placeholder.test"), cards: t("placeholder.cards"), plan: t("placeholder.plan"), map: t("placeholder.map") };
  const icons: Record<LearnKind, React.ReactNode> = {
    lesson: <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />,
    test: <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />,
    cards: <Layers className="h-3.5 w-3.5" aria-hidden="true" />,
    plan: <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />,
    map: <Network className="h-3.5 w-3.5" aria-hidden="true" />,
  };

  const say = (role: "user" | "tool", text: string) => setTurns((list) => [...list, { id: `${role}${list.length}`, role, text }]);

  async function send(text: string) {
    const said = text.trim();
    if (!said || running) return;
    say("user", said);
    setRunning(true);
    const controller = new WorkController();
    abortRef.current = controller;
    const revising = lesson && lesson.kind === kind ? lesson : null;
    try {
      const response = await fetch("/api/learn", {
        method: "POST",
        headers: controller.headers({ "Content-Type": "application/json" }),
        signal: controller.signal,
        body: JSON.stringify({ said, kind, lesson: revising, locale }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; code?: string; lesson?: Lesson } | null;
      if (!response.ok || !data?.ok || !data.lesson) {
        const code = data?.code ?? "";
        say("tool", code === "insufficient_credits" ? t("errors.credits") : code === "stopped" ? t("errors.stopped") : response.status === 429 ? t("errors.busy") : t("errors.failed"));
        return;
      }
      setLesson(data.lesson);
      setVersion((v) => v + 1);
      say("tool", data.lesson.reply || t("done"));
    } catch {
      say("tool", controller.signal.aborted ? t("errors.stopped") : t("errors.failed"));
    } finally {
      setRunning(false);
      abortRef.current = null;
      void refreshCredits();
    }
  }

  const estimate = useMemo(
    () => estimateForAction("learnLesson", { model: LEARN_MODEL, inputChars: lessonSystemPrompt("en", kind).length + lessonMessage("x".repeat(length), lesson).length, planSlug }, DEFAULTS, accountCreditPriceEur ?? undefined),
    [length, kind, lesson, planSlug, accountCreditPriceEur]
  );

  const work = lesson
    ? {
        title: lesson.title,
        actions: lesson.kind === "test" || lesson.kind === "lesson" ? (
          <button type="button" onClick={() => download(`${lesson.title}.txt`, asText(lesson, t("answers")), "text/plain")} className={OPTION} data-testid="learn-download-text">
            <Download className="h-4 w-4" aria-hidden="true" />
            TXT
          </button>
        ) : null,
        body: (
          <div className="space-y-5" data-testid="learn-work" data-kind={lesson.kind} dir="auto">
            {lesson.steps.length > 0 ? (
              <ol className="space-y-4">
                {lesson.steps.map((s, i) => (
                  <li key={i}>
                    <p className="text-sm font-semibold text-foreground">{s.heading || `${i + 1}.`}</p>
                    <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">{s.text}</p>
                  </li>
                ))}
              </ol>
            ) : null}
            {lesson.questions.length > 0 ? <QuestionSet key={version} questions={lesson.questions} /> : null}
            {lesson.cards.length > 0 ? <CardDeck key={version} cards={lesson.cards} /> : null}
            {lesson.weeks.length > 0 ? <PlanView lesson={lesson} /> : null}
            {lesson.map.length > 0 ? <MindMap key={version} title={lesson.title} nodes={lesson.map} /> : null}
            <p className="text-xs text-muted">{t("changeHint")}</p>
          </div>
        ),
      }
    : null;

  return (
    <ToolShell
      name={tNames("learn")}
      turns={turns}
      placeholder={placeholder[kind]}
      sending={running}
      onSend={(text) => void send(text)}
      onStop={() => stopWork(abortRef.current)}
      onLengthChange={setLength}
      options={(["lesson", "test", "cards", "plan", "map"] as const).map((k) => (
        <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} data-testid="learn-kind" data-kind={k} className={`${OPTION} ${kind === k ? "ring-1 ring-foreground" : ""}`}>
          {icons[k]}
          {kindName[k]}
        </button>
      ))}
      empty={{
        heading: t("empty.heading"),
        why: t("empty.why"),
        examples: [
          { key: "fractions", label: t("empty.examples.fractions") },
          { key: "history", label: t("empty.examples.history") },
          { key: "english", label: t("empty.examples.english") },
        ],
      }}
      footer={!running && length > 0 ? <CostEstimateHint credits={estimate.estimatedCredits} /> : null}
      work={work}
      onCloseWork={() => setLesson(null)}
    />
  );
}

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name.replace(/[^\p{L}\p{N} ._-]+/gu, "").trim() || "learn.txt";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The questions with an answer key at the end, to print or hand out. */
function asText(lesson: Lesson, answersHeading: string): string {
  const out = [lesson.title, ""];
  for (const s of lesson.steps) out.push(s.heading, s.text, "");
  lesson.questions.forEach((q, i) => {
    out.push(`${i + 1}. ${q.q}`);
    if (q.kind === "choice") q.options.forEach((o, j) => out.push(`   ${String.fromCharCode(65 + j)}) ${o}`));
    out.push("");
  });
  if (lesson.questions.length) {
    out.push(answersHeading);
    lesson.questions.forEach((q, i) => {
      const a = q.kind === "choice" ? `${String.fromCharCode(65 + q.answer)}) ${q.options[q.answer]}` : q.kind === "number" ? `${q.answer}${q.unit ? ` ${q.unit}` : ""}` : q.accepted[0];
      out.push(`${i + 1}. ${a} — ${q.why}`);
    });
  }
  return out.join("\n");
}

function QuestionSet({ questions }: { questions: Question[] }) {
  const t = useTranslations("dashboard.learn");
  const [given, setGiven] = useState<(string | number | null)[]>(() => questions.map(() => null));
  const [checked, setChecked] = useState(false);
  const results = questions.map((q, i) => grade(q, given[i]));
  const right = results.filter((r) => r === true).length;
  const set = (i: number, v: string | number) => setGiven((g) => g.map((x, j) => (j === i ? v : x)));

  return (
    <section className="space-y-4" data-testid="learn-questions">
      <ol className="space-y-4">
        {questions.map((q, i) => {
          const r = checked ? results[i] : null;
          return (
            <li key={i} className="space-y-2" data-testid="learn-question" data-result={r === null ? "" : r ? "right" : "wrong"}>
              <p className="text-sm text-foreground">
                <span className="text-muted">{i + 1}. </span>
                {q.q}
              </p>
              {q.kind === "choice" ? (
                <div className="flex flex-col gap-1.5">
                  {q.options.map((o, j) => {
                    const chosen = given[i] === j;
                    const isAnswer = checked && j === q.answer;
                    return (
                      <button
                        key={j}
                        type="button"
                        disabled={checked}
                        onClick={() => set(i, j)}
                        aria-pressed={chosen}
                        className={`min-h-[44px] rounded-item px-3 py-2 text-start text-sm transition-colors ${isAnswer ? "bg-success/15 text-foreground ring-1 ring-success" : chosen ? (checked ? "bg-warning/15 ring-1 ring-warning" : "bg-panel-hover ring-1 ring-foreground") : "bg-panel hover:bg-panel-hover"}`}
                      >
                        {o}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <label className="flex items-center gap-2">
                  <input
                    data-testid="learn-answer"
                    className="input min-h-[44px] w-full max-w-xs"
                    inputMode={q.kind === "number" ? "decimal" : "text"}
                    disabled={checked}
                    value={String(given[i] ?? "")}
                    onChange={(e) => set(i, e.target.value)}
                    aria-label={t("yourAnswer", { n: i + 1 })}
                  />
                  {q.kind === "number" && q.unit ? <span className="text-sm text-muted">{q.unit}</span> : null}
                </label>
              )}
              {checked ? (
                <p className={`flex items-start gap-1.5 text-xs ${r ? "text-success" : "text-warning"}`}>
                  {r ? <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <X className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                  <span>
                    {r ? t("right") : r === null ? t("unanswered", { answer: answerText(q) }) : t("wrong", { answer: answerText(q) })} <span className="text-muted">{q.why}</span>
                  </span>
                </p>
              ) : null}
            </li>
          );
        })}
      </ol>
      {checked ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm font-semibold text-foreground" data-testid="learn-score">
            {t("score", { right, total: questions.length })}
          </p>
          <button type="button" onClick={() => { setChecked(false); setGiven(questions.map(() => null)); }} className={OPTION}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            {t("again")}
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setChecked(true)} className="btn-outline min-h-[44px] font-semibold" data-testid="learn-check">
          {t("check")}
        </button>
      )}
    </section>
  );
}

function answerText(q: Question): string {
  if (q.kind === "choice") return q.options[q.answer];
  if (q.kind === "number") return `${q.answer}${q.unit ? ` ${q.unit}` : ""}`;
  return q.accepted[0];
}

function CardDeck({ cards }: { cards: { front: string; back: string }[] }) {
  const t = useTranslations("dashboard.learn");
  const [order, setOrder] = useState(() => cards.map((_, i) => i));
  const [at, setAt] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [missed, setMissed] = useState<number[]>([]);
  const [known, setKnown] = useState(0);
  const done = at >= order.length;
  const card = done ? null : cards[order[at]];

  function next(knewIt: boolean) {
    if (knewIt) setKnown((k) => k + 1);
    else setMissed((m) => [...m, order[at]]);
    setFlipped(false);
    setAt((a) => a + 1);
  }

  return (
    <section className="space-y-3" data-testid="learn-cards">
      {card ? (
        <>
          <p className="text-xs text-muted">{t("cardOf", { n: at + 1, total: order.length })}</p>
          <button
            type="button"
            onClick={() => setFlipped((f) => !f)}
            className="flex min-h-[180px] w-full items-center justify-center rounded-card bg-panel p-6 text-center text-base text-foreground ring-1 ring-border/40 transition-colors hover:bg-panel-hover"
            data-testid="learn-card"
            aria-label={flipped ? t("showFront") : t("showBack")}
          >
            <span className={flipped ? "text-foreground" : "font-semibold"}>{flipped ? card.back : card.front}</span>
          </button>
          {flipped ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => next(true)} className={OPTION} data-testid="learn-card-knew">
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                {t("knew")}
              </button>
              <button type="button" onClick={() => next(false)} className={OPTION} data-testid="learn-card-missed">
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                {t("missed")}
              </button>
            </div>
          ) : (
            <p className="text-xs text-muted">{t("tapToFlip")}</p>
          )}
        </>
      ) : (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-foreground" data-testid="learn-cards-done">
            {t("cardsDone", { known, total: order.length })}
          </p>
          {missed.length > 0 ? (
            <button type="button" onClick={() => { setOrder(missed); setMissed([]); setKnown(0); setAt(0); }} className={OPTION} data-testid="learn-cards-again">
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              {t("missedAgain", { count: missed.length })}
            </button>
          ) : null}
        </div>
      )}
    </section>
  );
}

function PlanView({ lesson }: { lesson: Lesson }) {
  const t = useTranslations("dashboard.learn");
  const today = new Date();
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const [start, setStart] = useState(iso(today));
  const [hour, setHour] = useState(18);
  const total = lesson.weeks.reduce((sum, w) => sum + w.days.reduce((s, d) => s + d.minutes, 0), 0);

  function calendar() {
    const [y, m, d] = start.split("-").map(Number);
    download(`${lesson.title}.ics`, planToIcs(lesson, new Date(y, m - 1, d), hour), "text/calendar");
  }

  return (
    <section className="space-y-3" data-testid="learn-plan">
      <p className="text-xs text-muted">{t("planTotal", { weeks: lesson.weeks.length, hours: Math.round(total / 6) / 10 })}</p>
      {lesson.weeks.map((w, i) => (
        <div key={i} className="space-y-1">
          <p className="text-sm font-semibold text-foreground">{w.label}</p>
          <ul className="space-y-1">
            {w.days.map((d, j) => (
              <li key={j} className="flex gap-3 text-sm">
                <span className="w-16 shrink-0 text-muted">{t("day", { n: d.day })}</span>
                <span className="w-14 shrink-0 text-muted">{t("minutes", { n: d.minutes })}</span>
                <span className="text-foreground">{d.task}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-muted">
          {t("startOn")}
          <input type="date" data-testid="learn-start" value={start} onChange={(e) => setStart(e.target.value)} className="input mt-1 block min-h-[44px]" />
        </label>
        <label className="text-xs text-muted">
          {t("atHour")}
          <input type="number" min={5} max={23} value={hour} onChange={(e) => setHour(Math.min(23, Math.max(5, Number(e.target.value) || 18)))} className="input mt-1 block min-h-[44px] w-20" />
        </label>
        <button type="button" onClick={calendar} className={OPTION} data-testid="learn-calendar">
          <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
          {t("calendar")}
        </button>
      </div>
    </section>
  );
}
