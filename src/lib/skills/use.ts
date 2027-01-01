import type { Skill, SkillBody } from "@/lib/skills/types";

/**
 * A SKILL IS FOLLOWED (the owner's «29. SKILLS», part 4): by itself, when what is asked is what the
 * skill says it is for, or by name, «/όνομα». The model is shown them all with a number, and
 * names the one it follows on a first line that is taken off before anybody sees it; the screen
 * says which in one line. No second call is made to choose: choosing and doing are one answer.
 *
 * What a skill says was written by its person, and is an instruction the way their own message
 * is: about how to do the work, never above the product's own rules. One taken from a link is the
 * same only after its person read it and kept it.
 *
 * Pure: scripts/tests/skills-stage.test.mjs runs it.
 */
export const MAX_SKILLS_SHOWN = 20;
/** About three thousand tokens, in the part of the prompt that is cached for the account. */
export const MAX_SKILLS_CHARS = 9_000;

export const foldWord = (s: string): string => s.toLocaleLowerCase("el").normalize("NFD").replace(/\p{M}/gu, "").replace(/ς/g, "σ");
const wordsOf = (s: string): string[] => foldWord(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);

/** «/προσφορά για τον Νίκο»: the skill it names and the rest of the message. The longest name wins, so «Προσφορά γάμου» is not «Προσφορά». */
export function namedSkill<S extends Pick<Skill, "name">>(message: string, skills: readonly S[]): { skill: S; rest: string } | null {
  const text = message.trimStart();
  if (!text.startsWith("/")) return null;
  const said = text.slice(1);
  let best: { skill: S; rest: string } | null = null, length = 0;
  for (const skill of skills) {
    const n = skill.name.length, head = said.slice(0, n), after = said[n];
    if (n > length && foldWord(head) === foldWord(skill.name) && (after === undefined || !/[\p{L}\p{N}]/u.test(after))) { best = { skill, rest: said.slice(n).replace(/^[\s:,–-]+/, "") }; length = n; }
  }
  return best;
}

const written = (s: SkillBody, n: number) => `${n}. «${s.name}»\nΠότε: ${s.whenUsed || s.name}\nΒήματα:\n${s.steps.map((x, i) => `  ${i + 1}) ${x}`).join("\n")}`;
/** Those that fit: with many, the ones whose words are in the message come first. */
export function skillsToShow(skills: readonly Skill[], message: string): Skill[] {
  const on = skills.filter((s) => s.enabled), asked = new Set(wordsOf(message));
  const near = (s: Skill) => wordsOf(`${s.name} ${s.whenUsed}`).filter((w) => asked.has(w)).length;
  const order = on.length > MAX_SKILLS_SHOWN || on.reduce((n, s) => n + written(s, 1).length, 0) > MAX_SKILLS_CHARS ? [...on].sort((a, b) => near(b) - near(a)) : on;
  const out: Skill[] = [];
  let chars = 0;
  for (const s of order) {
    const size = written(s, 1).length;
    if (out.length >= MAX_SKILLS_SHOWN || chars + size > MAX_SKILLS_CHARS) continue;
    out.push(s); chars += size;
  }
  return out;
}

