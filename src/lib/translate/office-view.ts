/**
 * A SLIDE AND A SHEET AS THE SCREEN DRAWS THEM, read from the file itself in the
 * browser (docs/design/approved/06-Translate.png: original and translation side by
 * side). It is a likeness: where the boxes, words, pictures and fills stand. The
 * file that is downloaded is the real one (src/lib/translate/office.ts).
 *
 * `ix` is the piece of each stretch of words, written by writeOffice's `mark`.
 */
import { readZip, type ZipFile } from "@/lib/zip/web-zip";

export type Bit = { text: string; piece: number | null; bold: boolean; italic: boolean; color: string | null; size: number | null };
export type Shape = { x: number; y: number; w: number; h: number; fill: string | null; line: string | null; anchor: "t" | "ctr" | "b"; image: string | null; paras: { align: "l" | "ctr" | "r"; bullet: boolean; level: number; bits: Bit[] }[] };
export type SlideView = { width: number; height: number; background: string | null; shapes: Shape[] };
export type CellView = { text: string; piece: number | null; bold: boolean; number: boolean };
export type SheetView = { name: string; rows: CellView[][]; cut: boolean };

const MAX_ROWS = 200;
const MAX_COLUMNS = 26;

const parse = (bytes: Uint8Array | undefined) => (bytes ? new DOMParser().parseFromString(new TextDecoder().decode(bytes), "application/xml") : null);
const all = (node: Element | Document | null | undefined, name: string) => (node ? Array.from(node.getElementsByTagName(name)) : []);
const first = (node: Element | Document | null | undefined, name: string) => node?.getElementsByTagName(name)[0] ?? null;
const child = (node: Element | null | undefined, name: string) => (node ? (Array.from(node.children).find((c) => c.tagName === name) ?? null) : null);
const num = (node: Element | null | undefined, name: string, otherwise = 0) => { const v = node?.getAttribute(name); return v === null || v === undefined ? otherwise : Number(v) || 0; };

function relations(files: Map<string, Uint8Array>, part: string): Map<string, string> {
  const at = part.lastIndexOf("/");
  const doc = parse(files.get(`${part.slice(0, at)}/_rels/${part.slice(at + 1)}.rels`));
  const base = part.slice(0, at).split("/");
  return new Map(all(doc, "Relationship").map((r) => {
    const target = r.getAttribute("Target") ?? "";
    if (target.startsWith("/")) return [r.getAttribute("Id") ?? "", target.slice(1)];
    const path = [...base];
    for (const p of target.split("/")) { if (p === "..") path.pop(); else if (p !== ".") path.push(p); }
    return [r.getAttribute("Id") ?? "", path.join("/")];
  }));
}

const mapOf = (files: readonly ZipFile[]) => new Map(files.map((f) => [f.name, f.bytes]));
const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp" };

