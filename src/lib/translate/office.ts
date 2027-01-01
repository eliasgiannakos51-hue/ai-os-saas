import { readZip, writeZip, type ZipFile } from "@/lib/zip/web-zip";

/**
 * A WORD, POWERPOINT OR EXCEL FILE WITH ITS WORDS IN ANOTHER LANGUAGE AND
 * NOTHING ELSE CHANGED (the owner's «14. TRANSLATE»: «ίδια διάταξη, οι τύποι του
 * Excel μένουν»; docs/design/approved/06-Translate.png).
 *
 * THE FILE IS NEVER REWRITTEN, IT IS FILLED IN. Each is a zip of XML: the places
 * where words stand are found by their position in the text, and the new words are
 * put at the same places. Every other character (styles, tables, pictures, formulas,
 * page breaks, a tag this file has never heard of) is the one that came in.
 *
 * A SENTENCE WITH BOLD IN ITS MIDDLE IS SENT WHOLE, with marks where the look changes
 * («<1>We open at</1><2>6:00</2>»), because a translator needs the sentence. Marks that come
 * back missing or out of order lose the change of look in that one sentence, and
 * never a word of it.
 *
 * It runs in the browser: the file stays with the person and only its words are
 * sent. scripts/tests/translate-office.test.mjs runs it in Node on real files.
 */
export type OfficeKind = "docx" | "pptx" | "xlsx";
/** One place for words in one part of the file. */
type Slot = { start: number; end: number; tag: number; tagEnd: number };
type Group = { key: string; slots: Slot[]; text: string };
type Segment = { part: string; groups: Group[]; piece: number; lead: string; trail: string; at: number };
export type OfficePiece = { text: string; marked: boolean };
export type OfficePlan = { kind: OfficeKind; files: ZipFile[]; xml: Map<string, string>; segments: Segment[]; pieces: OfficePiece[] };

const TAG = /<(?:[^>"']|"[^"]*"|'[^']*')*>/g;
const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
export const unescapeXml = (s: string) => s.replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|(\w+));/g, (all, hex, dec, name) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : (ENTITIES[name] ?? all)));
// A control character ends an XML file where it stands.
export const escapeXml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

type Dialect = { paragraphs: string[]; run: string; look: string; words: string; breaks: string[]; link: string | null; skip: string[]; preserve: boolean };
const WORD: Dialect = { paragraphs: ["w:p"], run: "w:r", look: "w:rPr", words: "w:t", breaks: ["w:tab", "w:br", "w:cr", "w:ptab", "w:footnoteReference", "w:endnoteReference", "w:drawing", "w:object", "w:pict"], link: "w:hyperlink", skip: [], preserve: true };
const POWERPOINT: Dialect = { paragraphs: ["a:p"], run: "a:r", look: "a:rPr", words: "a:t", breaks: ["a:br", "a:fld"], link: null, skip: [], preserve: false };
const EXCEL: Dialect = { paragraphs: ["si", "is", "text"], run: "r", look: "rPr", words: "t", breaks: [], link: null, skip: ["rPh"], preserve: true };
const DIALECT: Record<OfficeKind, Dialect> = { docx: WORD, pptx: POWERPOINT, xlsx: EXCEL };

/** The parts of each file where a reader finds words, in the order they are read. */
const PARTS: Record<OfficeKind, RegExp> = {
  docx: /^word\/(?:document|header\d*|footer\d*|footnotes|endnotes|comments)\.xml$/,
  pptx: /^ppt\/(?:slides\/slide\d+|notesSlides\/notesSlide\d+|charts\/chart\d+|diagrams\/data\d+)\.xml$/,
  xlsx: /^xl\/(?:sharedStrings|worksheets\/sheet\d+|comments\d*|comments\/comment\d+)\.xml$/,
};
const numbered = (name: string) => name.replace(/\d+/g, (n) => n.padStart(6, "0"));
const partOrder = (name: string) => (/document|slides\/|sharedStrings/.test(name) ? 0 : /header/.test(name) ? 1 : 2);

