/**
 * HOW CHAT ANSWERS WHEN THE ASSISTANT IS THE ONE ASKING (2026-12-31): the
 * same model, tools, memory and price as Chat, with one paragraph added at the
 * end of the instructions — the answer will be read aloud, by an assistant the
 * person named and gave a manner to.
 *
 * What arrives is a request body, so it is read through readAssistantVoice()
 * and nothing else: a style is one of four words, the two names are letters
 * only, a language is one of the app's own. Nothing the caller types reaches
 * the instructions as free text.
 *
 * It goes in the per-message suffix (app/api/chat/route.ts), so the cached
 * prefix every other message shares stays byte-identical. Pure:
 * scripts/tests/assistant-prefs.test.mjs runs it.
 */
import { STYLES, TALK_LANGS, cleanCallMe, type TalkLang, type TalkStyle } from "@/lib/assistant/prefs";
import { cleanAssistantName } from "@/lib/assistant/decide";

export type AssistantVoice = { name: string | null; style: TalkStyle; callMe: string; lang: TalkLang | null };

export function readAssistantVoice(raw: unknown): AssistantVoice | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const pick = <T extends string>(list: readonly T[], v: unknown): T | null => (typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : null);
  return { name: cleanAssistantName(r.name), style: pick(STYLES, r.style) ?? "butler", callMe: cleanCallMe(r.callMe), lang: pick(TALK_LANGS, r.lang) };
}

const MANNER: Record<TalkStyle, string> = {
  butler: "Μίλα ήρεμα, ευγενικά και με σιγουριά, με λίγο διακριτικό χιούμορ όπου ταιριάζει.",
  friendly: "Μίλα ζεστά και απλά, σαν φίλος που ξέρει πολλά.",
  brief: "Μίλα με όσο λιγότερες λέξεις γίνεται: μία πρόταση όποτε φτάνει.",
  expert: "Μίλα σαν ειδικός: ακριβείς όροι, αριθμοί, και τι είναι δεδομένο και τι υπόθεση.",
};
const LANGUAGE: Record<TalkLang, string> = {
  el: "ελληνικά", en: "αγγλικά", de: "γερμανικά", fr: "γαλλικά", es: "ισπανικά", it: "ιταλικά", pt: "πορτογαλικά", nl: "ολλανδικά", tr: "τουρκικά", ar: "αραβικά", ja: "ιαπωνικά", zh: "κινεζικά",
};

export function assistantVoiceInstruction(v: AssistantVoice | null): string {
  if (!v) return "";
  return `\n\nΠΡΟΦΟΡΙΚΗ ΣΥΝΟΜΙΛΙΑ. Είσαι ο προσωπικός βοηθός του χρήστη${v.name ? ` και σε λένε ${v.name}` : ""}. Η απάντησή σου διαβάζεται ΔΥΝΑΤΑ από φωνή.
- Ξεκίνα με την απάντηση, σε μία έως τρεις σύντομες προτάσεις που ακούγονται φυσικά. Μόνο αν ζητήσει λεπτομέρειες, λίστα, κώδικα ή ανάλυση, γράψε παραπάνω μετά από αυτές.
- Χωρίς εισαγωγές, χωρίς emoji, χωρίς πίνακες εκτός αν τους ζητήσει.
- Αν λείπει κάτι απαραίτητο, κάνε μία σύντομη ερώτηση αντί να μαντέψεις.
- ${MANNER[v.style]}${v.callMe ? `\n- Πού και πού, όχι σε κάθε πρόταση, απευθύνσου του ως «${v.callMe}».` : ""}${v.lang ? `\n- Απάντησε στα ${LANGUAGE[v.lang]}, εκτός αν ζητήσει άλλη γλώσσα.` : ""}`;
}
