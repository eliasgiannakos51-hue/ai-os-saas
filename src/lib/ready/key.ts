import { createHash } from "node:crypto";
import { foldForMatch } from "@/lib/text/unicode-patterns";

/**
 * THE SAME QUESTION (docs/BUILD-SPECS.md 2.14 Δ): the same words once spaces, capitals, accents and the marks at the end are put aside, in the same language, to the
 * same model, with the same instructions, the same skills and the same business. All of that is in the key, so that a business that changed its hours, a skill that was
 * corrected or a new model is another question, and the old answer is never given for it. What changes by itself (what is remembered, what is in the modules) is not in the
 * key, and an answer that stood on it is not kept (mayKeep). Only the exact one: a question that is «nearly» the same is another.
 *
 * Pure: scripts/tests/ready-answers.test.mjs runs it.
 */
export const KEPT_DAYS = 7;
/** A quarter of what it takes, rounded up, and one credit at the least (the owner's rule). */
export const readyCredits = (normal: number): number => Math.max(1, Math.ceil(normal * 0.25));

export const sameWords = (text: string): string => foldForMatch(text).replace(/\s+/g, " ").trim().replace(/[\s.!?;;·…。！？؟۔]+$/u, "");
export function readyKey(p: { question: string; locale: string; model: string; /** The instructions, the business and the skills, as the model reads them. */ told: string }): string {
  return createHash("sha256").update(JSON.stringify([1, sameWords(p.question), p.locale, p.model, p.told])).digest("hex");
}

/** «Σήμερα», «τώρα», «τελευταία νέα»: its answer is another one tomorrow. */
const NOW = /(?<!\p{L})(?:σημερα|τωρα|αυριο|χθες|χτες|αποψε|φετος|τρεχ\p{L}*|τελευται\p{L}*|προσφατ\p{L}*|νεα|ειδησ\p{L}*|καιρος|τι ωρα|ποσο εχει|ισοτιμι\p{L}*|αυτη τη (?:στιγμη|μερα|βδομαδα)|αυτον τον μηνα|today|now|tomorrow|yesterday|tonight|current\p{L}*|latest|recent\p{L}*|news|weather|this (?:week|month|year)|right now|hoy|ahora|manana|aujourd'hui|maintenant|demain|heute|jetzt|morgen|aktuell\p{L}*|oggi|adesso|domani|hoje|agora|amanha)(?!\p{L})|今天|现在|明天|最新|今日|今|明日|اليوم|الآن|غدا/iu;
/** «Πες μου ένα αστείο», «μια ιδέα»: whoever asks twice wants another one. */
const ANOTHER = /(?<!\p{L})(?:αστει\p{L}*|ανεκδοτ\p{L}*|ιδε\p{L}*|τυχαι\p{L}*|ποιημ\p{L}*|ιστορια|παραμυθ\p{L}*|συνθημ\p{L}*|slogan|αλλ[οηα]|jokes?|ideas?|random\p{L}*|poem|story|another|more|surprise)(?!\p{L})/iu;
export const MOST_QUESTION_CHARS = 1_000, MOST_ANSWER_CHARS = 20_000;
/** A question whose answer is the same next week: not about today, not for another one of something, and not of their own things. */
export function staysTrue(question: string): boolean {
  const fold = foldForMatch(question);
  return question.length <= MOST_QUESTION_CHARS && !NOW.test(fold) && !ANOTHER.test(fold) && !asksOfOwn(question);
}

/** Of somebody's own things, by the words that say so: «μου», «my» (and not «πες μου»). What is in their modules is another thing tomorrow. */
const MINE = /(?<!\p{L})(?:μου|μας|εμενα|εχω|εχουμε|ειχα|ειχαμε|εκανα|καναμε|πουλησα|ειμαι|my|our|mine|ours|i|i'm|i've|we|we're|mi|mis|mon|ma|mes|notre|nos|mein\p{L}*|unser\p{L}*|mio|mia|miei|nostr\p{L}*|meu|minha|nosso|nossa)(?!\p{L})/iu;
const ASKS = /(?<!\p{L})(?:πες|δωσε|εξηγησε|γραψε|δειξε|βρες|φτιαξε|κανε)\s+(?:μου|μας)(?!\p{L})|(?<!\p{L})(?:can|could|should|do|may)\s+(?:i|we)(?!\p{L})/giu;
export const asksOfOwn = (question: string): boolean => MINE.test(foldForMatch(question).replace(ASKS, " "));
/** Whether what was answered may be given to them again: it came whole and in one go, from no search, no tool and no file, and it named nothing that was remembered (or nothing was, or it was not asked to say). */
export function mayKeep(p: { whole: boolean; searched: boolean; tool: boolean; chart: boolean; /** How many things were remembered of them. */ memories: number; /** The answer was asked to name what it used. */ told: boolean; used: number }): boolean {
  return p.whole && !p.searched && !p.tool && !p.chart && p.used === 0 && (p.memories === 0 || p.told);
}