/** `urls` are blob addresses of the pictures: whoever draws them lets them go. */
export async function slidesOf(bytes: Uint8Array): Promise<{ slides: SlideView[]; urls: string[] }> {
  const files = mapOf(await readZip(bytes));
  const urls: string[] = [];
  const pictures = new Map<string, string>();
  const picture = (part: string | undefined) => {
    if (!part) return null;
    const type = TYPES[part.split(".").pop()?.toLowerCase() ?? ""];
    const data = files.get(part);
    if (!type || !data) return null;
    if (!pictures.has(part)) { const url = URL.createObjectURL(new Blob([data as BlobPart], { type })); pictures.set(part, url); urls.push(url); }
    return pictures.get(part)!;
  };
  const deck = parse(files.get("ppt/presentation.xml"));
  const size = first(deck, "p:sldSz");
  const width = num(size, "cx", 12_192_000);
  const height = num(size, "cy", 6_858_000);
  const theme = new Map(Array.from(first(parse(files.get("ppt/theme/theme1.xml")), "a:clrScheme")?.children ?? []).map((c) => [c.tagName.slice(2), first(c, "a:srgbClr")?.getAttribute("val") ?? first(c, "a:sysClr")?.getAttribute("lastClr") ?? "000000"]));
  const NAMES: Record<string, string> = { tx1: "dk1", bg1: "lt1", tx2: "dk2", bg2: "lt2" };
  const color = (node: Element | null): string | null => {
    const fill = child(node, "a:solidFill");
    const rgb = first(fill, "a:srgbClr")?.getAttribute("val");
    if (rgb && /^[0-9a-f]{6}$/i.test(rgb)) return `#${rgb}`;
    const scheme = first(fill, "a:schemeClr")?.getAttribute("val");
    const named = scheme ? theme.get(NAMES[scheme] ?? scheme) : undefined;
    return named && /^[0-9a-f]{6}$/i.test(named) ? `#${named}` : null;
  };
  const links = relations(files, "ppt/presentation.xml");
  const order = all(deck, "p:sldId").map((s) => links.get(s.getAttribute("r:id") ?? "")).filter((p): p is string => Boolean(p));
  const slides = order.map((part): SlideView => {
    const doc = parse(files.get(part));
    const rels = relations(files, part);
    const layoutPart = [...rels.values()].find((v) => v.includes("slideLayouts/"));
    const layout = parse(layoutPart ? files.get(layoutPart) : undefined);
    const masterPart = layoutPart ? [...relations(files, layoutPart).values()].find((v) => v.includes("slideMasters/")) : undefined;
    const master = parse(masterPart ? files.get(masterPart) : undefined);
    /** A box that says no place of its own stands where the layout, or the master, put it. */
    const from = (ph: Element | null, source: Document | null) => (ph ? all(source, "p:sp").find((s) => { const o = first(s, "p:ph"); return o && ((ph.getAttribute("idx") && o.getAttribute("idx") === ph.getAttribute("idx")) || (o.getAttribute("type") ?? "body") === (ph.getAttribute("type") ?? "body").replace("ctrTitle", "title").replace("subTitle", "body") || o.getAttribute("type") === ph.getAttribute("type")); }) : undefined) ?? null;
    const shapes: Shape[] = [];
    const paras = (body: Element | null, size: number | null, title: boolean): Shape["paras"] =>
      (body ? Array.from(body.children).filter((c) => c.tagName === "a:p") : []).map((p) => {
        const props = child(p, "a:pPr");
        const align = (props?.getAttribute("algn") ?? (title ? "ctr" : "l")) as "l" | "ctr" | "r";
        return {
          align: align === "ctr" || align === "r" ? align : "l",
          bullet: !title && size !== null && !first(props, "a:buNone") && p.getElementsByTagName("a:t").length > 0,
          level: num(props, "lvl"),
          bits: Array.from(p.children).flatMap((r): Bit[] => {
            if (r.tagName === "a:br") return [{ text: "\n", piece: null, bold: false, italic: false, color: null, size: null }];
            const t = child(r, "a:t");
            if (!t) return [];
            const look = child(r, "a:rPr");
            const ix = t.getAttribute("ix");
            return [{ text: t.textContent ?? "", piece: ix === null ? null : Number(ix), bold: look?.getAttribute("b") === "1", italic: look?.getAttribute("i") === "1", color: color(look), size: look?.getAttribute("sz") ? num(look, "sz") / 100 : size }];
          }),
        };
      });
    const walk = (tree: Element | null, dx: number, dy: number, kx: number, ky: number) => {
      for (const s of Array.from(tree?.children ?? [])) {
        if (s.tagName === "p:grpSp") {
          const m = child(child(s, "p:grpSpPr"), "a:xfrm");
          const off = child(m, "a:off"), ext = child(m, "a:ext"), cOff = child(m, "a:chOff"), cExt = child(m, "a:chExt");
          const sx = num(cExt, "cx") > 0 ? num(ext, "cx") / num(cExt, "cx") : 1;
          const sy = num(cExt, "cy") > 0 ? num(ext, "cy") / num(cExt, "cy") : 1;
          walk(s, dx + (num(off, "x") - num(cOff, "x") * sx) * kx, dy + (num(off, "y") - num(cOff, "y") * sy) * ky, kx * sx, ky * sy);
          continue;
        }
        if (!["p:sp", "p:pic", "p:graphicFrame", "p:cxnSp"].includes(s.tagName)) continue;
        const ph = first(s, "p:ph");
        const source = [s, from(ph, layout), from(ph, master)].find((q) => q && (first(q, "a:xfrm") ?? first(q, "p:xfrm"))) ?? null;
        const m = source ? (first(source, "a:xfrm") ?? first(source, "p:xfrm")) : null;
        if (!m) continue;
        const off = child(m, "a:off"), ext = child(m, "a:ext");
        const box = { x: dx + num(off, "x") * kx, y: dy + num(off, "y") * ky, w: num(ext, "cx") * kx, h: num(ext, "cy") * ky };
        if (s.tagName === "p:graphicFrame") {
          const table = first(s, "a:tbl");
          const columns = all(table, "a:gridCol").map((c) => num(c, "w"));
          let y = box.y;
          for (const row of all(table, "a:tr")) {
            let x = box.x;
            const h = num(row, "h") * ky;
            Array.from(row.children).filter((c) => c.tagName === "a:tc").forEach((cell, i) => {
              const w = (columns[i] ?? 0) * kx;
              shapes.push({ x, y, w, h, fill: color(child(cell, "a:tcPr")), line: "#c9ced8", anchor: "ctr", image: null, paras: paras(child(cell, "a:txBody"), 14, false).map((p) => ({ ...p, bullet: false })) });
              x += w;
            });
            y += h;
          }
          continue;
        }
        const type = ph?.getAttribute("type") ?? "";
        const title = /title/i.test(type);
        const props = child(s, "p:spPr");
        const body = child(s, "p:txBody");
        const scale = num(first(body, "a:normAutofit"), "fontScale", 100_000) / 100_000;
        const words = paras(body, title ? 40 : ph ? 24 : 18, title).map((p) => ({ ...p, bullet: p.bullet && Boolean(ph) && !/subTitle/.test(type), bits: p.bits.map((b) => ({ ...b, size: b.size === null ? null : b.size * scale })) }));
        const image = s.tagName === "p:pic" ? picture(rels.get(first(s, "a:blip")?.getAttribute("r:embed") ?? "")) : null;
        const line = child(child(props, "a:ln"), "a:solidFill") ? color(child(props, "a:ln")) : null;
        if (image || words.some((p) => p.bits.length > 0) || color(props) || line) shapes.push({ ...box, fill: color(props), line, anchor: (child(body, "a:bodyPr")?.getAttribute("anchor") ?? (title ? "ctr" : "t")) as Shape["anchor"], image, paras: words });
      }
    };
    walk(first(doc, "p:spTree"), 0, 0, 1, 1);
    const background = color(first(doc, "p:bgPr")) ?? color(first(layout, "p:bgPr")) ?? color(first(master, "p:bgPr"));
    return { width, height, background, shapes };
  });
  return { slides, urls };
}

