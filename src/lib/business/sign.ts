import type { PdfBlock } from "@/lib/pdf/blocks";
import { priceText, type Profile } from "@/lib/business/profile";
import { inLanguage, spoken } from "@/lib/business/other-languages";

/**
 * THE PRICE LIST, TO BE PRINTED, in the language it was written in and then in each of the others: one
 * table for each, under the name of its language in that language. A price is written as that language
 * writes it. Pure: scripts/tests/business-languages.test.mjs runs it.
 */
export function signBlocks(p: Profile, page: string): PdfBlock[] {
  if (!p.products.length) return [];
  const own = spoken(p, page), list = [own, ...Object.keys(p.other).filter((l) => l !== own && Object.keys(p.other[l]).length > 0)];
  const words = (text: string, bold = false) => [{ text, ...(bold ? { bold } : {}) }];
  return [
    ...(p.name ? [{ kind: "heading" as const, level: 1 as const, runs: words(p.name) }] : []),
    ...list.flatMap((l): PdfBlock[] => {
      const q = l === own ? p : inLanguage(p, l), name = new Intl.DisplayNames([l], { type: "language" }).of(l) ?? l;
      return [
        ...(list.length > 1 ? [{ kind: "heading" as const, level: 2 as const, runs: words(name.charAt(0).toLocaleUpperCase(l) + name.slice(1)) }] : []),
        ...(q.kind ? [{ kind: "paragraph" as const, runs: words(q.kind) }] : []),
        { kind: "table", header: false, rows: q.products.map((x) => [x.note ? [{ text: x.name, bold: true }, { text: ` ${x.note}` }] : words(x.name, true), words(x.price === null ? "" : priceText(x.price, p.currency, l))]) },
      ];
    }),
  ];
}
