"use client";

import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { Bold, Columns3, Heading1, Heading2, Image as ImageIcon, Italic, Link2, List, ListOrdered, Rows3, Table2, Trash2, Underline, Undo2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { htmlToBlocks } from "@/lib/pdf/blocks";
import { blocksToHtml, gapsIn } from "@/lib/documents/writer";
import { asStored, caretIn, standing, together } from "@/lib/team/merge";

/** The part of the page a change by words is about: its blocks, as the server counts them, and its heading. */
export type PickedPart = { from: number; to: number; name: string };

/** FOR A PAGE THAT SEVERAL PEOPLE WRITE (components/team/team-write.tsx): what is on it now, other words put in around the person's own, and where they are. */
export type PageHands = {
  read: () => string;
  /** False while a letter is still being composed: asked again in a moment. */
  put: (html: string) => boolean;
  /** Which paragraph the caret is in, or -1. */
  place: () => number;
};

/** A step back is one pause in the typing, not one letter. */
const STEP_MS = 700;
const MOST_STEPS = 60;
const HEADINGS = new Set(["H1", "H2", "H3"]);
/** The name `::highlight()` in globals.css draws. */
const GAP_MARK = "document-gap";

/**
 * THE PAGE THE OWNER APPROVED (docs/design/approved/11-Document.png, «3.
 * DOCUMENT: ΝΕΑ ΟΘΟΝΗ»), behind the switch "document-stage": white, centred,
 * typed on where it stands, with one bar over it.
 *
 * A PRESS PICKS THE PART IT IS IN — a heading and everything under it — and the
 * field then changes that part alone. Which blocks it is, is counted with the
 * function the server reads the document with (htmlToBlocks), element by
 * element, so the two cannot mean different paragraphs.
 *
 * THE ELEMENT OWNS ITS OWN CONTENTS, as every contentEditable must: React draws
 * the frame and this puts the words in once, on `revision`. What is pasted is
 * read into blocks and written back clean, so a page copied from the web brings
 * its words, lists and tables and none of its markup.
 *
 * UNDO IS ITS OWN, because a table or a picture is put in by hand here and the
 * browser's own list does not know about it.
 */
export function DocumentPage({
  html,
  revision,
  title,
  onTitle,
  onChange,
  picked,
  onPick,
  addPicture,
  disabled,
  extra,
  hands,
  pictureAt,
  others = [],
}: {
  html: string;
  /** Changes when `html` is something this page did not type: another document, a change by words, an older version. */
  revision: number;
  title: string;
  onTitle: (title: string) => void;
  onChange: (html: string) => void;
  picked: PickedPart | null;
  onPick: (part: PickedPart | null) => void;
  /** Puts a file in the person's own folder and gives its path back, or null. Without it there is no button for one. */
  addPicture: ((file: File) => Promise<string | null>) | null;
  disabled: boolean;
  /** Drawn at the end of the bar: the saving line and the versions. */
  extra?: ReactNode;
  hands?: Ref<PageHands>;
  /** Where a picture is read from, when it is not the person's own file. */
  pictureAt?: (path: string) => string;
  /** Who else is on the page, by name, and at which paragraph. */
  others?: readonly { name: string; place: number }[];
}) {
  const t = useTranslations("dashboard.documents.page");
  const root = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [marks, setMarks] = useState<Record<string, boolean>>({});
  const [inTable, setInTable] = useState(false);
  const [outline, setOutline] = useState<{ top: number; height: number } | null>(null);
  const [gaps, setGaps] = useState<{ words: string; n: number }[]>([]);
  const [linking, setLinking] = useState<string | null>(null);
  const range = useRef<Range | null>(null);
  /** `after`: the page just before somebody else's words came in, when they have since: the step back is then taken around them. */
  const steps = useRef<{ html: string; caret: number; after?: string }[]>([]);
  const composing = useRef(false);
  const lastStep = useRef(0);
  const [canUndo, setCanUndo] = useState(false);

  // ---- the caret, as a distance from the start, which outlives the words being put back
  const caretAt = useCallback((): number => {
    const s = window.getSelection();
    if (!s || s.rangeCount === 0 || !root.current?.contains(s.anchorNode)) return -1;
    const r = document.createRange();
    r.selectNodeContents(root.current);
    r.setEnd(s.getRangeAt(0).startContainer, s.getRangeAt(0).startOffset);
    return r.toString().length;
  }, []);
  function putCaret(at: number) {
    if (at < 0 || !root.current) return;
    const walk = document.createTreeWalker(root.current, NodeFilter.SHOW_TEXT);
    let left = at;
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const n = node.textContent?.length ?? 0;
      if (left <= n) {
        window.getSelection()?.collapse(node, left);
        return;
      }
      left -= n;
    }
  }

  const top = useCallback((node: Node | null): HTMLElement | null => {
    let at = node instanceof HTMLElement ? node : (node?.parentElement ?? null);
    while (at && at.parentElement !== root.current) at = at.parentElement;
    return at;
  }, []);

  /** The part `el` stands in: back to its heading, on to the next one. */
  const partOf = useCallback((el: HTMLElement): (PickedPart & { first: HTMLElement; last: HTMLElement }) | null => {
    const page = root.current;
    if (!page) return null;
    const all = [...page.children] as HTMLElement[];
    let a = all.indexOf(el);
    if (a < 0) return null;
    let b = a;
    while (a > 0 && !HEADINGS.has(all[a].tagName)) a--;
    while (b + 1 < all.length && !HEADINGS.has(all[b + 1].tagName)) b++;
    const count = (list: HTMLElement[]) => list.reduce((n, e) => n + htmlToBlocks(e.outerHTML).length, 0);
    const from = count(all.slice(0, a));
    const inside = count(all.slice(a, b + 1));
    if (inside === 0) return null;
    return { from, to: from + inside - 1, name: (all[a].textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 60), first: all[a], last: all[b] };
  }, []);

  const measure = useCallback(() => {
    const page = root.current;
    if (!page || !picked) {
      setOutline(null);
      return;
    }
    // The part is found again from its first block, so it is right after the words around it moved.
    let seen = 0;
    for (const el of [...page.children] as HTMLElement[]) {
      const n = htmlToBlocks(el.outerHTML).length;
      if (n > 0 && seen + n > picked.from) {
        const part = partOf(el);
        const box = frame.current?.getBoundingClientRect();
        if (!part || !box) return;
        const a = part.first.getBoundingClientRect();
        const b = part.last.getBoundingClientRect();
        setOutline({ top: a.top - box.top - 10, height: b.bottom - a.top + 20 });
        return;
      }
      seen += n;
    }
    setOutline(null);
  }, [picked, partOf]);

  // Beside which paragraph each of the others is, measured where it stands now.
  const [spots, setSpots] = useState<{ name: string; top: number; height: number }[]>([]), [stamp, setStamp] = useState(0);
  const company = useRef(0);
  company.current = others.length;
  const beside = others.map((o) => `${o.place}:${o.name}`).join("|");
  useLayoutEffect(() => {
    const box = frame.current?.getBoundingClientRect(), all = root.current ? ([...root.current.children] as HTMLElement[]) : [];
    setSpots(!box ? [] : others.flatMap((o) => { const at = all[o.place]?.getBoundingClientRect(); return at ? [{ name: o.name, top: at.top - box.top, height: at.height }] : []; }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `beside` is what of `others` is drawn
  }, [beside, revision, stamp]);

  const readGaps = useCallback(() => {
    const page = root.current;
    if (!page) return;
    const found: { words: string; n: number }[] = [];
    const ranges: Range[] = [];
    const walk = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      for (const gap of gapsIn(node.textContent ?? "")) {
        found.push({ words: gap.words, n: found.length });
        const r = document.createRange();
        r.setStart(node, gap.at);
        r.setEnd(node, gap.at + gap.words.length + 2);
        ranges.push(r);
      }
    }
    setGaps((before) => (before.length === found.length && before.every((g, i) => g.words === found[i].words) ? before : found));
    // Marked without touching the words: a browser that cannot simply does not mark them.
    if (typeof Highlight !== "undefined" && CSS.highlights) CSS.highlights.set(GAP_MARK, new Highlight(...ranges));
  }, []);

  /** What a browser leaves loose at the top of the page is put in paragraphs, and a list out of one. */
  function tidy() {
    const page = root.current;
    if (!page) return;
    // Moving a paragraph's contents out of it throws the caret to the start of the page; the words it was in are still there.
    const s = window.getSelection();
    const held = s && s.rangeCount > 0 && page.contains(s.anchorNode) ? { node: s.anchorNode, at: s.anchorOffset, end: s.focusNode, endAt: s.focusOffset } : null;
    for (const node of [...page.childNodes]) {
      if (node.nodeType === Node.TEXT_NODE) {
        if (!node.textContent?.trim()) { node.remove(); continue; }
        const p = document.createElement("p");
        node.replaceWith(p);
        p.append(node);
      } else if (node instanceof HTMLElement) {
        if (["P", "DIV"].includes(node.tagName) && [...node.children].some((c) => ["UL", "OL", "TABLE", "H1", "H2", "H3", "P", "DIV"].includes(c.tagName))) node.replaceWith(...node.childNodes);
        else if (node.tagName === "DIV") {
          const p = document.createElement("p");
          p.append(...node.childNodes);
          node.replaceWith(p);
        }
      }
    }
    if (page.children.length === 0) page.innerHTML = "<p><br></p>";
    if (held?.node && held.end && page.contains(held.node) && page.contains(held.end) && window.getSelection()?.anchorNode !== held.node) window.getSelection()?.setBaseAndExtent(held.node, held.at, held.end, held.endAt);
  }

  /** Keeps what the page is now, before it changes. */
  function step(force = false) {
    const page = root.current;
    if (!page) return;
    const now = Date.now();
    if (!force && now - lastStep.current < STEP_MS) { lastStep.current = now; return; }
    lastStep.current = now;
    if (steps.current[steps.current.length - 1]?.html === page.innerHTML) return;
    steps.current = [...steps.current.slice(-(MOST_STEPS - 1)), { html: page.innerHTML, caret: caretAt() }];
    setCanUndo(true);
  }

  const dressPictures = useCallback(() => {
    if (pictureAt && root.current) for (const image of root.current.querySelectorAll<HTMLImageElement>("img[data-file]")) { const at = pictureAt(image.dataset.file ?? ""); if (image.getAttribute("src") !== at) image.src = at; }
  }, [pictureAt]);

  const changed = useCallback(() => {
    if (!root.current) return;
    onChange(root.current.innerHTML);
    readGaps();
    measure();
    if (company.current > 0) setStamp((v) => v + 1);
  }, [onChange, readGaps, measure]);

  function undo() {
    const last = steps.current.pop();
    if (!last || !root.current) return;
    if (last.after === undefined) root.current.innerHTML = last.html;
    else root.current.innerHTML = together(last.after, last.html, root.current.innerHTML) || "<p><br></p>";
    dressPictures();
    putCaret(last.caret);
    lastStep.current = 0;
    setCanUndo(steps.current.length > 0);
    changed();
  }

  /**
   * SOMEBODY ELSE'S WORDS, put in where they belong. Only the paragraphs that are not the same are touched, so the
   * caret, what is selected and the keyboard of a phone stay where they are; in a paragraph that both are
   * writing, the caret goes along with the letters it was beside.
   */
  const put = useCallback((next: string): boolean => {
    const page = root.current;
    if (!page || composing.current) return false;
    const was = page.innerHTML, here = window.getSelection(), mine = here && here.rangeCount > 0 && page.contains(here.anchorNode) ? top(here.anchorNode) : null;
    const now = ([...page.children] as HTMLElement[]).map((el) => ({ el, is: asStored(el.outerHTML) })).filter((x) => x.is);
    const made = document.createElement("template");
    made.innerHTML = next;
    const want = ([...made.content.children] as HTMLElement[]).map((el) => ({ el, is: asStored(el.outerHTML) })).filter((x) => x.is);
    const to = standing(now.map((x) => x.is), want.map((x) => x.is));
    if (now.length === want.length && to.every((n) => n >= 0)) return true;
    for (const one of steps.current) one.after ??= was;
    lastStep.current = 0;
    let j = 0, before: HTMLElement | null = null, gone: HTMLElement[] = [];
    const settle = (until: number) => {
      for (; j < until; j++) {
        const fresh = want[j].el, old = gone.shift();
        if (!old) { if (before) before.after(fresh); else page.prepend(fresh); before = fresh; continue; }
        if (old === mine && old.tagName === fresh.tagName) {
          // The paragraph the person is in stays the same paragraph: its words are changed, and the caret is put beside the letters it was beside.
          const words = old.textContent ?? "", r = document.createRange();
          r.selectNodeContents(old);
          r.setEnd(here!.anchorNode!, here!.anchorOffset);
          const at = r.toString().length, loose = at === words.length ? (/\s+$/.exec(words)?.[0] ?? "") : "";
          // Between two words with a space on each side: stored they are one space, and the word that is about to be typed would run into the next.
          const between = at < words.length && /\s$/.test(words.slice(0, at)) && /^\s/.test(words.slice(at));
          old.innerHTML = fresh.innerHTML;
          // The space somebody has just typed is not in what is stored, and the next letter needs it.
          if (loose && !/\s$/.test(old.textContent ?? "")) old.append(document.createTextNode("\u00a0"));
          const walk = document.createTreeWalker(old, NodeFilter.SHOW_TEXT);
          let left = loose ? (old.textContent ?? "").length : caretIn(words, old.textContent ?? "", at), stood = false;
          for (let node = walk.nextNode(); node && !stood; node = walk.nextNode()) { const n = node.textContent?.length ?? 0; if (left <= n) { if (between && !/^\s/.test((node.textContent ?? "").slice(left)) && (left < n || walk.nextNode())) (node as Text).insertData(left, "\u00a0"); here!.collapse(node, left); stood = true; } else left -= n; }
          before = old;
        } else { old.replaceWith(fresh); before = fresh; }
      }
      for (const old of gone) old.remove();
      gone = [];
    };
    now.forEach((x, i) => { if (to[i] < 0) { gone.push(x.el); return; } settle(to[i]); j = to[i] + 1; before = x.el; });
    settle(want.length);
    if (page.children.length === 0) page.innerHTML = "<p><br></p>";
    dressPictures();
    readGaps();
    measure();
    setStamp((v) => v + 1);
    return true;
  }, [top, dressPictures, readGaps, measure]);
  useImperativeHandle(hands, () => ({
    read: () => root.current?.innerHTML ?? "",
    put,
    place: () => { const at = range.current && root.current?.contains(range.current.startContainer) ? top(range.current.startContainer) : null; return at ? [...root.current!.children].indexOf(at) : -1; },
  }), [put, top]);

  useLayoutEffect(() => {
    if (!root.current) return;
    root.current.innerHTML = html || "<p><br></p>";
    dressPictures();
    steps.current = [];
    lastStep.current = 0;
    setCanUndo(false);
    readGaps();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `html` is read when the revision changes, not as it is typed
  }, [revision]);
  useLayoutEffect(measure, [measure, revision]);
  useEffect(() => {
    window.addEventListener("resize", measure);
    const seen = new ResizeObserver(measure);
    if (root.current) seen.observe(root.current);
    return () => {
      window.removeEventListener("resize", measure);
      seen.disconnect();
    };
  }, [measure]);
  useEffect(() => () => { if (typeof CSS !== "undefined") CSS.highlights?.delete(GAP_MARK); }, []);

  // What the bar shows pressed, and which part is picked, follow the caret.
  useEffect(() => {
    const look = () => {
      const s = window.getSelection();
      if (!s || s.rangeCount === 0 || !root.current?.contains(s.anchorNode)) return;
      range.current = s.getRangeAt(0).cloneRange();
      const el = top(s.anchorNode);
      const node = s.anchorNode instanceof Element ? s.anchorNode : s.anchorNode?.parentElement;
      setInTable(Boolean(node?.closest("td, th")));
      setMarks({ bold: document.queryCommandState("bold"), italic: document.queryCommandState("italic"), underline: document.queryCommandState("underline"), ul: Boolean(node?.closest("ul")), ol: Boolean(node?.closest("ol")), h1: el?.tagName === "H1", h2: el?.tagName === "H2" });
    };
    document.addEventListener("selectionchange", look);
    return () => document.removeEventListener("selectionchange", look);
  }, [top]);

  // The browser's own events: React's stand-in for this one is silent on a deletion.
  const keep = useRef({ step, undo });
  keep.current = { step, undo };
  useEffect(() => {
    const page = root.current;
    if (!page) return;
    const before = (e: InputEvent) => {
      if (e.inputType === "historyUndo" || e.inputType === "historyRedo") {
        e.preventDefault();
        if (e.inputType === "historyUndo") keep.current.undo();
        return;
      }
      keep.current.step();
    };
    page.addEventListener("beforeinput", before);
    return () => page.removeEventListener("beforeinput", before);
  }, []);

  function pick(target: EventTarget | null) {
    const el = target instanceof Node ? top(target) : null;
    const part = el && partOf(el);
    if (part) onPick({ from: part.from, to: part.to, name: part.name });
  }

  function back() {
    root.current?.focus();
    const s = window.getSelection();
    if (range.current && s && root.current?.contains(range.current.startContainer)) {
      s.removeAllRanges();
      s.addRange(range.current);
    }
  }

  function run(command: string, value?: string) {
    step(true);
    back();
    // Chromium leaves the caret before the first letter of a paragraph it has just made a list of.
    const s = window.getSelection();
    const at = s?.isCollapsed && s.anchorNode?.nodeType === Node.TEXT_NODE ? caretAt() : -1;
    document.execCommand("styleWithCSS", false, "false");
    document.execCommand(command, false, value);
    tidy();
    if (at >= 0) putCaret(at);
    changed();
  }

  /** Puts `node` in after the paragraph the caret is in, with room to type under it. */
  function putIn(node: HTMLElement, caret: HTMLElement) {
    const page = root.current;
    if (!page) return;
    step(true);
    const at = (range.current && top(range.current.startContainer)) || (page.lastElementChild as HTMLElement | null);
    if (at && at.isConnected) at.after(node);
    else page.append(node);
    if (!node.nextElementSibling) {
      const p = document.createElement("p");
      p.innerHTML = "<br>";
      node.after(p);
    }
    if (at && at.tagName === "P" && !at.textContent?.trim() && !at.querySelector("img")) at.remove();
    page.focus();
    window.getSelection()?.collapse(caret, 0);
    changed();
  }

  function putTable() {
    const table = document.createElement("table");
    table.innerHTML = `<tbody><tr>${`<th>${t("column")}</th>`.repeat(3)}</tr>${`<tr>${"<td><br></td>".repeat(3)}</tr>`.repeat(2)}</tbody>`;
    putIn(table, table.querySelector("th")!);
  }

  function inside(): { cell: HTMLTableCellElement; row: HTMLTableRowElement; table: HTMLTableElement } | null {
    const node = range.current?.startContainer;
    const cell = (node instanceof Element ? node : node?.parentElement)?.closest<HTMLTableCellElement>("td, th");
    const row = cell?.closest("tr");
    const table = cell?.closest("table");
    return cell && row && table && root.current?.contains(table) ? { cell, row, table } : null;
  }
  function grid(what: "row" | "column" | "dropRow" | "dropColumn" | "dropTable") {
    const at = inside();
    if (!at) return;
    step(true);
    const { cell, row, table } = at;
    const n = cell.cellIndex;
    if (what === "row") {
      const next = document.createElement("tr");
      next.innerHTML = "<td><br></td>".repeat(row.cells.length);
      row.after(next);
      window.getSelection()?.collapse(next.cells[Math.min(n, next.cells.length - 1)], 0);
    } else if (what === "column") {
      for (const r of [...table.rows]) {
        const c = document.createElement(r.cells[n]?.tagName === "TH" ? "th" : "td");
        c.innerHTML = "<br>";
        (r.cells[n] ?? r.lastElementChild)?.after(c);
      }
      window.getSelection()?.collapse(row.cells[n + 1] ?? cell, 0);
    } else if ((what === "dropRow" && table.rows.length > 1) || (what === "dropColumn" && row.cells.length > 1)) {
      // The caret goes to the cell that takes its place, so the next press works on the same table.
      const r = row.rowIndex;
      if (what === "dropRow") row.remove();
      else for (const each of [...table.rows]) each.cells[n]?.remove();
      const left = table.rows[Math.min(r, table.rows.length - 1)];
      window.getSelection()?.collapse(left.cells[Math.min(n, left.cells.length - 1)], 0);
    } else {
      const next = (table.nextElementSibling ?? table.previousElementSibling) as HTMLElement | null;
      table.remove();
      tidy();
      if (next?.isConnected) window.getSelection()?.collapse(next, 0);
      setInTable(false);
    }
    changed();
  }

  async function takePicture(list: FileList | null) {
    const chosen = list?.[0];
    if (!chosen) return;
    const path = addPicture && (await addPicture(chosen));
    if (!path) return;
    const image = document.createElement("img");
    image.dataset.file = path;
    image.src = `/api/documents/image?path=${encodeURIComponent(path)}`;
    image.alt = chosen.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 120);
    image.addEventListener("load", measure);
    putIn(image, image);
  }

  function link(address: string) {
    setLinking(null);
    const url = address.trim();
    if (!url) return run("unlink");
    const full = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    step(true);
    back();
    const s = window.getSelection();
    if (s?.isCollapsed) document.execCommand("insertHTML", false, `<a href="${full.replace(/"/g, "%22")}">${full.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</a>`);
    else document.execCommand("createLink", false, full);
    changed();
  }

  function goToGap(n: number) {
    const page = root.current;
    if (!page) return;
    const walk = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
    let seen = 0;
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      for (const gap of gapsIn(node.textContent ?? "")) {
        if (seen++ !== n) continue;
        page.focus({ preventScroll: true });
        const r = document.createRange();
        r.setStart(node, gap.at);
        r.setEnd(node, gap.at + gap.words.length + 2);
        const s = window.getSelection();
        s?.removeAllRanges();
        s?.addRange(r);
        node.parentElement?.scrollIntoView({ block: "center" });
        pick(node);
        return;
      }
    }
  }

  const button = "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-item text-foreground transition-colors duration-150 hover:bg-panel-hover aria-pressed:bg-tag disabled:opacity-40 lg:h-9 lg:w-9";
  const press = (label: string, id: string, icon: ReactNode, act: () => void, on?: boolean, off = false) => (
    <button key={id} type="button" disabled={disabled || off} aria-label={label} title={label} aria-pressed={on} data-testid={`doc-${id}`} onMouseDown={(e) => e.preventDefault()} onClick={act} className={button}>
      {icon}
    </button>
  );
  const line = <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-border" />;
  const icon = "h-4 w-4";

  return (
    <div className="mx-auto flex w-full max-w-[740px] flex-1 flex-col gap-4" data-testid="document-stage">
      <div className="sticky top-0 z-20 mx-auto flex max-w-full flex-col items-center gap-2">
        <div role="toolbar" aria-label={t("tools")} data-testid="doc-tools" className="flex max-w-full items-center overflow-x-auto rounded-card border border-border bg-panel p-1">
          {press(t("bold"), "bold", <Bold className={icon} aria-hidden="true" />, () => run("bold"), marks.bold)}
          {press(t("italic"), "italic", <Italic className={icon} aria-hidden="true" />, () => run("italic"), marks.italic)}
          {press(t("underline"), "underline", <Underline className={icon} aria-hidden="true" />, () => run("underline"), marks.underline)}
          {line}
          {press(t("heading1"), "h1", <Heading1 className={icon} aria-hidden="true" />, () => run("formatBlock", marks.h1 ? "<p>" : "<h1>"), marks.h1)}
          {press(t("heading2"), "h2", <Heading2 className={icon} aria-hidden="true" />, () => run("formatBlock", marks.h2 ? "<p>" : "<h2>"), marks.h2)}
          {line}
          {press(t("list"), "list", <List className={icon} aria-hidden="true" />, () => run("insertUnorderedList"), marks.ul)}
          {press(t("numbers"), "numbers", <ListOrdered className={icon} aria-hidden="true" />, () => run("insertOrderedList"), marks.ol)}
          {press(t("table"), "table", <Table2 className={icon} aria-hidden="true" />, putTable, undefined, inTable)}
          {addPicture && press(t("picture"), "picture", <ImageIcon className={icon} aria-hidden="true" />, () => file.current?.click())}
          {press(t("link"), "link", <Link2 className={icon} aria-hidden="true" />, () => setLinking((v) => (v === null ? "" : null)), linking !== null)}
          {line}
          {press(t("undo"), "undo", <Undo2 className={`${icon} rtl:-scale-x-100`} aria-hidden="true" />, undo, undefined, !canUndo)}
        </div>
        <input ref={file} type="file" accept="image/jpeg,image/png" hidden data-testid="doc-picture-file" onChange={(e) => { void takePicture(e.target.files); e.target.value = ""; }} />
        {inTable && (
          <div role="toolbar" aria-label={t("tableTools")} data-testid="doc-table-tools" className="flex max-w-full items-center overflow-x-auto rounded-card border border-border bg-panel p-1 text-xs">
            {(
              [
                ["row", t("addRow"), <Rows3 key="i" className={icon} aria-hidden="true" />],
                ["column", t("addColumn"), <Columns3 key="i" className={icon} aria-hidden="true" />],
                ["dropRow", t("dropRow"), <Trash2 key="i" className={icon} aria-hidden="true" />],
                ["dropColumn", t("dropColumn"), <Trash2 key="i" className={icon} aria-hidden="true" />],
                ["dropTable", t("dropTable"), <Trash2 key="i" className={icon} aria-hidden="true" />],
              ] as const
            ).map(([what, label, i]) => (
              <button key={what} type="button" disabled={disabled} data-testid={`doc-${what}`} onMouseDown={(e) => e.preventDefault()} onClick={() => grid(what)} className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-item px-2.5 text-foreground hover:bg-panel-hover lg:min-h-9">
                {i}
                {label}
              </button>
            ))}
          </div>
        )}
        {linking !== null && (
          <form
            onSubmit={(e) => { e.preventDefault(); link(linking); }}
            className="flex w-full max-w-sm items-center gap-2 rounded-card border border-border bg-panel p-1.5"
          >
            <input autoFocus value={linking} onChange={(e) => setLinking(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setLinking(null)} inputMode="url" placeholder="https://" aria-label={t("linkAddress")} data-testid="doc-link-address" className="min-h-[44px] min-w-0 flex-1 bg-transparent px-2 text-sm text-foreground outline-none lg:min-h-9" />
            <button type="submit" data-testid="doc-link-put" className="min-h-[44px] rounded-item border border-border px-3 text-sm text-foreground hover:bg-panel-hover lg:min-h-9">{t("putLink")}</button>
          </form>
        )}
      </div>

      {extra}

      {gaps.length > 0 && (
        <div data-testid="doc-gaps" className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <span>{t("gaps", { count: gaps.length })}</span>
          {gaps.slice(0, 12).map((gap) => (
            <button key={`${gap.n}${gap.words}`} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => goToGap(gap.n)} data-testid="doc-gap" className="inline-flex min-h-[44px] items-center rounded-item border border-dashed border-muted px-2.5 text-foreground hover:bg-panel-hover lg:min-h-8">
              {gap.words}
            </button>
          ))}
        </div>
      )}

      <div className="doc-paper" data-testid="doc-page">
        <input
          value={title}
          disabled={disabled}
          onChange={(e) => onTitle(e.target.value.slice(0, 200))}
          aria-label={t("title")}
          placeholder={t("title")}
          data-testid="doc-title"
          className="mb-4 w-full bg-transparent text-3xl font-bold leading-tight tracking-tight text-button-ink outline-none placeholder:text-button-ink/70"
        />
        <div ref={frame} className="relative">
          {spots.map((o) => (
            <div key={o.name} aria-hidden="true" data-testid="doc-other" className="pointer-events-none absolute -start-3 border-s-2 border-button-ink/60 sm:-start-4" style={{ top: o.top, height: o.height }}>
              <span dir="auto" className="absolute -top-5 start-0 max-w-40 truncate rounded-full bg-button-ink/80 px-2 py-0.5 text-[11px] font-semibold leading-snug text-paper">{o.name}</span>
            </div>
          ))}
          {outline && (
            <div aria-hidden="true" data-testid="doc-part" className="pointer-events-none absolute -inset-x-3 rounded-card bg-button-ink/5 ring-2 ring-button-ink sm:-inset-x-4" style={{ top: outline.top, height: outline.height }}>
              <span className="absolute -top-3 end-3 rounded-full bg-button-ink px-2 py-0.5 text-[11px] font-semibold leading-snug text-paper">{t("selected")}</span>
            </div>
          )}
          <div
            ref={root}
            contentEditable={!disabled}
            suppressContentEditableWarning
            role="textbox"
            aria-multiline="true"
            aria-label={t("words")}
            data-testid="doc-words"
            className="doc-words relative min-h-[40vh] outline-none"
            onFocus={() => document.execCommand("defaultParagraphSeparator", false, "p")}
            onCompositionStart={() => { composing.current = true; }}
            onCompositionEnd={() => { composing.current = false; }}
            onClick={(e) => pick(e.target)}
            onInput={() => {
              // Everything deleted leaves nothing to type in.
              if (root.current && root.current.children.length === 0) tidy();
              changed();
            }}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "z") {
                e.preventDefault();
                undo();
              }
              if (e.key === "Tab" && inTable) {
                const at = inside();
                const cells = at ? [...at.table.querySelectorAll<HTMLElement>("td, th")] : [];
                const next = at ? cells[cells.indexOf(at.cell) + (e.shiftKey ? -1 : 1)] : undefined;
                if (at) e.preventDefault();
                if (next) window.getSelection()?.selectAllChildren(next);
                else if (at && !e.shiftKey) grid("row");
              }
            }}
            onPaste={(e) => {
              e.preventDefault();
              step(true);
              const rich = e.clipboardData.getData("text/html");
              const plain = e.clipboardData.getData("text/plain");
              const blocks = rich ? htmlToBlocks(rich.replace(/<(style|script|head|title)[\s\S]*?<\/\1>/gi, "").replace(/<!--[\s\S]*?-->/g, "")) : [];
              // One line goes in where the caret is; more than one brings its paragraphs, lists and tables.
              if (blocks.length > 1 || blocks[0]?.kind === "table") document.execCommand("insertHTML", false, blocksToHtml(blocks));
              else if (/\n/.test(plain.trim())) document.execCommand("insertHTML", false, blocksToHtml(plain.split(/\n+/).filter((l) => l.trim()).map((l) => ({ kind: "paragraph" as const, runs: [{ text: l.trim() }] }))));
              else document.execCommand("insertText", false, plain);
              tidy();
              changed();
            }}
            onDrop={(e) => {
              // A file dropped on the page is a picture for it; words dragged about inside it stay the browser's.
              if (e.dataTransfer.files.length === 0) return;
              e.preventDefault();
              void takePicture(e.dataTransfer.files);
            }}
          />
        </div>
      </div>
    </div>
  );
}
