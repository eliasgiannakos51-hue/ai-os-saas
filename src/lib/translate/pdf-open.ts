import type { PdfFonts } from "@/lib/translate/pdf";

/**
 * WHAT A PDF NEEDS IN THE BROWSER, fetched the first time one is opened and never
 * before: the reader (pdf.js, in a worker of its own), the writer (pdf-lib) and the
 * letters of the language it is written in.
 */
type PdfJsModule = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
type Reader = Parameters<(typeof import("@/lib/translate/pdf"))["readPdf"]>[0];

let reader: Promise<Reader> | null = null;
export function loadPdfJs(): Promise<Reader> {
  reader ??= import("pdfjs-dist/legacy/build/pdf.mjs").then((m: PdfJsModule) => {
    m.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
    return m as unknown as Reader;
  });
  return reader;
}

export async function loadPdfWriter(): Promise<{ lib: typeof import("pdf-lib"); fontkit: unknown }> {
  const [lib, fontkit] = await Promise.all([import("pdf-lib"), import("@pdf-lib/fontkit")]);
  return { lib, fontkit: (fontkit as { default?: unknown }).default ?? fontkit };
}

const bytes = async (url: URL) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error("font");
  return new Uint8Array(await res.arrayBuffer());
};

/** The same faces the app's own PDFs are written in (src/lib/pdf/font-stack.ts). */
export async function loadPdfFonts(language: string): Promise<PdfFonts> {
  const [regular, bold, italic, boldItalic] = await Promise.all([
    bytes(new URL("../pdf/fonts/Inter.ttf", import.meta.url)),
    bytes(new URL("../pdf/fonts/Inter-Bold.ttf", import.meta.url)),
    bytes(new URL("../pdf/fonts/Inter-Italic.ttf", import.meta.url)),
    bytes(new URL("../pdf/fonts/Inter-BoldItalic.ttf", import.meta.url)),
  ]);
  const more = language === "zh" || language === "ja" ? await bytes(new URL("../pdf/fonts/NotoSansSC.ttf", import.meta.url)) : language === "ar" ? await bytes(new URL("../pdf/fonts/NotoSansArabic.ttf", import.meta.url)) : null;
  return { regular, bold, italic, boldItalic, more, rtl: language === "ar" };
}