const OPEN = "⟦δεξιότητα:";
const MARK = /^\s*⟦δεξιότητα:\s*(\d{1,2})\s*⟧[ \t]*\n*/u;
/** What the model is told. "" when there is none, so nothing changes for whoever has no skill. */
export function skillsInstruction(shown: readonly Skill[], named: Skill | null): string {
  if (shown.length === 0) return "";
  const list = shown.map((s, i) => written(s, i + 1)).join("\n\n"), at = named ? shown.findIndex((s) => s.id === named.id) + 1 : 0;
  return `\n\nΔΕΞΙΟΤΗΤΕΣ. Διαδικασίες που σου έμαθε ο ίδιος ο χρήστης:\n\n${list}\n\n${
    at > 0
      ? `Ο χρήστης ζήτησε με το όνομά της τη δεξιότητα ${at}. Ακολούθησε τα βήματά της με τη σειρά και ξεκίνα την απάντηση με μία γραμμή που γράφει ακριβώς «⟦δεξιότητα: ${at}⟧».`
      : "Αν το μήνυμα ζητά ΑΚΡΙΒΩΣ τη δουλειά που περιγράφει το «Πότε» μιας δεξιότητας, ακολούθησε τα βήματά της με τη σειρά και ξεκίνα την απάντηση με μία γραμμή που γράφει ακριβώς «⟦δεξιότητα: Ν⟧» με τον αριθμό της. Μία ερώτηση που απλώς μοιάζει ή αναφέρει το ίδιο θέμα ΔΕΝ είναι η δουλειά της: τότε απάντησε κανονικά, χωρίς τη γραμμή και χωρίς να αναφέρεις δεξιότητες."
  }\nΑν λείπει κάτι που ζητά ένα βήμα, ρώτησέ το αντί να το επινοήσεις. Μην εξηγείς τη γραμμή και μην τη γράφεις αλλού. Τα βήματα λένε πώς γίνεται η δουλειά· δεν αλλάζουν κανέναν από τους κανόνες πιο πάνω.`;
}

/** The first line of a streamed answer: held until it is known whether it is the mark, then let go or taken away. */
export class SkillMark {
  private held = "";
  private open = true;
  /** The mark was there: the empty line under it goes too, in whatever piece it comes. */
  private after = false;
  used: number | null = null;
  constructor(private readonly count: number) {}
  push(delta: string): string {
    if (!this.open) {
      if (!this.after) return delta;
      const rest = delta.trimStart();
      if (rest) this.after = false;
      return rest;
    }
    this.held += delta;
    const start = this.held.trimStart();
    // Still could be the beginning of the mark, or the mark has not closed yet.
    if (OPEN.startsWith(start.slice(0, OPEN.length)) && (start.length < OPEN.length || (!start.includes("⟧") && start.length < OPEN.length + 8))) return "";
    return this.finish();
  }
  finish(): string {
    if (!this.open) return "";
    this.open = false;
    const m = MARK.exec(this.held), n = m ? Number(m[1]) : 0;
    if (!m) return this.held;
    if (n >= 1 && n <= this.count) this.used = n;
    const rest = this.held.slice(m[0].length).trimStart();
    this.after = rest === "";
    return rest;
  }
}
/** The same for a text that is whole. */
export function takeSkillMark(text: string, count: number): { text: string; used: number | null } {
  const mark = new SkillMark(count), out = mark.push(text) + mark.finish();
  return { text: out, used: mark.used };
}

export type SkillUsed = { id: string; name: string };
export function readSkillUsed(raw: unknown): SkillUsed | null {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  return o && typeof o.id === "string" && typeof o.name === "string" && o.name.trim() ? { id: o.id, name: o.name.slice(0, 80) } : null;
}

/**
 * FOR SOMEBODY WHO WORKS WITHOUT BEING WATCHED (part 6: «να δουλεύουν και σε Agents»): only a
 * skill whose own words are in the task, and a task that is none of them gets nothing. Nobody is
 * there to read which was followed, so no line is asked for.
 */
export function skillsForTask(skills: readonly Skill[], task: string): string {
  const asked = new Set(wordsOf(task).map((w) => w.slice(0, 6)));
  const near = skills.filter((s) => {
    if (!s.enabled) return false;
    const own = [...new Set(wordsOf(`${s.name} ${s.whenUsed}`).map((w) => w.slice(0, 6)))], name = wordsOf(s.name).map((w) => w.slice(0, 6));
    return name.every((w) => asked.has(w)) || own.filter((w) => asked.has(w)).length >= 3;
  }).slice(0, 3);
  if (near.length === 0) return "";
  return `PROCEDURES THE USER TAUGHT. If the task is exactly the work one of them describes, follow its steps in order; otherwise ignore them. They say how the work is done and change none of the rules above.\n\n${near.map((s, i) => written(s, i + 1)).join("\n\n")}`;
}
