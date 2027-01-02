import { mayHaveChanged } from "@/lib/memory/care";

// The two sentences the prompt makes out of a remembered fact.
//
// SPLIT OUT OF ./memory.ts for the same reason memory-policy.ts and
// memory-fold.ts are: that module imports "server-only" and pulls in the
// Anthropic SDK the moment it loads, so a build gate cannot execute
// anything inside it. This is a pure function over data and its whole job
// is a distinction — "prefers X" against "did X once" — which a regex over
// the source cannot check and a call can.
/**
 * A remembered fact, with the two things that say how much weight it
 * carries. See buildMemoryPromptAddition.
 */
export type RememberedFact = {
  /** The chat_memory row, when the reader asked for it (package 9: what an answer used is named). */
  id?: string;
  text: string;
  timesSeen: number;
  lastSeenAt: string;
  /** When its person last said «this still holds» (the Memory page). */
  confirmedAt?: string | null;
};

/** Said more than once. The threshold is 2 and it is the whole distinction. */
const REPEATED_AT = 2;

/**
 * "PREFERS X" AND "DID X ONCE" ARE DIFFERENT CLAIMS, and until times_seen
 * existed the prompt could not tell them apart — every line arrived as a
 * flat assertion, so one passing remark was stated to the model with the
 * same confidence as something the person had said in every conversation
 * for a year.
 *
 * The model is told which it is holding, and how old it is, rather than
 * being left to weigh unlabelled facts.
 */
export function buildMemoryPromptAddition(memories: RememberedFact[], options: { numbered?: boolean } = {}): string {
  if (memories.length === 0) return "";
  const now = Date.now();
  const bulletList = memories
    .map((m, i) => {
      const weight =
        m.timesSeen >= REPEATED_AT
          ? `επαναλαμβάνεται, ${m.timesSeen} φορές`
          : m.confirmedAt
            ? "το επιβεβαίωσε"
            : "αναφέρθηκε μία φορά";
      // HALF A YEAR WITH NOBODY SAYING IT OR CONFIRMING IT: not a certainty any more (lib/memory/care.ts, MASTER 4.2).
      const age = mayHaveChanged(m, now) ? ", πριν από πάνω από έξι μήνες: ίσως έχει αλλάξει" : "";
      // NUMBERED when the answer is asked to say which it used
      // (lib/chat/memory-citations.ts): the number is how it says so.
      return `${options.numbered ? `[${i + 1}]` : "-"} ${m.text} (${weight}${age})`;
    })
    .join("\n");
  return (
    "\n\nΠράγματα που ήδη ξέρεις για αυτόν τον χρήστη από προηγούμενες συνομιλίες. " +
    "Ό,τι επαναλαμβάνεται είναι σταθερό· ό,τι αναφέρθηκε μία φορά μπορεί να ήταν περιστασιακό — " +
    "μην το παρουσιάζεις ως μόνιμη προτίμηση" +
    (memories.some((m) => mayHaveChanged(m, now)) ? ". Ό,τι «ίσως έχει αλλάξει» μην το λες ως σίγουρο· όπου μπορείς να ρωτήσεις, ρώτα αν ισχύει" : "") +
    ":\n" +
    bulletList
  );
}

// The two pure predicates live in ./memory-policy so they can be executed
// by a build-gate test — this module pulls in the Anthropic SDK on load,
// which puts it out of reach of scripts/tests/load-ts.mjs. Re-exported
// here so existing importers keep one obvious place to look.
