#!/usr/bin/env node
/*
 * CAN image-qr.test.mjs SEE A QR CODE BROKEN? A Wi-Fi name that is not
 * escaped, a bare address left without https://, and contrast measured
 * without the gamma curve each come back here.
 *
 * Run: node scripts/tests/image-qr.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const GATE = "scripts/tests/image-qr.test.mjs";
const QR = "src/lib/images/qr.ts";

const MUTANTS = [
    { name: "Wi-Fi names are not escaped", file: QR, from: '  const esc = (s: string) => s.replace(/([\\\\;,:"])/g, "\\\\$1");', to: "  const esc = (s: string) => s;", expect: "Wi-Fi escapes" },
    { name: "a bare address is left without https://", file: QR, from: "  if (/^(www\\.)?[\\p{L}\\p{N}-]+(\\.[\\p{L}\\p{N}-]+)+(\\/\\S*)?$/u.test(t)) return `https://${t}`;\n", to: "", expect: "a link without its scheme gets https://" },
    { name: "contrast is measured without gamma", file: QR, from: "(c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)", to: "c", expect: "grey on white is flagged" },
];

await runMutations({ name: "image-qr", gate: GATE, targets: [QR], mutants: MUTANTS });
