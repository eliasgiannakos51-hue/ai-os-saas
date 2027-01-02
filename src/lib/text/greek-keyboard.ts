/**
 * GREEK TYPED WITH THE KEYBOARD LEFT ON ENGLISH.
 *
 * Run: node scripts/tests/greek-keyboard.test.mjs
 * Read by: src/lib/ai/providers/complete.ts (every model call),
 *          src/app/api/chat/route.ts (Chat's own call),
 *          src/lib/text/resolve-language.ts (which language to answer in),
 *          src/lib/pilot/intent.ts (Pilot's commands).
 *
 * This is NOT the phonetic greeklish of lib/text/unicode-patterns.ts
 * ("thelo na pas"), which a person spells by sound and a model reads
 * well. It is what the owner types (2026-12-02): the Greek keys pressed
 * with the English layout active, so «θέλω» arrives as "uelv" — θ is
 * the U key, ε the E key, λ the L key, ω the V key. A model reads that
 * as noise, and the old skeleton table read V as beta and W as omega,
 * so no surface of the app understood it.
 *
 * UNLIKE PHONETIC GREEKLISH, THIS IS NOT AMBIGUOUS. Every Latin key
 * stands for exactly one Greek letter on the standard Greek layout, so
 * decoding is a table lookup, not a guess. The only question is WHETHER
 * a text was typed that way, and that is answered from evidence: words
 * that decode into common Greek words, at least one of them through a
 * key no phonetic spelling would use (U for θ, V for ω, W for ς, Y for
 * υ, J for ξ, C for ψ).
 *
 * NOTHING IS REPLACED. A model is handed the decoded reading NEXT TO the
 * original (brand names and links survive in the original), and the
 * person's own text is stored as they typed it.
 */

/** The standard Greek layout, key by key. Q is the Greek question mark. */
const LAYOUT: Readonly<Record<string, string>> = {
  a: "α", b: "β", c: "ψ", d: "δ", e: "ε", f: "φ", g: "γ", h: "η", i: "ι", j: "ξ",
  k: "κ", l: "λ", m: "μ", n: "ν", o: "ο", p: "π", q: ";", r: "ρ", s: "σ", t: "τ",
  u: "θ", v: "ω", w: "ς", x: "χ", y: "υ", z: "ζ",
  A: "Α", B: "Β", C: "Ψ", D: "Δ", E: "Ε", F: "Φ", G: "Γ", H: "Η", I: "Ι", J: "Ξ",
  K: "Κ", L: "Λ", M: "Μ", N: "Ν", O: "Ο", P: "Π", Q: ";", R: "Ρ", S: "Σ", T: "Τ",
  U: "Θ", V: "Ω", W: "Σ", X: "Χ", Y: "Υ", Z: "Ζ",
};

/** The same keys, lower-case Greek, final sigma folded — for comparing only. */
const FOLD: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(LAYOUT).map(([k, g]) => [k, g === "ς" ? "σ" : g.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("el")]),
);

/**
 * Common Greek words, accent-free, final sigma as σ. Evidence, not a
 * dictionary: a text is read as Greek only when several of its words land
 * here. Words that are also ordinary English once decoded ("to" → το,
 * "me" → με) are left out, so an English sentence cannot qualify.
 */
const COMMON = new Set(
  (
    "και να τη την τον στο στη στην στον στα για σε που μου σου του της μας σας τους " +
    "θελω θελεις θελει θελουμε θελετε εχω εχεις εχει ειναι ειμαι εισαι οτι αυτο αυτα αυτη αυτοσ ενα μια " +
    "δεν ναι οχι τι πωσ ποτε ολα ολλα ολο ολουσ κανε κανεισ κανω καντο φτιαξε φτιαξεισ φτιαξτο " +
    "ανοιξε ανοιξεισ ανοιξω πασ παμε πανε παω βαλε βαλτο βγαλε βγαλτο δεσ δειξε ψαξε βρεσ στειλε γραψε " +
    "τωρα μετα πριν ακομα παλι ρε λοιπον ωραια καλα καλο σωστα εδω εκει αλλα επισησ δηλαδη γιατι " +
    "αν αμα θα απο ηδη μονο λιγο πολυ σαν κατι τιποτα ημερα ημερομηνια λεπτο ωρα σημερα αυριο χθεσ " +
    "μπορεισ μπορω πρεπει ειπα σου ειπα κανει εκανεσ εφτιαξεσ δουλευει παιζει βλεπω βλεπεισ"
  ).split(/\s+/),
);

