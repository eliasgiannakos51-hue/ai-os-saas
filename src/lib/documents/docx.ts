import type { PdfBlock, PdfRun } from "@/lib/pdf/blocks";
import { zipStore } from "@/lib/websites/zip-store";

/**
 * A DOCUMENT AS A WORD FILE (.docx) — real paragraphs, headings and lists
 * Word can edit, from the same blocks the PDF is drawn from
 * (lib/pdf/blocks.ts htmlToBlocks), so the two downloads of one document
 * say the same thing (MASTER 16, package 14).
 *
 * WRITTEN HERE, NOT WITH A LIBRARY. A .docx is a zip of a handful of XML
 * parts; lib/websites/zip-store.ts already writes the zip, and the parts
 * below are the minimum Word, LibreOffice and Google Docs all open:
 * the content types, the package relationship, the document, its styles
 * (Title, Heading 1–3) and its numbering (bullets, and a fresh 1, 2, 3
 * for each numbered list). A dependency for this would be one more thing
 * in the path of a file built from text a model wrote.
 *
 * NO FONT IS NAMED, for the reason lib/presentations/pptx.ts gives: the
 * program that opens it substitutes per script better than a name chosen
 * here. The language is set on every run, so Word's spelling and
 * hyphenation are Greek for a Greek document; an Arabic or Hebrew
 * document is laid out right to left.
 *
 * Held by scripts/tests/document-writer.test.mjs (the parts, read back) and
 * scripts/tests/document-writer.prodtest.mjs (LibreOffice Writer opens it).
 */

const RTL = new Set(["ar", "he", "fa", "ur"]);
const LANG: Record<string, string> = { el: "el-GR", en: "en-US", es: "es-ES", fr: "fr-FR", de: "de-DE", it: "it-IT", pt: "pt-PT", zh: "zh-CN", ja: "ja-JP", ar: "ar-SA" };

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function runXml(run: PdfRun, lang: string, rtl: boolean): string {
  const props = [run.bold ? "<w:b/><w:bCs/>" : "", run.italic ? "<w:i/><w:iCs/>" : "", run.underline ? '<w:u w:val="single"/>' : "", rtl ? "<w:rtl/>" : "", `<w:lang w:val="${lang}" w:bidi="${lang}" w:eastAsia="${lang}"/>`].join("");
  return `<w:r><w:rPr>${props}</w:rPr><w:t xml:space="preserve">${xml(run.text)}</w:t></w:r>`;
}

/** A stored picture as the Word file carries it. */
export type DocxImage = { bytes: Uint8Array; type: "png" | "jpg"; width: number; height: number };

/** English Metric Units: 9525 to a pixel, 914400 to an inch. */
const EMU = 9525;
/** The text column of the page below: A4 less an inch each side. */
const COLUMN_EMU = Math.round(6.27 * 914400);