const nameOf = (tag: string) => /^<\/?([^\s/>]+)/.exec(tag)?.[1] ?? "";
/** What makes two runs look different to a reader: not the language, the spell checker's marks or when it was typed. */
const sameLook = (look: string) => look.replace(/<w:(?:lang|noProof|rtl|cs)\b[^>]*\/>/g, "").replace(/\s(?:w:rsid\w*|lang|altLang|dirty|err|noProof|smtClean)="[^"]*"/g, "").replace(/<w:rPr>\s*<\/w:rPr>|<a:rPr\s*\/>|<a:rPr>\s*<\/a:rPr>|<w:rPr\s*\/>/g, "");

const WORDS = /\p{L}/u;
const ADDRESS = /^(?:https?:\/\/|www\.)\S+$|^[^\s@]+@[^\s@]+\.[^\s@]+$/i;
/** Numbers, signs and addresses stay as they are: they are not sent and cost nothing. */
export const needsWords = (text: string) => WORDS.test(text) && !ADDRESS.test(text.trim());

/** Every stretch of words in one XML part. */
function segmentsOf(part: string, xml: string, d: Dialect): Omit<Segment, "piece">[] {
  const out: Omit<Segment, "piece">[] = [];
  type Open = { groups: Group[]; run: { look: string } | null; link: number };
  const stack: Open[] = [];
  let links = 0;
  let skipping = 0;
  let lookFrom = -1;
  const close = (p: Open) => {
    const groups = p.groups.filter((g) => g.slots.length > 0);
    p.groups = [];
    const all = groups.map((g) => g.text).join("");
    if (!needsWords(all)) return;
    // A space on its own does not make a look: it goes with what stands before it.
    const merged: Group[] = [];
    for (const g of groups) {
      const last = merged[merged.length - 1];
      if (last && (last.key === g.key || !g.text.trim())) {
        last.text += g.text;
        last.slots.push(...g.slots);
      } else merged.push({ ...g, slots: [...g.slots] });
    }
    const lead = /^\s*/.exec(all)![0];
    const trail = /\s*$/.exec(all)![0];
    out.push({ part, groups: merged, lead, trail, at: groups[0].slots[0].tag });
  };
  TAG.lastIndex = 0;
  for (let m = TAG.exec(xml); m; m = TAG.exec(xml)) {
    const tag = m[0];
    if (tag.startsWith("<?") || tag.startsWith("<!")) continue;
    const name = nameOf(tag);
    const closing = tag.startsWith("</");
    const empty = tag.endsWith("/>");
    if (d.skip.includes(name)) {
      if (!empty) skipping += closing ? -1 : 1;
      continue;
    }
    if (skipping > 0) continue;
    if (d.paragraphs.includes(name)) {
      if (empty) continue;
      if (closing) { const p = stack.pop(); if (p) close(p); }
      else stack.push({ groups: [], run: null, link: 0 });
      continue;
    }
    const p = stack[stack.length - 1];
    if (!p) continue;
    if (name === d.link && !empty) { p.link = closing ? 0 : ++links; continue; }
    if (name === d.run && !empty) { p.run = closing ? null : { look: "" }; continue; }
    if (name === d.look && p.run) {
      if (closing) { if (lookFrom >= 0) p.run.look = xml.slice(lookFrom, m.index + tag.length); lookFrom = -1; }
      else if (empty) p.run.look = tag;
      else lookFrom = m.index;
      continue;
    }
    if (d.breaks.includes(name) && !closing && (p.run || d !== WORD)) { close(p); continue; }
    if (name !== d.words || closing || empty) continue;
    const start = m.index + tag.length;
    const end = xml.indexOf(`</${d.words}>`, start);
    if (end < 0) break;
    const text = unescapeXml(xml.slice(start, end));
    const key = `${p.link}|${sameLook(p.run?.look ?? "")}`;
    const slot: Slot = { start, end, tag: m.index, tagEnd: start };
    const last = p.groups[p.groups.length - 1];
    if (last && last.key === key) { last.slots.push(slot); last.text += text; }
    else p.groups.push({ key, slots: [slot], text });
    TAG.lastIndex = end;
  }
  return out;
}

