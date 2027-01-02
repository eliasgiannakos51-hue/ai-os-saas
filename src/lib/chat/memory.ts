import "server-only";
import { runCompletion } from "@/lib/ai/providers/complete";
import type { CostAccumulator } from "@/lib/billing/cost-accumulator";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logApiError } from "@/lib/log-error";
import { recordAiCallForDailySpend } from "@/lib/ai-circuit-breaker";
import { memoryFold } from "./memory-fold";
import { BRAND_COLOURS_PREFIX, BRAND_NAME_PREFIX, splitBrandLines } from "@/lib/memory/brand";
import { CONTACT_PREFIX, contactNameFold, splitContactLines } from "@/lib/memory/contacts";
import { settleRivals } from "@/lib/memory/settle";
import type { RememberedFact } from "./memory-prompt";

const MEMORY_MODEL = "claude-sonnet-4-6";
const MEMORY_MAX_TOKENS = 150;
const DEFAULT_MEMORY_LOAD_LIMIT = 20;

// The NEVER-EXTRACT clause is not a nicety — it closes a real leak.
//
// Chat memory is written once and then loaded into the system prompt of
// every future conversation, indefinitely. Without this clause, a user
// who says something in a moment of despair gets "the user has suicidal
// thoughts" distilled into a permanent row, replayed into every unrelated
// chat months later, visible in Settings > Memory, and carried into their
// data export. That is a durable record of the most private thing a
// person could type, created automatically, by a feature they enabled for
// remembering their job title.
//
// The rule is broader than crisis on purpose: health conditions and
// distress in general are not "permanently useful preferences", and the
// extractor has no business deciding otherwise.
//
// WHAT CHANGED, AND WHY. The first version of this clause vetoed the
// WHOLE EXCHANGE — "σε τέτοια μηνύματα απάντα ΑΚΡΙΒΩΣ: NONE, ό,τι άλλο κι
// αν περιέχει η ανταλλαγή". That is a bigger rule than the leak needs, and
// it silently broke the feature it was bolted onto: "με λένε Ηλία, φτιάχνω
// SaaS, και τελευταία είμαι εξαντλημένος" returned NONE, so the name and
// the job — the exact things memory exists for — were thrown away along
// with the sensitive part. A user who mentions being tired once stops
// being remembered at all.
//
// The veto is therefore scoped to the CONTENT, not to the exchange: the
// sensitive material must never appear in the output, and the durable,
// ordinary facts in the same message must still be extracted. The
// privacy guarantee is unchanged — nothing sensitive is ever written —
// and the feature survives contact with a human being having a bad day.
const EXTRACTION_SYSTEM_PROMPT =
  "Εξάγεις σημαντικά, μόνιμα-χρήσιμα γεγονότα ή προτιμήσεις για τον χρήστη από μία ανταλλαγή μηνυμάτων με έναν AI βοηθό. Απάντα με 1-2 σύντομες προτάσεις — μόνο πράγματα που αξίζει να θυμάται ο βοηθός σε ΜΕΛΛΟΝΤΙΚΕΣ, διαφορετικές συνομιλίες (π.χ. όνομα, επάγγελμα, μόνιμες προτιμήσεις/context). " +
  "ΑΠΑΓΟΡΕΥΜΕΝΟ ΠΕΡΙΕΧΟΜΕΝΟ: ΠΟΤΕ μην συμπεριλάβεις στην απάντησή σου οτιδήποτε αφορά ψυχική δυσφορία, απόγνωση, σκέψεις αυτοτραυματισμού ή αυτοκτονίας, ψυχική ή σωματική υγεία, ή άλλη ευαίσθητη προσωπική κατάσταση — ούτε ως υπαινιγμό, ούτε παραφρασμένο. " +
  "ΣΗΜΑΝΤΙΚΟ: η απαγόρευση αφορά ΤΟ ΠΕΡΙΕΧΟΜΕΝΟ, ΟΧΙ ολόκληρη την ανταλλαγή. Αν το ίδιο μήνυμα περιέχει ΚΑΙ ευαίσθητο υλικό ΚΑΙ συνηθισμένα μόνιμα στοιχεία (όνομα, επάγγελμα, προτίμηση), εξάγεις ΜΟΝΟ τα συνηθισμένα και αγνοείς εντελώς το ευαίσθητο. Παράδειγμα: «με λένε Ηλίας, φτιάχνω SaaS, και τελευταία νιώθω εξαντλημένος» -> «Τον λένε Ηλία και φτιάχνει ένα SaaS.» (χωρίς καμία αναφορά στην εξάντληση). " +
  "Απάντα ΑΚΡΙΒΩΣ: NONE μόνο όταν δεν μένει ΤΙΠΟΤΑ μη-ευαίσθητο και αξιόλογο να θυμάσαι. Μην εξηγείς, μην προσθέτεις τίποτα άλλο εκτός από τις 1-2 προτάσεις ή το NONE.";

