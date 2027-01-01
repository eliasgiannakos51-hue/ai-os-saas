/*
 * A DECK BY HAND, ITS COLOURS AND WHERE THINGS STAND ON A SLIDE
 * (src/lib/presentations/by-hand.ts, themes.ts and layout.ts).
 *
 * Run: node scripts/tests/slides-stage.test.mjs
 *
 * The contrast is measured by WCAG's own formula, written here and not taken
 * from the app; the layout is asked whether its boxes stay on the slide and
 * off each other. What the screen does with them is
 * scripts/tests/slides-stage.prodtest.mjs.
 */
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const H = await loadTs("src/lib/presentations/by-hand.ts");
const { THEME_COLOURS, DECK_THEMES, isDeckTheme } = await loadTs("src/lib/presentations/themes.ts");
const L = await loadTs("src/lib/presentations/layout.ts");
const { ok, end } = tally();

const slide = (title, more = {}) => ({ layout: "bullets", title, bullets: [`${title}: ένα`, `${title}: δύο`], notes: "", imageQuery: null, image: null, ...more });
const deck = { version: 1, title: "Παρουσίαση", locale: "el", imageSource: "none", slides: [slide("Α", { layout: "title" }), slide("Β"), slide("Γ"), slide("Δ")] };
const names = (d) => d.slides.map((s) => s.title).join("");

console.log("\n== by hand ==");
ok("one slide moves and the others keep their order", names(H.moveSlide(deck, 3, 1)) === "ΑΔΒΓ" && names(H.moveSlide(deck, 0, 2)) === "ΒΓΑΔ");
ok("a move to nowhere changes nothing", H.moveSlide(deck, 1, 9) === deck && H.moveSlide(deck, 2, 2) === deck);
let same = true;
for (let at = 0; at < 4; at++) for (let from = 0; from < 4; from++) for (let to = 0; to < 4; to++) if (H.moveSlide(deck, from, to).slides[H.indexAfterMove(at, from, to)] !== deck.slides[at]) same = false;
ok("whatever moves where, the slide that was open stays open (all 64 cases)", same);
ok("a new one stands after the open one, a copy after its original", names(H.addSlide(deck, 1, "Ν")) === "ΑΒΝΓΔ" && names(H.copySlide(deck, 1)) === "ΑΒΒΓΔ");
let full = deck;
for (let i = 0; i < 60; i++) full = H.addSlide(full, 0, "Χ");
ok("a full deck takes no more, and says so", !H.canAdd(full) && H.addSlide(full, 0, "Χ") === full && full.slides.length < 60);
ok("the last slide cannot be taken out", H.removeSlide({ ...deck, slides: [deck.slides[0]] }, 0).slides.length === 1 && names(H.removeSlide(deck, 1)) === "ΑΓΔ");
ok("words typed are held to one line; a slide left with none keeps the ones it had", H.writeOn(deck, 1, { title: "  Νέος\n τίτλος " }).slides[1].title === "Νέος τίτλος" && H.writeOn(deck, 1, { title: "", bullets: [] }) === deck);

console.log("\n== what may be saved ==");
const mine = { ...deck, slides: [slide("Α", { image: { kind: "own", path: "someone/a.jpg" } }), slide("Β", { image: { kind: "own", path: "me/b.jpg" } })], locale: "en", imageSource: "unsplash" };
const taken = H.acceptByHand(deck, mine, "me");
ok("somebody else's photo is taken off, one's own stays", taken.ok && !taken.deck.slides[0].image && taken.deck.slides[1].image?.path === "me/b.jpg", taken);
ok("the language and the source of the pictures are the stored ones", taken.ok && taken.deck.locale === "el" && taken.deck.imageSource === "none");
ok("a deck that would lose a slide on the way is refused, and so is no deck", H.acceptByHand(deck, { ...deck, slides: [...deck.slides, { title: "", bullets: [] }] }, "me").reason === "lost_slides" && H.acceptByHand(deck, { slides: "x" }, "me").ok === false);
ok("switch on: every deck has colours; off: none, as it always was", H.dressed(deck, true).theme === "plain" && !("theme" in H.dressed({ ...deck, theme: "sea" }, false)));

