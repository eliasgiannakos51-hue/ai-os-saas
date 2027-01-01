import { safePath, type ChangedFile, type SourceFile } from "@/lib/coding/project";

/**
 * THE FILES OF ONE CODING TASK, and where each one stands (the owner's «13.
 * CODING: ΤΕΛΙΚΗ ΟΘΟΝΗ», docs/design/approved/20-Coding.png).
 *
 * Three texts of the same file: `start` as it came in, `kept` as the person last
 * accepted it, `now` as it stands. Ionexa writes only `now`; a press decides what
 * becomes `kept`, and nothing but a pull request or a download leaves the page.
 * `null` is a file that was not there.
 *
 * STORED SHORT: a text equal to the one after it is left out, so a file nobody
 * touched is kept once and not three times.
 *
 * Pure: scripts/tests/coding-stage.test.mjs runs it.
 */
export type WorkFile = { path: string; start: string | null; kept: string | null; now: string; note: string };
export type FileState = "same" | "waiting" | "accepted";

export const MAX_STORED_CHARS = 800_000;
export const MAX_STORED_FILES = 300;
export const MAX_TALK = 60;

export function stateOf(f: WorkFile): FileState {
  return f.now !== f.kept ? "waiting" : f.kept !== f.start ? "accepted" : "same";
}
export const changedFiles = (files: readonly WorkFile[]) => files.filter((f) => stateOf(f) !== "same");
export const asSource = (files: readonly WorkFile[]): SourceFile[] => files.map((f) => ({ path: f.path, content: f.now }));
export const sourceFile = (path: string, content: string): WorkFile => ({ path, start: content, kept: content, now: content, note: "" });

/** What the change is measured against on the card: what was accepted while it waits, what came in once it is. */
export const beforeOf = (f: WorkFile): string | null => (stateOf(f) === "waiting" ? f.kept : f.start);

export function withChanges(files: readonly WorkFile[], changed: readonly ChangedFile[]): WorkFile[] {
  const by = new Map(changed.map((c) => [c.path, c]));
  const next = files.map((f) => {
    const c = by.get(f.path);
    by.delete(f.path);
    return c ? { ...f, now: c.content, note: c.note || f.note } : f;
  });
  return [...next, ...[...by.values()].map((c) => ({ path: c.path, start: null, kept: null, now: c.content, note: c.note }))];
}

export const accept = (files: readonly WorkFile[], path?: string): WorkFile[] => files.map((f) => (path === undefined || f.path === path ? { ...f, kept: f.now } : f));

/** One step back: a waiting change goes, and an accepted one goes back to how the file came in. A file that was not there then goes too. */
export function reject(files: readonly WorkFile[], path: string): WorkFile[] {
  return files.flatMap((f) => {
    if (f.path !== path) return [f];
    const back = stateOf(f) === "waiting" ? f.kept : f.start;
    return back === null ? [] : [{ ...f, kept: back, now: back, note: back === f.start ? "" : f.note }];
  });
}

/** Everything back to how it came in, what was accepted too. */
export const discard = (files: readonly WorkFile[]): WorkFile[] => files.flatMap((f) => (f.start === null ? [] : [{ ...f, kept: f.start, now: f.start, note: "" }]));

/** Written by the person's own hand: it is accepted as it is typed, unless a change of Ionexa's is still waiting there. */
export const byHand = (files: readonly WorkFile[], path: string, content: string): WorkFile[] => files.map((f) => (f.path !== path ? f : stateOf(f) === "waiting" ? { ...f, now: content } : { ...f, now: content, kept: content }));

/** Once it is on GitHub, what was sent is where the next change starts from. */
export const delivered = (files: readonly WorkFile[], paths: ReadonlySet<string>): WorkFile[] => files.map((f) => (paths.has(f.path) ? { ...f, start: f.now, kept: f.now, note: "" } : f));

export function addFiles(files: readonly WorkFile[], more: readonly SourceFile[]): { files: WorkFile[]; added: number; left: number } {
  const next = new Map(files.map((f) => [f.path, f]));
  let chars = storedChars(files);
  let added = 0;
  for (const m of more) {
    const old = next.get(m.path);
    if (!safePath(m.path) || (!old && next.size >= MAX_STORED_FILES) || chars + m.content.length > MAX_STORED_CHARS) continue;
    chars += m.content.length + m.path.length - (old ? old.now.length : 0);
    next.set(m.path, sourceFile(m.path, m.content));
    added++;
  }
  return { files: [...next.values()], added, left: more.length - added };
}