export const escapeMarks = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

export async function openOffice(bytes: Uint8Array, kind: OfficeKind): Promise<OfficePlan> {
  const files = await readZip(bytes);
  const parts = files.filter((f) => PARTS[kind].test(f.name)).sort((a, b) => partOrder(a.name) - partOrder(b.name) || numbered(a.name).localeCompare(numbered(b.name)));
  if (parts.length === 0) throw new Error("not_office");
  const xml = new Map<string, string>();
  const segments: Segment[] = [];
  const pieces: OfficePiece[] = [];
  const known = new Map<string, number>();
  for (const f of parts) {
    const text = new TextDecoder().decode(f.bytes);
    xml.set(f.name, text);
    for (const s of segmentsOf(f.name, text, DIALECT[kind])) {
      const marked = s.groups.length > 1;
      const whole = marked ? s.groups.map((g, i) => `<${i + 1}>${escapeMarks(g.text)}</${i + 1}>`).join("").trim() : s.groups[0].text.trim();
      // The same words twice are one piece: paid once, and said the same way everywhere.
      const id = `${marked ? "m" : "p"}${whole}`;
      let piece = known.get(id);
      if (piece === undefined) {
        piece = pieces.push({ text: whole, marked }) - 1;
        known.set(id, piece);
      }
      segments.push({ ...s, piece });
    }
  }
  return { kind, files, xml, segments, pieces };
}

/** What each look gets of a translated sentence, or null when its marks are not the ones that were sent. */
export function byMarks(text: string, count: number): string[] | null {
  const out: string[] = [];
  const mark = /<(\d+)>([\s\S]*?)<\/\1>/g;
  let at = 0;
  for (let m = mark.exec(text); m; m = mark.exec(text)) {
    const between = text.slice(at, m.index);
    if (/<\/?\d+>/.test(between) || /<\/?\d+>/.test(m[2]) || Number(m[1]) !== out.length + 1) return null;
    if (out.length > 0) out[out.length - 1] += between;
    else if (between.trim()) return null;
    out.push(m[2]);
    at = m.index + m[0].length;
  }
  if (out.length !== count || /<\/?\d+>/.test(text.slice(at))) return null;
  out[out.length - 1] += text.slice(at);
  return out.map((s) => s.replace(/&lt;/g, "<").replace(/&amp;/g, "&"));
}
/** The words of a piece without its marks: what a person reads and changes. */
export const plainOf = (text: string) => text.replace(/<\/?\d+>/g, "").replace(/&lt;/g, "<").replace(/&amp;/g, "&");

type Put = { from: number; to: number; text: string };

function putsFor(s: Segment, translation: string, d: Dialect): Put[] {
  const puts: Put[] = [];
  const shares = s.groups.length === 1 ? [plainOf(translation)] : byMarks(translation, s.groups.length);
  const longest = s.groups.reduce((best, g, i) => (g.text.length > s.groups[best].text.length ? i : best), 0);
  const texts = shares ?? s.groups.map((_, i) => (i === longest ? plainOf(translation) : ""));
  s.groups.forEach((g, i) => {
    const text = `${i === 0 ? s.lead : ""}${i === 0 ? texts[i].trimStart() : texts[i]}`;
    const whole = i === s.groups.length - 1 ? `${text.trimEnd()}${s.trail}` : text;
    g.slots.forEach((slot, j) => {
      const value = j === 0 ? whole : "";
      // Word and Excel drop a space at the edge of words unless it is said to matter.
      if (d.preserve && value !== value.trim()) puts.push({ from: slot.tag, to: slot.tagEnd, text: `<${d.words} xml:space="preserve">` });
      puts.push({ from: slot.start, to: slot.end, text: escapeXml(value) });
    });
  });
  return puts;
}

export function fill(xml: string, puts: readonly Put[]): string {
  let out = "";
  let at = 0;
  for (const p of [...puts].sort((a, b) => a.from - b.from || a.to - b.to)) {
    out += xml.slice(at, p.from) + p.text;
    at = p.to;
  }
  return out + xml.slice(at);
}