export function renderDocx(title: string, blocks: readonly PdfBlock[], locale: string, images: ReadonlyMap<string, DocxImage> = new Map()): Uint8Array {
  const lang = LANG[locale] ?? "en-US";
  const rtl = RTL.has(locale);
  const links: string[] = [];
  const media: DocxImage[] = [];
  const ordered: number[] = [];
  let lastWasOrdered = false;
  const bidi = rtl ? "<w:bidi/>" : "";

  const runsXml = (runs: readonly PdfRun[]) =>
    runs
      .map((run) => {
        if (run.href && /^https?:\/\//i.test(run.href)) {
          links.push(run.href);
          return `<w:hyperlink r:id="rLink${links.length}">${runXml({ ...run, href: undefined }, lang, rtl)}</w:hyperlink>`;
        }
        return runXml(run, lang, rtl);
      })
      .join("");

  const body: string[] = [`<w:p><w:pPr><w:pStyle w:val="Title"/>${bidi}</w:pPr>${runXml({ text: title }, lang, rtl)}</w:p>`];
  for (const block of blocks) {
    if (block.kind === "listItem") {
      const isOrdered = /^\d+\.$/.test(block.marker);
      // A NEW NUMBERED LIST STARTS AT 1: each one gets its own numbering
      // instance (numId 3, 4, …) over the decimal definition.
      if (isOrdered && !lastWasOrdered) ordered.push(3 + ordered.length);
      const numId = isOrdered ? ordered[ordered.length - 1] : 1;
      lastWasOrdered = isOrdered;
      body.push(`<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${numId}"/></w:numPr>${bidi}</w:pPr>${runsXml(block.runs)}</w:p>`);
      continue;
    }
    lastWasOrdered = false;
    if (block.kind === "heading") body.push(`<w:p><w:pPr><w:pStyle w:val="Heading${block.level}"/>${bidi}</w:pPr>${runsXml(block.runs)}</w:p>`);
    else if (block.kind === "paragraph") body.push(`<w:p><w:pPr>${bidi}</w:pPr>${runsXml(block.runs)}</w:p>`);
    else if (block.kind === "table") {
      const line = '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="D9D9D9"/>';
      const width = Math.floor(9026 / Math.max(1, block.rows[0]?.length ?? 1));
      const rows = block.rows.map((row, r) => {
        const head = block.header && r === 0;
        const cells = row.map((cell) => `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/><w:tcBorders>${line}</w:tcBorders></w:tcPr><w:p><w:pPr>${bidi}<w:spacing w:before="60" w:after="60"/></w:pPr>${runsXml(head ? cell.map((x) => ({ ...x, bold: true })) : cell)}</w:p></w:tc>`);
        return `<w:tr><w:trPr><w:cantSplit/>${head ? "<w:tblHeader/>" : ""}</w:trPr>${cells.join("")}</w:tr>`;
      });
      // A paragraph after it: Word joins two tables that touch, and needs one before the end of the page.
      body.push(`<w:tbl><w:tblPr>${rtl ? "<w:bidiVisual/>" : ""}<w:tblW w:w="5000" w:type="pct"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${(block.rows[0] ?? []).map(() => `<w:gridCol w:w="${width}"/>`).join("")}</w:tblGrid>${rows.join("")}</w:tbl><w:p><w:pPr><w:spacing w:after="60"/></w:pPr></w:p>`);
    } else if (block.kind === "image") {
      const image = images.get(block.path);
      if (!image) continue;
      media.push(image);
      const n = media.length;
      const scale = Math.min(1, COLUMN_EMU / (image.width * EMU), (8.5 * 914400) / (image.height * EMU));
      const cx = Math.round(image.width * EMU * scale);
      const cy = Math.round(image.height * EMU * scale);
      body.push(
        `<w:p><w:pPr>${bidi}</w:pPr><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Picture ${n}" descr="${xml(block.alt)}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="Picture ${n}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rImage${n}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`
      );
    }
    else body.push(`<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BFBFBF"/></w:pBdr></w:pPr></w:p>`);
  }

  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${W}><w:body>${body.join("")}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;

  const heading = (level: number, size: number) =>
    `<w:style w:type="paragraph" w:styleId="Heading${level}"><w:name w:val="heading ${level}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="${level - 1}"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="${lang}" w:bidi="${lang}" w:eastAsia="${lang}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="240"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="40"/><w:szCs w:val="40"/></w:rPr></w:style>${heading(1, 32)}${heading(2, 28)}${heading(3, 24)}<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:left="720"/><w:spacing w:after="60"/></w:pPr></w:style></w:styles>`;

  const level = (fmt: string, text: string) =>
    `<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl>`;
  const numbering = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/>${level("bullet", "•")}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="singleLevel"/>${level("decimal", "%1.")}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>${ordered
    .map((id) => `<w:num w:numId="${id}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`)
    .join("")}</w:numbering>`;

  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rNumbering" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>${links
    .map((href, i) => `<Relationship Id="rLink${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${xml(href)}" TargetMode="External"/>`)
    .join("")}${media.map((m, i) => `<Relationship Id="rImage${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${i + 1}.${m.type}"/>`).join("")}</Relationships>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${media.length > 0 ? '<Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/>' : ""}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rDoc" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rCore" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`;

  const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xml(title)}</dc:title><dc:language>${lang}</dc:language></cp:coreProperties>`;

  const enc = new TextEncoder();
  return zipStore([
    { name: "[Content_Types].xml", data: enc.encode(contentTypes) },
    { name: "_rels/.rels", data: enc.encode(rels) },
    { name: "docProps/core.xml", data: enc.encode(core) },
    { name: "word/document.xml", data: enc.encode(document) },
    { name: "word/styles.xml", data: enc.encode(styles) },
    { name: "word/numbering.xml", data: enc.encode(numbering) },
    { name: "word/_rels/document.xml.rels", data: enc.encode(docRels) },
    ...media.map((m, i) => ({ name: `word/media/image${i + 1}.${m.type}`, data: m.bytes })),
  ]);
}
