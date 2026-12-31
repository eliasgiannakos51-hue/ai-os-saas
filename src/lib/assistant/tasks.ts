/**
 * THE PERSON'S TASKS AND REMINDERS, SAID OUT LOUD (2026-12-31):
 * «θύμισέ μου να πάρω τον Γιώργο αύριο στις 6», "remind me to call Anna in 20
 * minutes", «πρόσθεσε εργασία: έλεγχος και δοκιμές». The words are read here,
 * on the device, for free; no model is asked and nothing is spent.
 *
 * A time is only what was said. «στις 6» with no part of the day is the next
 * six o'clock that has not passed; a day with no hour has no hour, and the
 * screen shows it as a day.
 *
 * Pure: scripts/tests/assistant-tasks.test.mjs runs it.
 */
import { anyWord, plain } from "./decide";

export type AssistantTask = {
  id: string;
  title: string;
  /** ISO time, or null for a task with no day. */
  dueAt: string | null;
  /** The time is an hour somebody said, not just a day. */
  timed: boolean;
  done: boolean;
  createdAt: string;
};

export const TASK_TITLE_MAX = 200;

const ADD = /^(?:(?:παρακαλω|please)\s+)?(?:(?:θυμισε|υπενθυμισε|θυμησε|remind|thimise|thymise|ypenthymise)(?:\s+(?:μου|me|mou))?(?:\s+(?:οτι|για|to|that|about))?|(?:προσθεσε|βαλε|γραψε|φτιαξε|κανε|σημειωσε|add|create|new|prosthese|vale)(?:\s+(?:μου|μια|ενα|a|an|mou|mia))*\s+(?:νεα\s+|new\s+|nea\s+)?(?:εργασια|υπενθυμιση|task|todo|to do|reminder|ergasia|ypenthymisi)(?:\s+(?:για|to))?|νεα\s+(?:εργασια|υπενθυμιση))\s+(.+)$/;

const DAYS: [RegExp, number][] = [
  [/(?<![\p{L}])(?:κυριακη|sunday)(?![\p{L}])/u, 0], [/(?<![\p{L}])(?:δευτερα|monday)(?![\p{L}])/u, 1],
  [/(?<![\p{L}])(?:τριτη|tuesday)(?![\p{L}])/u, 2], [/(?<![\p{L}])(?:τεταρτη|wednesday)(?![\p{L}])/u, 3],
  [/(?<![\p{L}])(?:πεμπτη|thursday)(?![\p{L}])/u, 4], [/(?<![\p{L}])(?:παρασκευη|friday)(?![\p{L}])/u, 5],
  [/(?<![\p{L}])(?:σαββατο|saturday)(?![\p{L}])/u, 6],
];
const IN = /(?<![\p{L}])(?:σε|μετα απο|in|after|se)\s+(\d{1,3}|ενα|μια|μιση|one|an?|half an)\s*(λεπτα|λεπτο|ωρεσ|ωρα|μερεσ|μερα|minutes?|mins?|hours?|days?|lepta|wres|wra|meres)(?![\p{L}])/u;
const AT = /(?<![\p{L}])(?:στισ|στη|στην|στο|at|stis)\s+(\d{1,2})(?:\s+(\d{2}))?(?:\s*(και μιση|και τεταρτο|παρα τεταρτο))?(?:\s*(μ ?μ|π ?μ|pm|am|το πρωι|το μεσημερι|το απογευμα|το βραδυ|in the morning|in the afternoon|in the evening|at night))?(?![\p{L}\p{N}])/u;

export type HeardTask = { title: string; due: Date | null; timed: boolean };