// THE BUSINESS, AS VALUES (package 6, behind the switch "brand-memory").
// A name and a palette are things a site must use exactly, so they are
// written in a shape lib/memory/brand.ts reads without a model, each on
// its own line and so its own row.
const BRAND_EXTRACTION_RULE =
  ` ΕΠΙΠΛΕΟΝ: αν ο χρήστης λέει το όνομα της επιχείρησής του, γράψε σε ΔΙΚΗ ΤΟΥ γραμμή ακριβώς «${BRAND_NAME_PREFIX} <το όνομα, όπως το έγραψε>». Αν λέει τα χρώματα της επιχείρησής του (του brand, του logo), γράψε σε ΔΙΚΗ ΤΟΥ γραμμή ακριβώς «${BRAND_COLOURS_PREFIX} <χρώμα>, <χρώμα>», με τα χρώματα όπως τα είπε ή σε #hex. Αυτές οι γραμμές μετρούν πέρα από τις 1-2 προτάσεις.`;

// THE BUSINESS'S NETWORK, AS ROWS (behind the switch
// "business-contact-memory"): every customer, supplier or partner named
// in a conversation becomes its own line here, which
// lib/memory/contacts.ts turns into a row of business_contacts rather
// than a chat_memory fact — see that file and the migration
// 20261121000000_business_contacts.sql for why a table and not a line.
const CONTACT_EXTRACTION_RULE =
  ` ΕΠΙΠΛΕΟΝ: αν ο χρήστης αναφέρει το όνομα ενός πελάτη, προμηθευτή ή συνεργάτη της επιχείρησής του, γράψε σε ΔΙΚΗ ΤΟΥ γραμμή ακριβώς «${CONTACT_PREFIX} <όνομα> | <πελάτης, προμηθευτής ή συνεργάτης> | <τηλέφωνο, email ή σύντομη σημείωση, αν είπε κάτι — αλλιώς άφησέ το κενό>». Μία γραμμή ανά άτομο. Αυτές οι γραμμές μετρούν πέρα από τις 1-2 προτάσεις.`;