const em = (s: string) => [...s].reduce((n, c) => n + (/[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(c) ? 2 : 1), 0);

/**
 * A SLIDE'S BOX HOLDS WHAT IT HELD. PowerPoint works out how small the words must
 * be only when somebody types in the box, so a longer language would run out of
 * it until then: the smaller size is written here, for boxes that got longer.
 */
function fitBoxes(before: string, after: string): string {
  const box = /<p:txBody>[\s\S]*?<\/p:txBody>/g;
  const was = before.match(box) ?? [];
  let i = -1;
  return after.replace(box, (now) => {
    const old = was[++i] ?? "";
    const wordsIn = (s: string) => em(unescapeXml((s.match(/<a:t>[\s\S]*?<\/a:t>/g) ?? []).join("").replace(/<[^>]+>/g, "")));
    const ratio = wordsIn(now) / Math.max(1, wordsIn(old));
    if (ratio <= 1.1 || /<a:spAutoFit\s*\/>/.test(now)) return now;
    const had = Number(/<a:normAutofit[^>]*fontScale="(\d+)"/.exec(now)?.[1] ?? 100_000);
    const scale = Math.max(50_000, Math.round(had / Math.sqrt(ratio) / 1_000) * 1_000);
    const fit = `<a:normAutofit fontScale="${scale}" lnSpcReduction="10000"/>`;
    if (/<a:normAutofit\b[^>]*\/>/.test(now)) return now.replace(/<a:normAutofit\b[^>]*\/>/, fit);
    if (/<a:noAutofit\s*\/>/.test(now)) return now.replace(/<a:noAutofit\s*\/>/, fit);
    if (/<a:bodyPr\b[^>]*\/>/.test(now)) return now.replace(/<a:bodyPr\b([^>]*)\/>/, `<a:bodyPr$1>${fit}</a:bodyPr>`);
    return now.replace(/(<a:bodyPr\b[^>]*>)((?:<a:prstTxWarp[\s\S]*?<\/a:prstTxWarp>)?)/, `$1$2${fit}`);
  });
}

/** What follows `w:bidi` inside a paragraph's settings, in the order Word demands. */
const AFTER_BIDI = /<w:(?:adjustRightInd|snapToGrid|spacing|ind|contextualSpacing|mirrorIndents|suppressOverlap|jc|textDirection|textAlignment|textboxTightWrap|outlineLvl|divId|cnfStyle|rPr|sectPr|pPrChange)\b/;
const AFTER_RTL = /<w:(?:cs|em|lang|eastAsianLayout|specVanish|oMath)\b/;
function inside(body: string, piece: string, after: RegExp): string {
  const at = body.search(after);
  return at < 0 ? body + piece : body.slice(0, at) + piece + body.slice(at);
}
/** Right to left, or back: paragraphs, runs and the columns of tables. */
function turnWord(xml: string, rtl: boolean): string {
  let out = xml.replace(/<w:(?:bidi|rtl|bidiVisual)(?:\s[^>]*)?\/>/g, "");
  if (!rtl) return out;
  out = out.replace(/(<w:p(?:\s[^>]*)?>)(<w:pPr(?:\s[^>]*)?>([\s\S]*?)<\/w:pPr>|<w:pPr\s*\/>)?/g, (all, open: string, had: string | undefined, body: string | undefined) => (open.endsWith("/>") ? all : `${open}<w:pPr>${inside(had ? (body ?? "") : "", "<w:bidi/>", AFTER_BIDI)}</w:pPr>`));
  out = out.replace(/(<w:r(?:\s[^>]*)?>)(<w:rPr>([\s\S]*?)<\/w:rPr>|<w:rPr\s*\/>)?/g, (all, open: string, had: string | undefined, body: string | undefined) => {
    if (open.endsWith("/>")) return all;
    let look = had ? (body ?? "") : "";
    // Right-to-left words read their size and weight from settings of their own.
    if (!/<w:szCs\b/.test(look)) look = look.replace(/(<w:sz w:val="(\d+)"\/>)/, '$1<w:szCs w:val="$2"/>');
    if (!/<w:bCs\b/.test(look)) look = look.replace(/<w:b\/>/, "<w:b/><w:bCs/>");
    return `${open}<w:rPr>${inside(look, "<w:rtl/>", AFTER_RTL)}</w:rPr>`;
  });
  return out.replace(/<w:tblPr>((?:<w:tblStyle\b[^>]*\/>)?(?:<w:tblpPr\b[^>]*\/>)?(?:<w:tblOverlap\b[^>]*\/>)?)/g, "<w:tblPr>$1<w:bidiVisual/>");
}
function turnSlide(xml: string, rtl: boolean): string {
  const flip = (attrs: string, title: boolean) => {
    const bare = attrs.replace(/\srtl="[^"]*"/g, "");
    const algn = /\salgn="(\w+)"/.exec(bare)?.[1];
    // A title that says no side stands in the middle, where its layout put it.
    const turned = algn === undefined ? (title ? null : "r") : algn === "l" ? "r" : algn === "r" ? "l" : algn;
    return `${bare.replace(/\salgn="\w+"/, "")}${turned ? ` algn="${turned}"` : ""}${rtl ? ' rtl="1"' : ""}`;
  };
  const turn = (part: string, title: boolean) => part.replace(/<a:p>(<a:pPr\b([^>]*?)(\/?)>)?/g, (_, had: string | undefined, attrs = "", shut = "") => (had ? `<a:p><a:pPr${flip(attrs, title)}${shut}>` : `<a:p><a:pPr${flip("", title)}/>`));
  return xml.split(/(<p:sp>[\s\S]*?<\/p:sp>)/).map((part) => turn(part, /<p:ph\b[^>]*type="(?:title|ctrTitle|subTitle)"/.test(part))).join("");
}

/** A table's column is named by its heading's words: where they change, its name and every formula that says it change too. */
function renameColumns(files: Map<string, string>, renamed: ReadonlyMap<string, string>): void {
  const used: [string, string][] = [];
  for (const [name, xml] of files) {
    if (!/^xl\/tables\/table\d+\.xml$/.test(name)) continue;
    files.set(name, xml.replace(/(<tableColumn\b[^>]*?\sname=")([^"]*)(")/g, (all, a: string, old: string, z: string) => {
      const was = unescapeXml(old).replace(/_x000a_/gi, "\n");
      const next = renamed.get(was);
      if (next === undefined) return all;
      used.push([was, next]);
      return `${a}${escapeXml(next).replace(/"/g, "&quot;").replace(/\n/g, "_x000a_")}${z}`;
    }));
  }
  if (used.length === 0) return;
  // In a formula a column stands in brackets: [Price], [@Price], [[#This Row],[Price]].
  const swap = (raw: string) => {
    const formula = unescapeXml(raw);
    const next = used.reduce((f, [was, now]) => f.split(`[${was}]`).join(`[${now}]`).split(`[@${was}]`).join(`[@${now}]`), formula);
    return next === formula ? raw : escapeXml(next);
  };
  for (const [name, xml] of files) {
    if (!/^xl\/(?:worksheets\/|tables\/|workbook\.xml)/.test(name)) continue;
    files.set(name, xml.replace(/(<(?:f|calculatedColumnFormula|totalsRowFormula|definedName)\b[^>]*>)([^<]*)/g, (_, tag: string, formula: string) => tag + swap(formula)));
  }
}