/** Is it a task or a reminder, and what does it say? null when it is neither. */
export function hearTask(said: string, now: Date): HeardTask | null {
  // plain() drops punctuation, so 18:30 becomes "18 30", which AT reads.
  const p = plain(said);
  const m = p.match(ADD);
  if (!m) return null;
  let body = m[1];
  let due: Date | null = null;
  let timed = false;

  const rel = body.match(IN);
  if (rel) {
    const half = /μιση|half/.test(rel[1]);
    const n = half ? 0.5 : /^\d/.test(rel[1]) ? Number(rel[1]) : 1;
    const minutes = /^(?:λεπτ|min|lept)/.test(rel[2]) ? n : /^(?:ωρ|hour|wr)/.test(rel[2]) ? n * 60 : n * 1440;
    due = new Date(now.getTime() + minutes * 60_000);
    timed = minutes < 1440;
    body = body.replace(rel[0], " ");
  } else {
    let day: number | null = null;
    const take = (re: RegExp, add: number) => { if (day === null && re.test(body)) { day = add; body = body.replace(re, " "); } };
    take(anyWord("μεθαυριο|day after tomorrow|methavrio"), 2);
    take(anyWord("αυριο|tomorrow|avrio|aurio"), 1);
    take(anyWord("σημερα|αποψε|today|tonight|simera|shmera"), 0);
    if (day === null) for (const [re, target] of DAYS) if (re.test(body)) {
      day = ((target - now.getDay() + 7) % 7) || 7;
      body = body.replace(new RegExp(`(?:(?<![\\p{L}])(?:την|τη|το|on)\\s+)?${re.source}`, "u"), " ");
      break;
    }
    const at = body.match(AT);
    let hour: number | null = null;
    let minute = 0;
    if (at && Number(at[1]) <= 24) {
      hour = Number(at[1]) % 24;
      minute = at[2] ? Math.min(59, Number(at[2])) : at[3] === "και μιση" ? 30 : at[3] === "και τεταρτο" ? 15 : 0;
      if (at[3] === "παρα τεταρτο") { hour = (hour + 23) % 24; minute = 45; }
      const part = at[4] ?? "";
      const late = /μ ?μ|pm|μεσημερι|απογευμα|βραδυ|afternoon|evening|night/.test(part) && !/^π/.test(part);
      const early = /^π ?μ|am|πρωι|morning/.test(part);
      if (late && hour < 12) hour += 12;
      if (early && hour === 12) hour = 0;
      if (!part && hour >= 1 && hour < 12) {
        // «στις 6»: the next six that has not passed, morning or evening; on
        // another day, an hour before 8 is the evening's.
        if (day === null || day === 0) { const c = new Date(now); c.setHours(hour, minute, 0, 0); if (c <= now) hour += 12; }
        else if (hour < 8) hour += 12;
      }
      body = body.replace(at[0], " ");
    }
    if (day !== null || hour !== null) {
      due = new Date(now);
      due.setDate(due.getDate() + (day ?? 0));
      if (hour !== null) {
        due.setHours(hour, minute, 0, 0);
        timed = true;
        if (day === null && due <= now) due.setDate(due.getDate() + 1);
      } else due.setHours(23, 59, 0, 0);
    }
  }
  const title = original(said, body);
  // «θύμισέ μου» and nothing after it: there is no task yet.
  if (/^(?:μου|me|mou)$/.test(plain(title))) return null;
  return title ? { title, due, timed } : null;
}

/**
 * The title in the words it was said in, accents and capitals kept. What is
 * left after the time was read is a run of the sentence's own words, so the
 * sentence is walked from its end and each word that comes next is kept.
 */
function original(said: string, kept: string): string {
  const want = kept.split(" ").filter(Boolean);
  const out: string[] = [];
  let k = want.length;
  for (const word of said.split(/\s+/).reverse()) {
    const toks = plain(word).split(" ").filter(Boolean);
    if (toks.length === 0 || toks.length > k) continue;
    if (toks.every((t, i) => want[k - toks.length + i] === t)) { out.unshift(word); k -= toks.length; }
    if (k === 0) break;
  }
  const text = (k === 0 ? out.join(" ") : want.join(" ")).replace(/^[\s,.:;–-]+|[\s,.:;–-]+$/g, "");
  return text ? (text[0].toUpperCase() + text.slice(1)).slice(0, TASK_TITLE_MAX) : "";
}

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** Today's: due today or overdue, and what has no day at all. Open first, soonest first. */
export function todayTasks(tasks: readonly AssistantTask[], now: Date): AssistantTask[] {
  const end = dayStart(now) + 86_400_000;
  return tasks
    .filter((t) => !t.dueAt || Date.parse(t.dueAt) < end)
    .filter((t) => !t.done || Date.parse(t.dueAt ?? t.createdAt) >= dayStart(now))
    .sort((a, b) => Number(a.done) - Number(b.done) || (a.dueAt ? Date.parse(a.dueAt) : Infinity) - (b.dueAt ? Date.parse(b.dueAt) : Infinity) || Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

/** Reminders whose hour came between two looks at the clock. */
export function ringing(tasks: readonly AssistantTask[], since: number, now: number): AssistantTask[] {
  return tasks.filter((t) => !t.done && t.timed && t.dueAt && Date.parse(t.dueAt) > since && Date.parse(t.dueAt) <= now);
}

/** Whatever came from a table or from the device, as a task the screen can trust. */
export function readTask(raw: unknown): AssistantTask | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const title = typeof r.title === "string" ? r.title.trim().slice(0, TASK_TITLE_MAX) : "";
  if (!title || typeof r.id !== "string") return null;
  const due = (r.dueAt ?? r.due_at) as unknown;
  const created = (r.createdAt ?? r.created_at) as unknown;
  const iso = (v: unknown) => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null);
  return { id: r.id, title, dueAt: iso(due), timed: r.timed === true, done: r.done === true, createdAt: iso(created) ?? new Date(0).toISOString() };
}