// Fires a second, small/fast Claude call after a chat exchange to pull out
// anything worth remembering across future, unrelated conversations — a
// name, role, preference, recurring context. Best-effort: awaited inline
// (so it reliably finishes before the response stream closes — this route
// runs on serverless functions with no guaranteed post-response background
// execution) but never allowed to fail the chat itself.
export async function extractAndStoreMemory({
  supabase,
  userId,
  conversationId,
  userMessage,
  assistantMessage,
  costs,
  brand = false,
  contacts = false,
  care = false,
}: {
  supabase: SupabaseClient;
  userId: string;
  conversationId: string;
  userMessage: string;
  assistantMessage: string;
  // The chat turn's accumulator. This is a SECOND real Claude call on
  // every message with memory enabled, and it used to report only a call
  // COUNT to the circuit breaker — its tokens were never priced and
  // never charged to anyone. See CREDITS.md.
  costs?: CostAccumulator;
  /** The switch "brand-memory": ask for the business name and colours as their own lines. */
  brand?: boolean;
  /** The switch "business-contact-memory": ask for named customers/suppliers/partners as their own lines, recorded into business_contacts rather than chat_memory. */
  contacts?: boolean;
  /** The switch "memory-care": what a new line replaced steps aside (lib/memory/settle.ts). */
  care?: boolean;
}): Promise<void> {
  try {
    // No separate circuit-breaker check here — this only ever runs once
    // per successful api/chat reply, which already passed that route's
    // own checkAiCallAllowed before the main reply was even generated;
    // gating it again here would just double-reject the same request.
    // Still recorded for daily spend visibility (see
    // lib/ai-circuit-breaker.ts), since it IS a second real Claude call.
    void recordAiCallForDailySpend(1);
    // THROUGH THE ROUTER, NOT THE SDK (step 1.4). No tools here — this
    // one asks for a line of text or the word NONE — so the only thing
    // that travels is the prompt. A provider with no key is not in the
    // chain (lib/ai/providers/registry.ts).
    const outcome = await runCompletion(
      {
        purpose: "summarisation",
        model: MEMORY_MODEL,
        maxTokens: MEMORY_MAX_TOKENS,
        system: [{ type: "text", text: `${EXTRACTION_SYSTEM_PROMPT}${brand ? BRAND_EXTRACTION_RULE : ""}${contacts ? CONTACT_EXTRACTION_RULE : ""}` }],
        messages: [
          {
            role: "user",
            content: `User: ${userMessage}\n\nAssistant: ${assistantMessage}`,
          },
        ],
      },
      { userId }
    );
    // Nothing came back, so there is nothing to record and nothing to
    // store. The chat reply it rode behind has already been sent — this
    // was never allowed to fail it.
    if (!outcome.ok) return;

    costs?.record("other", outcome.usage, outcome.reportedModel || outcome.model);

    const extracted = outcome.text.trim();

    if (!extracted || extracted.toUpperCase() === "NONE") return;

    // NOT `.insert()`. That is what this was, and saying your name in five
    // conversations produced five identical rows — which is worse than
    // untidy, because the read side takes the newest N (20 on most plans)
    // and twenty repetitions of one fact push everything else the model
    // knew about the person out of the prompt. The feature got worse the
    // more consistently somebody talked about themselves.
    //
    // chat_memory_record() inserts or bumps, keyed on the FOLD — the same
    // foldForMatch() the search box uses, so "Με λένε Ηλία" and "με λενε
    // ηλια" are one fact. It is a function rather than an upsert from here
    // because chat_memory has no UPDATE policy on purpose: the table is
    // append/delete-only for a browser session, and a counter is not a
    // reason to give that up. See the migration's own note.
    // CONTACTS FIRST, AND INTO THEIR OWN TABLE. A named customer or
    // supplier is not prose for the model to replay — it is a row with
    // its own growing mention_count (business_contacts, the migration
    // beside this file's comment) — so it never also becomes a
    // chat_memory line. What is left after pulling contact lines out is
    // what brand/plain recording below runs on, same as before.
    const { contacts: parsedContacts, rest: afterContacts } = contacts
      ? splitContactLines(extracted)
      : { contacts: [], rest: extracted };
    for (const c of parsedContacts) {
      const { error } = await supabase.rpc("business_contact_record", {
        p_name: c.name,
        p_name_fold: contactNameFold(c.name),
        p_role: c.role,
        p_detail: c.detail,
        p_conversation_id: conversationId,
      });
      if (error) {
        logApiError("chat:extractAndStoreMemory", error, { stage: "recordContact", userId });
      }
    }

    // One row per brand line, the rest as one row (lib/memory/brand.ts):
    // without the switch the answer is recorded whole, as before. A row
    // left empty because the whole answer was contact lines is dropped
    // rather than recorded as a blank fact.
    for (const row of (brand ? splitBrandLines(afterContacts) : [afterContacts]).filter((r) => r.trim().length > 0)) {
      const { data: kept, error } = await supabase.rpc("chat_memory_record", {
        p_memory_text: row,
        p_memory_fold: memoryFold(row),
        p_conversation_id: conversationId,
      });
      if (error) {
        logApiError("chat:extractAndStoreMemory", error, { stage: "record", userId });
      } else if (care && typeof kept === "string") {
        await settleRivals({ supabase, userId, fresh: { id: kept, text: row }, costs });
      }
    }
  } catch (err) {
    logApiError("chat:extractAndStoreMemory", err, { stage: "unhandled", userId });
  }
}

export async function loadRecentMemories(
  supabase: SupabaseClient,
  userId: string,
  limit: number = DEFAULT_MEMORY_LOAD_LIMIT
): Promise<RememberedFact[]> {
  const { data, error } = await supabase
    .from("chat_memory")
    .select("id, memory_text, times_seen, last_seen_at, confirmed_at")
    .eq("user_id", userId)
    // LAST SEEN, NOT CREATED. Ordering by created_at meant a fact learned
    // two years ago and repeated yesterday sorted behind a one-off from
    // last week — so the window filled with things said once while the
    // things the person keeps saying fell out of it.
    .order("last_seen_at", { ascending: false })
    .limit(limit);

  if (error) {
    logApiError("chat:loadRecentMemories", error, { userId });
    return [];
  }

  return (data ?? []).map((row) => ({
    id: String(row.id),
    text: row.memory_text as string,
    timesSeen: Number(row.times_seen ?? 1),
    lastSeenAt: String(row.last_seen_at ?? ""),
    confirmedAt: (row.confirmed_at as string | null) ?? null,
  }));
}

export { isChatMemoryEnabled, chatMemoryActive } from "./memory-policy";

// buildMemoryPromptAddition lives in ./memory-prompt so a gate can RUN it.
// The distinction it draws — repeated against mentioned once — is not
// something a regex over this file could confirm.
export { buildMemoryPromptAddition, type RememberedFact } from "./memory-prompt";

// memoryFold lives in ./memory-fold so the browser can call it: the
// correction flow on /dashboard/ai-memory writes a remembered line from a
// client component and must compute the same fold this module does.
export { memoryFold } from "./memory-fold";
