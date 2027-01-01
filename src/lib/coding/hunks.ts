import { diffLines } from "@/lib/coding/diff";

/**
 * THE CHANGE OF ONE FILE, as the approved card shows it: each line with its
 * number, and only the lines round what changed (docs/design/approved/20-Coding.png).
 * A `gap` says how many equal lines stand between two changes.
 *
 * ONLY THE CHANGED MIDDLE IS COMPARED. The equal lines at both ends are set
 * aside first, so one line changed in a file of three thousand is one line and not
 * the whole file red and green (diffLines gives up past its ceiling).
 *
 * Pure: scripts/tests/coding-stage.test.mjs runs it.
 */
export type HunkLine =
  | { kind: "same" | "added"; text: string; n: number; at: number }
  | { kind: "removed"; text: string; n: number }
  | { kind: "gap"; count: number };

const ROUND = 3;

export function changeOf(before: string | null, after: string): { lines: HunkLine[]; added: number; removed: number } {
  const a = before === null || before === "" ? [] : before.split("\n");
  const b = after === "" ? [] : after.split("\n");
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const middle = diffLines(a.slice(head, a.length - tail).join("\n"), b.slice(head, b.length - tail).join("\n"));
  const all: Exclude<HunkLine, { kind: "gap" }>[] = [];
  let oldN = 0;
  let newN = 0;
  const same = (text: string) => { oldN++; all.push({ kind: "same", text, n: newN + 1, at: newN }); newN++; };
  for (let i = 0; i < head; i++) same(a[i]);
  // An empty side is no line at all, and a middle of one empty line is one.
  const sides = { removed: a.length - tail - head, added: b.length - tail - head };
  for (const line of middle) {
    if (line.kind === "same") same(line.text);
    else if (line.kind === "removed" && sides.removed > 0) all.push({ kind: "removed", text: line.text, n: ++oldN });
    else if (line.kind === "added" && sides.added > 0) { all.push({ kind: "added", text: line.text, n: newN + 1, at: newN }); newN++; }
  }
  // "" and [""] are the same to diffLines: a single blank line added or taken out is said here.
  if (middle.length === 0) {
    for (let i = 0; i < sides.removed; i++) all.push({ kind: "removed", text: a[head + i], n: ++oldN });
    for (let i = 0; i < sides.added; i++) { all.push({ kind: "added", text: b[head + i], n: newN + 1, at: newN }); newN++; }
  }
  for (let i = a.length - tail; i < a.length; i++) same(a[i]);

  const near = all.map((_, i) => all.slice(Math.max(0, i - ROUND), i + ROUND + 1).some((l) => l.kind !== "same"));
  const lines: HunkLine[] = [];
  let skipped: typeof all = [];
  // One or two lines left out take as much room as the note that says so: they are shown.
  const close = () => {
    if (skipped.length > 2) lines.push({ kind: "gap", count: skipped.length });
    else lines.push(...skipped);
    skipped = [];
  };
  all.forEach((l, i) => {
    if (!near[i]) return void skipped.push(l);
    close();
    lines.push(l);
  });
  if (lines.length > 0) close();
  return { lines, added: all.filter((l) => l.kind === "added").length, removed: all.filter((l) => l.kind === "removed").length };
}