/** Every sheet as rows of words and numbers, its first two hundred rows. */
export async function sheetsOf(bytes: Uint8Array): Promise<SheetView[]> {
  const files = mapOf(await readZip(bytes));
  const shared = all(parse(files.get("xl/sharedStrings.xml")), "si").map((si) => {
    const ts = all(si, "t").filter((t) => t.parentElement?.tagName !== "rPh");
    const ix = ts.map((t) => t.getAttribute("ix")).find((v) => v !== null);
    return { text: ts.map((t) => t.textContent ?? "").join(""), piece: ix === undefined || ix === null ? null : Number(ix) };
  });
  const styles = parse(files.get("xl/styles.xml"));
  const bolds = all(first(styles, "fonts"), "font").map((f) => child(f, "b") !== null);
  const looks = Array.from(first(styles, "cellXfs")?.children ?? []).map((x) => bolds[num(x, "fontId")] ?? false);
  const book = parse(files.get("xl/workbook.xml"));
  const links = relations(files, "xl/workbook.xml");
  return all(book, "sheet").flatMap((s): SheetView[] => {
    const doc = parse(files.get(links.get(s.getAttribute("r:id") ?? "") ?? ""));
    if (!doc) return [];
    const rows: CellView[][] = [];
    let cut = false;
    for (const row of all(doc, "row")) {
      const at = num(row, "r", rows.length + 1) - 1;
      if (at >= MAX_ROWS) { cut = true; break; }
      const cells: CellView[] = [];
      for (const c of Array.from(row.children)) {
        const letters = /^[A-Z]+/.exec(c.getAttribute("r") ?? "")?.[0] ?? "";
        const column = letters ? [...letters].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1 : cells.length;
        if (column >= MAX_COLUMNS) { cut = true; continue; }
        while (cells.length < column) cells.push({ text: "", piece: null, bold: false, number: false });
        const type = c.getAttribute("t");
        const value = child(c, "v")?.textContent ?? "";
        const bold = looks[num(c, "s")] ?? false;
        if (type === "s") cells[column] = { ...(shared[Number(value)] ?? { text: "", piece: null }), bold, number: false };
        else if (type === "inlineStr") { const t = first(c, "t"); const ix = t?.getAttribute("ix"); cells[column] = { text: child(c, "is")?.textContent ?? "", piece: ix ? Number(ix) : null, bold, number: false }; }
        else {
          const formula = child(c, "f");
          cells[column] = { text: value !== "" ? value : formula ? `=${formula.textContent ?? ""}` : "", piece: null, bold, number: type !== "str" && type !== "b" && type !== "e" };
        }
      }
      while (rows.length < at) rows.push([]);
      rows[at] = cells;
    }
    return [{ name: s.getAttribute("name") ?? "", rows, cut }];
  });
}