/** The folder everything came from: its name is the project's, and no path repeats it. */
export function withoutRoot(files: readonly { path: string; text: string }[]): { name: string | null; files: SourceFile[] } {
  const root = files[0]?.path.includes("/") ? files[0].path.split("/")[0] : null;
  const shared = root !== null && files.every((f) => f.path.startsWith(`${root}/`));
  return { name: shared ? root : null, files: files.map((f) => ({ path: shared ? f.path.slice(root.length + 1) : f.path, content: f.text })) };
}

type Stored = { path: string; now: string; kept?: string | null; start?: string | null; note?: string };

export function storedChars(files: readonly WorkFile[]): number {
  return files.reduce((n, f) => n + f.path.length + f.now.length + (f.kept !== f.now ? f.kept?.length ?? 0 : 0) + (f.start !== f.kept ? f.start?.length ?? 0 : 0), 0);
}

export function toStored(files: readonly WorkFile[]): Stored[] {
  return files.map((f) => ({ path: f.path, now: f.now, ...(f.kept !== f.now ? { kept: f.kept } : {}), ...(f.start !== f.kept ? { start: f.start } : {}), ...(f.note ? { note: f.note } : {}) }));
}

/** Null for anything that is not such a list: what the browser sends and what the table holds are both read by it. */
export function readStored(raw: unknown): WorkFile[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_STORED_FILES) return null;
  const files: WorkFile[] = [];
  const seen = new Set<string>();
  for (const one of raw as Partial<Stored>[]) {
    if (!one || !safePath(one.path) || seen.has(one.path) || typeof one.now !== "string") return null;
    const text = (v: unknown, otherwise: string | null) => (v === undefined ? otherwise : v === null || typeof v === "string" ? v : undefined);
    const kept = text(one.kept, one.now);
    if (kept === undefined) return null;
    const start = text(one.start, kept);
    if (start === undefined) return null;
    seen.add(one.path);
    files.push({ path: one.path, start, kept, now: one.now, note: typeof one.note === "string" ? one.note.slice(0, 200) : "" });
  }
  return storedChars(files) > MAX_STORED_CHARS * 2 ? null : files;
}

/** One line of what was done, said in the reader's language by the screen. */
export type Step = { kind: "read"; count: number } | { kind: "found"; path: string } | { kind: "changed"; count: number } | { kind: "refused"; path: string; why: string } | { kind: "tests"; passed: number; failed: number; broken: number };
/** `job` and `review`: what a turn carries of the helpers' work, kept as it is and read by lib/coding/job.ts alone. */
export type Talk = { role: "user" | "tool"; text: string; steps?: Step[]; job?: unknown; review?: unknown };
const MAX_CARRIED_CHARS = 60_000;
const carried = (v: unknown): boolean => v !== undefined && v !== null && typeof v === "object" && JSON.stringify(v).length <= MAX_CARRIED_CHARS;

export function readTalk(raw: unknown): Talk[] {
  return (Array.isArray(raw) ? raw : [])
    .filter((t): t is Talk => (t?.role === "user" || t?.role === "tool") && typeof t.text === "string")
    .slice(-MAX_TALK)
    .map((t) => ({ role: t.role, text: t.text.slice(0, 24_000), ...(Array.isArray(t.steps) ? { steps: t.steps.filter((s) => typeof s?.kind === "string").slice(0, 12) } : {}), ...(carried(t.job) ? { job: t.job } : {}), ...(carried(t.review) ? { review: t.review } : {}) }));
}

/** A branch of its own for the task, in letters git takes: «ionexa/cart-fix». */
export function branchName(title: string, day: Date): string {
  const slug = title.normalize("NFKD").replace(/[^\p{ASCII}]/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").split("-").slice(0, 5).join("-").slice(0, 40);
  return `ionexa/${slug.length >= 3 ? slug : `change-${day.toISOString().slice(0, 16).replace(/[-T:]/g, "")}`}`;
}
