/**
 * GREEK IN LATIN LETTERS, the way a Greek writes their own name in an address (ELOT 743, as
 * on road signs and passports, with φ as f): «Φούρνος της Γειτονιάς» → «fournos tis geitonias».
 * For addresses and file names only, never for anything a person reads as their own words.
 * Takes lower case; anything that is not Greek passes as it is.
 */
const PAIRS: [RegExp, string][] = [
  [/ου/g, "ou"],
  [/([αεη])υ(?=[θκξπσςτφχψ]|$|[^α-ω])/g, "$1f"],
  [/([αεη])υ/g, "$1v"],
  [/γ(?=[γξχ])/g, "n"],
  [/(^|[^α-ωa-z0-9])μπ/g, "$1b"],
  [/μπ/g, "mp"],
];
const ONE: Record<string, string> = { α: "a", β: "v", γ: "g", δ: "d", ε: "e", ζ: "z", η: "i", θ: "th", ι: "i", κ: "k", λ: "l", μ: "m", ν: "n", ξ: "x", ο: "o", π: "p", ρ: "r", σ: "s", ς: "s", τ: "t", υ: "y", φ: "f", χ: "ch", ψ: "ps", ω: "o" };

export function greekToLatin(text: string): string {
  const plain = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return PAIRS.reduce((t, [from, to]) => t.replace(from, to), plain).replace(/[α-ως]/g, (c) => ONE[c] ?? c);
}
