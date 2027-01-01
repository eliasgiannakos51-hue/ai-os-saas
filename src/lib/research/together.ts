/**
 * THE QUESTIONS OF A RESEARCH, SEVERAL AT A TIME (docs/QUEUE.md 3.4; the switch "research-parallel"). They were answered one after the
 * other, each half a minute or more of searching and reading, and none of them needs another's answer. With the switch
 * closed they still are: a round of one is what it was.
 *
 * WHAT IS LEFT is read off the answers and not off a count, because in a round the third may be there before the first, and a
 * server that stops in the middle must not skip the one that was missing.
 *
 * Pure: scripts/tests/research-together.test.mjs.
 */
export const QUESTIONS_AT_ONCE = 3;

/** In the order of the plan. Each answer is for one question; the same question asked twice is answered twice. */
export function leftOf<Q extends { question: string }>(questions: readonly Q[], findings: readonly { question: string }[]): Q[] {
  const had = new Map<string, number>();
  for (const f of findings) had.set(f.question, (had.get(f.question) ?? 0) + 1);
  return questions.filter((q) => {
    const n = had.get(q.question) ?? 0;
    if (n > 0) had.set(q.question, n - 1);
    return n === 0;
  });
}

/**
 * Round after round until nothing is left, or until `before` says what to stop for: a press on Stop, or no time for one more round.
 * `ask` adds its answer to `findings` by itself. When one of a round throws, the others are waited for, so that what was paid
 * for is kept, and then it is thrown.
 */
export async function askTogether<Q extends { question: string }, S>(p: { questions: readonly Q[]; findings: readonly { question: string }[]; atOnce: number; before: () => Promise<S | null>; ask: (question: Q) => Promise<void> }): Promise<S | null> {
  for (let left = leftOf(p.questions, p.findings); left.length > 0; ) {
    const stop = await p.before();
    if (stop !== null) return stop;
    const round = await Promise.allSettled(left.slice(0, Math.max(1, p.atOnce)).map((q) => p.ask(q)));
    const failed = round.find((r) => r.status === "rejected");
    if (failed) throw failed.reason;
    const next = leftOf(p.questions, p.findings);
    // A question that leaves no answer would be asked, and paid for, for ever.
    if (next.length >= left.length) throw new Error("research: a round of questions left no answer");
    left = next;
  }
  return null;
}

/** As the plan had them, whichever came first: the report is written in that order. */
export const inPlanOrder = <F extends { question: string }>(questions: readonly { question: string }[], findings: readonly F[]): F[] => [...findings].sort((a, b) => questions.findIndex((q) => q.question === a.question) - questions.findIndex((q) => q.question === b.question));