/** Decoded words that read the same as an English word: never a tell. */
const ENGLISH_TWINS = new Set(["soy", "toy", "ua", "to", "me", "a", "o", "i"]);

const LATIN_WORD = /^[A-Za-z]+$/;
const TELL = /[uvwyjcUVWYJC]/;

/** One Latin word, read on the Greek layout, folded for comparison. */
function foldTyped(word: string): string {
  let out = "";
  for (const ch of word) out += FOLD[ch] ?? ch;
  return out;
}

function words(text: string): string[] {
  return text.split(/[^A-Za-z\p{Script=Greek}]+/u).filter(Boolean);
}

/**
 * Was this text typed in Greek with the English layout active?
 * Text that already contains Greek letters is not: it was typed in Greek.
 */
export function looksLikeGreekKeyboard(text: string): boolean {
  if (/\p{Script=Greek}/u.test(text)) return false;
  const latin = words(text).filter((w) => LATIN_WORD.test(w) && w.length >= 2);
  if (latin.length === 0) return false;
  let hits = 0;
  let tells = 0;
  for (const w of latin) {
    if (!COMMON.has(foldTyped(w))) continue;
    hits++;
    if (TELL.test(w) && !ENGLISH_TWINS.has(w.replace(/[A-Z]/g, (c) => c.toLowerCase()))) tells++;
  }
  // Phonetic greeklish ("thelo na pas sto") qualifies too, through the
  // second and third rules: it IS Greek, and its layout reading is close
  // enough to help a model rather than mislead it.
  const anyTell = latin.some((w) => TELL.test(w));
  return (hits >= 2 && tells >= 1) || (hits >= 3 && hits * 2 >= latin.length) || (hits >= 2 && anyTell && hits * 3 >= latin.length);
}

/** Every Latin word of `text` read on the Greek layout; links, addresses and numbers kept. */
export function decodeGreekKeyboard(text: string): string {
  return text
    .split(/(\s+)/)
    .map((token) => {
      if (/^\s+$/.test(token) || /[@/:.]\w|^https?/i.test(token) || /\d/.test(token)) return token;
      let out = "";
      for (const ch of token) out += LAYOUT[ch] ?? ch;
      // A sigma that ends a word is written ς.
      return out.replace(/σ(?=[^\p{L}]*$)/u, "ς");
    })
    .join("");
}

/**
 * The note handed to a model beside a message typed this way, or null.
 * The original stays first: brand names, links and names in it are
 * spelled right only there.
 */
export function greekKeyboardNote(text: string): string | null {
  // LINE BY LINE: a person's words often sit inside a longer prompt in
  // English (a route's own instructions), and decoding THAT would hand the
  // model a paragraph of nonsense. Only the lines typed this way are read.
  const lines = text.split(/\n+/).filter((line) => looksLikeGreekKeyboard(line));
  if (lines.length === 0) return null;
  const read = lines.map((line) => decodeGreekKeyboard(line.trim())).join("\n");
  return (
    "[The person typed Greek with the keyboard left on the English layout. " +
    `Read on the Greek layout it says: «${read}». ` +
    "Understand it as Greek and answer in Greek; keep names, brands and links as they appear in the original.]"
  );
}

/** A message's text with the note appended, when it needs one. */
export function withGreekKeyboardNote(text: string): string {
  const note = greekKeyboardNote(text);
  return note ? `${text}\n\n${note}` : text;
}
