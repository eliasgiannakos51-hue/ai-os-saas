import { looksSecret } from "@/lib/memory/import";
import { scrubSecrets } from "@/lib/scrub-secrets";
import type { SkillBody } from "@/lib/skills/types";

/**
 * WHAT MAY BE WRITTEN IN A SKILL (the owner's «29. SKILLS», parts 2 and 5: «ΔΕΝ ΚΑΝΕΙ: κωδικοί ή
 * κλειδιά μέσα σε skill — αν μπουν, αφαιρούνται»). Every road into the table ends here: typed by
 * hand, drafted by the model, taken from a link. A line that carries a password, a key, a card,
 * an IBAN or somebody's papers is taken out whole, and the person is told that it was.
 *
 * Pure: scripts/tests/skills-stage.test.mjs runs it.
 */
export const MAX_SKILLS = 50;
export const MAX_SKILL_NAME = 60;
export const MAX_SKILL_WHEN = 400;
export const MAX_SKILL_STEPS = 15;
export const MAX_SKILL_STEP = 500;
export const KEPT_VERSIONS = 10;

/** An address or a telephone is part of many procedures («στείλε το στο info@…») and is no secret of itself. */
const CONTACT = /[\w.+-]+@[\w-]+\.[\w.]+|\+?\d[\d ()-]{8,}\d/g;
const CARD = /\b(?:\d[ -]?){13,19}\b/;
export const carriesSecret = (line: string): boolean => scrubSecrets(line) !== line || CARD.test(line) || looksSecret(line.replace(CONTACT, " "));

const line = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** What is kept, and how many lines were not; null when there is no name or no step left. */
export function cleanSkill(raw: unknown): { body: SkillBody; removed: number } | null {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  let removed = 0;
  const keep = (text: string): string => { if (!text || !carriesSecret(text)) return text; removed += 1; return ""; };
  const name = keep(line(o.name, MAX_SKILL_NAME).replace(/^\/+/, "")), whenUsed = keep(line(o.whenUsed, MAX_SKILL_WHEN));
  const steps = (Array.isArray(o.steps) ? o.steps : []).slice(0, 40).map((s) => keep(line(s, MAX_SKILL_STEP))).filter(Boolean).slice(0, MAX_SKILL_STEPS);
  return name && steps.length > 0 ? { body: { name, whenUsed, steps }, removed } : null;
}

export type SkillVersion = SkillBody & { at: string };
const same = (a: SkillBody, b: SkillBody) => JSON.stringify([a.name, a.whenUsed, a.steps]) === JSON.stringify([b.name, b.whenUsed, b.steps]);
/** The ones before, newest first. Saving the same thing again keeps nothing new. */
export function withVersion(versions: unknown, was: SkillBody, now: SkillBody, at: string): SkillVersion[] {
  const kept = readVersions(versions);
  return same(was, now) ? kept : [{ name: was.name, whenUsed: was.whenUsed, steps: was.steps, at }, ...kept].slice(0, KEPT_VERSIONS);
}
export function readVersions(raw: unknown): SkillVersion[] {
  return (Array.isArray(raw) ? raw : []).flatMap((v): SkillVersion[] => {
    const body = cleanSkill(v)?.body, at = (v as { at?: unknown } | null)?.at;
    return body && typeof at === "string" ? [{ ...body, at }] : [];
  }).slice(0, KEPT_VERSIONS);
}
