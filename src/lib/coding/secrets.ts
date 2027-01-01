/**
 * A KEY WRITTEN INTO CODE («ΔΕΝ ΚΑΝΕΙ: ποτέ κλειδιά μέσα στον κώδικα», the owner's
 * «13. CODING»). The shapes companies give their keys, and a private key's first line. A
 * name with a made-up value («API_KEY = "your-key-here"») is not one.
 *
 * Pure: scripts/tests/coding-stage.test.mjs runs it.
 */
const SHAPES: readonly RegExp[] = [
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY/,
  /\bsk-(?:ant-|proj-|live-|test-)?[A-Za-z0-9_-]{24,}/,
  /\b(?:sk|rk|pk)_live_[A-Za-z0-9]{16,}/,
  /\bwhsec_[A-Za-z0-9]{24,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bAIza[0-9A-Za-z_-]{35}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{36,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{40,}/,
  /\bglpat-[A-Za-z0-9_-]{20,}/,
  /\bxox[abprs]-[A-Za-z0-9-]{20,}/,
  /\bSG\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{30,}/,
  /\beyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/,
  /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s:@/"']+:[^\s@/"']{6,}@(?!localhost|127\.0\.0\.1)/i,
];

export function looksLikeSecret(text: string): boolean {
  return SHAPES.some((re) => re.test(text));
}