/** Headings of tables that would become the same word keep their own: two columns of one name are a broken file. */
function headingsKept(plan: OfficePlan, translations: readonly (string | null)[]): Set<number> {
  const kept = new Set<number>();
  if (plan.kind !== "xlsx") return kept;
  const pieceOf = new Map(plan.pieces.map((p, i) => [p.text, i]));
  for (const f of plan.files) {
    if (!/^xl\/tables\/table\d+\.xml$/.test(f.name)) continue;
    const names = [...new TextDecoder().decode(f.bytes).matchAll(/<tableColumn\b[^>]*?\sname="([^"]*)"/g)].map((m) => unescapeXml(m[1]).replace(/_x000a_/gi, "\n"));
    const seen = new Map<string, number>();
    for (const n of names) {
      const i = pieceOf.get(n.trim());
      const next = (i === undefined ? n : (translations[i] ?? n)).trim().toLowerCase();
      if (seen.has(next)) { if (i !== undefined) kept.add(i); const other = seen.get(next)!; if (other >= 0) kept.add(other); }
      seen.set(next, i ?? -1);
    }
  }
  return kept;
}

/**
 * The same file in the other language. A piece with no translation keeps its own
 * words and is counted. `mark`: for the page on the screen only, a name beside each
 * piece, so that a press on it can be told (components/translate/office-pages.tsx).
 */