console.log("\n== the colours can be read ==");
const light = (hex) => { const c = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
ok("the formula is the real one: black on white is 21", Math.abs(contrast("000000", "FFFFFF") - 21) < 0.01);
for (const name of DECK_THEMES) {
  const c = THEME_COLOURS[name];
  const low = ["ink", "body", "muted"].map((k) => [k, contrast(c[k], c.ground)]).filter(([, v]) => v < 4.5);
  ok(`${name}: headings, text and small print against the ground, 4.5 or more`, low.length === 0, low);
  ok(`${name}: the tallest bar is told from the others`, contrast(c.accent, c.tint) >= 1.5 && new Set(c.slices).size === c.slices.length, contrast(c.accent, c.tint));
}
ok("a name that is no theme is not one", isDeckTheme("sea") && !isDeckTheme("pink") && !isDeckTheme(null));

console.log("\n== where things stand ==");
const long = "Μια πρόταση που πιάνει αρκετό χώρο επάνω στη διαφάνεια και συνεχίζει ακόμα λίγο";
const shapes = {
  title: slide("Ανοίγουμε δεύτερο κατάστημα", { layout: "title", bullets: [long] }),
  bullets: slide(long, { bullets: [long, long, long, long, long, long] }),
  section: slide("Το σχέδιο", { layout: "section", bullets: [] }),
  chart: slide("Πωλήσεις", { layout: "chart", bullets: [long, long], chart: { type: "bar", points: [{ label: "α", value: 3 }, { label: "β", value: 9 }], unit: "€" } }),
};
const clash = [];
const outside = [];
for (const [name, s] of Object.entries(shapes)) for (const hasImage of [false, true]) for (const rtl of [false, true]) {
  const boxes = L.layoutSlide({ ...deck, theme: "warm", slides: [deck.slides[0], s] }, name === "title" ? 1 : 1, { rtl, hasImage });
  const key = `${name}${hasImage ? "+photo" : ""}${rtl ? "+rtl" : ""}`;
  for (const b of boxes) if (b.x < -0.01 || b.y < -0.01 || b.x + b.w > L.CANVAS_W + 0.01 || b.y + b.h > L.CANVAS_H + 0.01) outside.push(`${key}: ${b.kind} ${b.x},${b.y},${b.w},${b.h}`);
  const words = boxes.filter((b) => b.kind === "text" || b.kind === "chart");
  for (let i = 0; i < words.length; i++) for (let j = i + 1; j < words.length; j++) {
    const [a, b] = [words[i], words[j]];
    const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (w > 0.02 && h > 0.02) clash.push(`${key}: ${i}/${j} ${w.toFixed(2)}×${h.toFixed(2)}`);
  }
}
ok("nothing stands outside the slide, in sixteen shapes", outside.length === 0, outside);
ok("no words stand on other words or on a chart", clash.length === 0, clash);
const sizes = [1, 3, 6].map((n) => L.fitType(Array(n).fill(long), 8, 3, 24, 9, { bulleted: true }));
ok("a few words take the largest letters; more words, smaller letters, never under the smallest", L.fitType(["Λίγα"], 8, 3, 24, 9) === 24 && sizes[2] > 9 && sizes[0] >= sizes[1] && sizes[1] >= sizes[2] && L.fitType(Array(40).fill(long), 4, 1, 24, 9) === 9, sizes);
ok("a longer line takes more lines, a wider box fewer", L.countLines(long, 3 * 72, 18) > L.countLines(long, 9 * 72, 18) && L.countLines("α", 3 * 72, 18) === 1);
ok("what is left to fill in is found in the words", JSON.stringify(L.splitGaps("Τιμή [ποσό] ευρώ").map((x) => x.gap)) === "[false,true,false]");
ok("the tallest bar is the tallest", L.tallestPoint([{ value: 3 }, { value: 9 }, { value: 4 }]) === 1);
process.exit(end() > 0 ? 1 : 0);