export async function writeOffice(plan: OfficePlan, translations: readonly (string | null | undefined)[], o: { from: string; to: string; mark?: boolean }): Promise<{ bytes: Uint8Array; kept: number }> {
  const d = DIALECT[plan.kind];
  const given = plan.pieces.map((_, i) => (typeof translations[i] === "string" && translations[i]!.trim() ? translations[i]! : null));
  const fixed = headingsKept(plan, given);
  for (const i of fixed) given[i] = null;
  const puts = new Map<string, Put[]>();
  for (const s of plan.segments) {
    const list = puts.get(s.part) ?? [];
    puts.set(s.part, list);
    const t = given[s.piece];
    if (t !== null) list.push(...putsFor(s, t, d));
    if (o.mark) list.push(markOf(plan, s, list.length));
  }
  const rtl = (l: string) => l === "ar";
  const written = new Map<string, string>();
  for (const [name, xml] of plan.xml) {
    let next = fill(xml, puts.get(name) ?? []);
    if (plan.kind === "pptx" && name.startsWith("ppt/slides/")) next = fitBoxes(xml, next);
    if (rtl(o.from) !== rtl(o.to) && plan.kind === "docx") next = turnWord(next, rtl(o.to));
    if (rtl(o.from) !== rtl(o.to) && plan.kind === "pptx" && !name.includes("/charts/")) next = turnSlide(next, rtl(o.to));
    written.set(name, next);
  }
  if (plan.kind === "xlsx") {
    for (const f of plan.files) if (/^xl\/(?:tables\/|workbook\.xml|worksheets\/)/.test(f.name) && !written.has(f.name)) written.set(f.name, new TextDecoder().decode(f.bytes));
    const names = new Map<string, string>();
    plan.pieces.forEach((p, i) => { if (!p.marked && given[i] !== null) names.set(p.text, given[i]!.trim()); });
    renameColumns(written, names);
    const book = written.get("xl/workbook.xml");
    // What a formula says in words was worked out in the old language: it is worked out again when the file is opened.
    if (book) written.set("xl/workbook.xml", book.replace(/<calcPr\b(?![^>]*fullCalcOnLoad)/, '<calcPr fullCalcOnLoad="1"'));
  }
  const files = plan.files.map((f) => (written.has(f.name) ? { name: f.name, bytes: new TextEncoder().encode(written.get(f.name)!) } : f));
  return { bytes: await writeZip(files), kept: given.filter((t) => t === null).length - fixed.size };
}

/** The name of a piece where the page on the screen can find it: a bookmark in Word, an attribute of the words elsewhere. */
function markOf(plan: OfficePlan, s: Segment, n: number): Put {
  const xml = plan.xml.get(s.part)!;
  if (plan.kind === "docx") {
    const at = Math.max(xml.lastIndexOf("<w:r>", s.at), xml.lastIndexOf("<w:r ", s.at));
    return { from: at, to: at, text: `<w:bookmarkStart w:id="${900_000 + n}" w:name="ix_${s.piece}"/><w:bookmarkEnd w:id="${900_000 + n}"/>` };
  }
  const at = s.at + 1 + DIALECT[plan.kind].words.length;
  return { from: at, to: at, text: ` ix="${s.piece}"` };
}
