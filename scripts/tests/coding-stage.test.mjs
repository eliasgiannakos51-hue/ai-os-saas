// CODING'S CHANGES, FILE BY FILE, AND ITS TESTS (src/lib/coding/{project,stage,hunks,run-tests,secrets}.ts).
//
// Run: node scripts/tests/coding-stage.test.mjs
import vm from "node:vm";
import { transform } from "sucrase";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const P = await loadTs("src/lib/coding/project.ts");
const S = await loadTs("src/lib/coding/stage.ts");
const H = await loadTs("src/lib/coding/hunks.ts");
const R = await loadTs("src/lib/coding/run-tests.ts");
const K = await loadTs("src/lib/coding/secrets.ts");

const TOTAL = `export function cartTotal(items) {
  const total = items.reduce((sum, item) => {
    const line = item.price * item.qty * item.qty;
    return sum + line;
  }, 0);
  return total;
}
`;
const files = [{ path: "shop/cart/total.ts", content: TOTAL }, { path: "shop/cart/total.test.ts", content: "import { it, expect } from 'vitest';\n" }];

console.log("\na change is what was asked and nothing else");
{
  const one = P.applyAnswer({ say: "Mended.", found_in: "shop/cart/total.ts", changes: [{ path: "shop/cart/total.ts", note: "price once", edits: [{ find: "item.qty * item.qty", replace: "item.qty" }], create: "" }, { path: "shop/cart/new.test.ts", note: "two cakes", edits: [], create: "test\n" }] }, files);
  ok("the piece is replaced and every other character stays", one.changed[0].content === TOTAL.replace("item.qty * item.qty", "item.qty"), one.changed[0]?.content);
  ok("a file that was not there is made, and says so", one.changed[1].created && one.changed[1].content === "test\n");
  ok("where it was found is a file there is", one.foundIn === "shop/cart/total.ts" && P.applyAnswer({ say: "x", found_in: "nope.ts", changes: [] }, files).foundIn === null);
  const why = (change) => P.applyAnswer({ say: "x", found_in: "", changes: [change] }, files).refused[0]?.why;
  ok("a piece that is not there is refused", why({ path: "shop/cart/total.ts", note: "", edits: [{ find: "nothing like it", replace: "" }], create: "" }) === "not_found");
  ok("a piece that is there twice is refused, not guessed", why({ path: "shop/cart/total.ts", note: "", edits: [{ find: "item.qty", replace: "1" }], create: "" }) === "ambiguous");
  ok("a file is changed whole or not at all", (() => { const r = P.applyAnswer({ say: "x", found_in: "", changes: [{ path: "shop/cart/total.ts", note: "", edits: [{ find: "return total;", replace: "return 0;" }, { find: "not there", replace: "" }], create: "" }] }, files); return r.changed.length === 0 && r.refused.length === 1; })());
  ok("a file they have is never written over whole", why({ path: "shop/cart/total.ts", note: "", edits: [], create: "all new" }) === "exists");
  for (const path of ["../up.ts", "/etc/passwd", "a//b.ts", "a\\b.ts", "", "a/./b"]) ok(`a path that leaves the project is refused: ${JSON.stringify(path)}`, why({ path, note: "", edits: [], create: "x" }) === "path");
  ok("an answer with no words and no change is no answer", P.applyAnswer({ say: " ", changes: [] }, files) === null && P.applyAnswer(null, files) === null);
  ok("Windows line ends stay Windows line ends", (() => { const r = P.applyAnswer({ say: "x", found_in: "", changes: [{ path: "w.ts", note: "", edits: [{ find: "a\nb", replace: "a\nc" }], create: "" }] }, [{ path: "w.ts", content: "a\r\nb\r\nd" }]); return r.changed[0]?.content === "a\r\nc\r\nd"; })());
  ok("a replacement's own $& is only text", P.applyAnswer({ say: "x", found_in: "", changes: [{ path: "shop/cart/total.ts", note: "", edits: [{ find: "return total;", replace: "return '$&';" }], create: "" }] }, files).changed[0].content.includes("return '$&';"));
}

console.log("\nno key goes into the code");
{
  const key = "sk-" + "ant-" + "a1B2".repeat(8);
  const r = P.applyAnswer({ say: "x", found_in: "", changes: [{ path: "shop/cart/total.ts", note: "", edits: [{ find: "return total;", replace: `const k = "${key}"; return total;` }], create: "" }] }, files);
  ok("a change that writes one is refused", r.changed.length === 0 && r.refused[0].why === "secret");
  for (const s of ["AKIA" + "ABCDEFGHIJKLMNOP", "ghp_" + "a".repeat(36), "-----BEGIN " + "PRIVATE KEY-----", "sk_live_" + "a1".repeat(12), "postgres://me:" + "s3cretpw@db.example.com/x"]) ok(`…${s.slice(0, 8)}…`, K.looksLikeSecret(s));
  for (const s of ["process.env.API_KEY", "API_KEY=\"your-key-here\"", "postgres://user:password@localhost/db", "task-management-application-long-name"]) ok(`a name is not a key: ${s.slice(0, 24)}`, !K.looksLikeSecret(s));
  ok("one that was already there does not stop another change", P.applyAnswer({ say: "x", found_in: "", changes: [{ path: "k.ts", note: "", edits: [{ find: "let a = 1;", replace: "let a = 2;" }], create: "" }] }, [{ path: "k.ts", content: `const k = "${key}";\nlet a = 1;` }]).changed.length === 1);
}

console.log("\nwhat is sent");
{
  ok("a small project goes whole", P.pickFiles(files, "the cart", null).sent.length === 2 && P.pickFiles(files, "x", null).left === 0);
  const many = Array.from({ length: 40 }, (_, i) => ({ path: `shop/part${i}/index.ts`, content: "x".repeat(20_000) }));
  many.push({ path: "shop/cart/total.ts", content: TOTAL });
  const picked = P.pickFiles(many, "the cart total is wrong", "shop/part7/index.ts");
  ok("a large one by what is asked and what is open", picked.sent.some((f) => f.path === "shop/cart/total.ts") && picked.sent.some((f) => f.path === "shop/part7/index.ts"));
  ok("…inside the limit, and the rest is counted", P.projectChars(picked.sent, 0) <= P.MAX_PROJECT_CHARS && picked.left === many.length - picked.sent.length && picked.left > 0);
  const message = P.projectMessage(files, "fix it", 3);
  ok("the files and the words are marked as data", message.split("<").length > 4 && /fix it/.test(message) && /3 more were not sent/.test(message));
}

console.log("\naccept, reject, discard");
{
  let w = files.map((f) => S.sourceFile(f.path, f.content));
  ok("a file nobody touched is the same", w.every((f) => S.stateOf(f) === "same") && S.changedFiles(w).length === 0);
  w = S.withChanges(w, [{ path: "shop/cart/total.ts", content: "B", note: "n", created: false }, { path: "new.ts", content: "N", note: "", created: true }]);
  ok("a change waits", S.stateOf(w[0]) === "waiting" && S.stateOf(w[2]) === "waiting" && S.beforeOf(w[0]) === TOTAL && S.beforeOf(w[2]) === null);
  ok("rejected, it is what it was; a new file goes", S.reject(w, "shop/cart/total.ts")[0].now === TOTAL && S.reject(w, "new.ts").length === 2);
  const kept = S.accept(w, "shop/cart/total.ts");
  ok("accepted, only that one", S.stateOf(kept[0]) === "accepted" && S.stateOf(kept[2]) === "waiting" && S.accept(w).every((f) => S.stateOf(f) !== "waiting"));
  const again = S.withChanges(kept, [{ path: "shop/cart/total.ts", content: "C", note: "", created: false }]);
  ok("a later change rejected goes back to what was accepted, not to the start", S.reject(again, "shop/cart/total.ts")[0].now === "B" && S.stateOf(S.reject(again, "shop/cart/total.ts")[0]) === "accepted");
  ok("an accepted one taken back is as it came in", S.stateOf(S.reject(kept, "shop/cart/total.ts")[0]) === "same" && S.reject(kept, "shop/cart/total.ts")[0].now === TOTAL);
  ok("discard is everything as it came", JSON.stringify(S.discard(again).map((f) => f.now)) === JSON.stringify(files.map((f) => f.content)));
  ok("what the person writes is theirs at once", S.stateOf(S.byHand(w, "shop/cart/total.test.ts", "mine")[1]) === "accepted");
  ok("…unless a change is still waiting there", S.stateOf(S.byHand(w, "shop/cart/total.ts", "mine")[0]) === "waiting" && S.byHand(w, "shop/cart/total.ts", "mine")[0].kept === TOTAL);
  ok("what was sent is the new start", S.changedFiles(S.delivered(S.accept(w), new Set(["shop/cart/total.ts", "new.ts"]))).length === 0);
  ok("kept and read back, nothing changes", JSON.stringify(S.readStored(JSON.parse(JSON.stringify(S.toStored(again))))) === JSON.stringify(again));
  ok("an untouched file is stored once", Object.keys(S.toStored([S.sourceFile("a.ts", "x")])[0]).join() === "path,now");
  for (const bad of [null, [{ path: "../a", now: "" }], [{ path: "a", now: 1 }], [{ path: "a", now: "" }, { path: "a", now: "" }], [{ path: "a", now: "x", kept: 3 }]]) ok(`what is not such a list is refused: ${JSON.stringify(bad)?.slice(0, 40)}`, S.readStored(bad) === null);
  const root = S.withoutRoot([{ path: "shop/shop/a.ts", text: "a" }, { path: "shop/b.ts", text: "b" }]);
  ok("the folder is the project's name and no path repeats it", root.name === "shop" && root.files.map((f) => f.path).join() === "shop/a.ts,b.ts");
  ok("one file alone has no folder", S.withoutRoot([{ path: "a.ts", text: "" }]).name === null);
  ok("a branch of its own", S.branchName("Cart fix", new Date("2027-01-02T10:00:00Z")) === "ionexa/cart-fix" && S.branchName("Διόρθωσε το καλάθι", new Date("2027-01-02T10:00:00Z")) === "ionexa/change-202701021000");
}

console.log("\nthe card shows what changed and what is round it");
{
  const after = TOTAL.replace("item.qty * item.qty", "item.qty").replace("return total;", "return Math.round(total * 100) / 100;");
  const c = H.changeOf(TOTAL, after);
  ok("two out, two in", c.added === 2 && c.removed === 2, JSON.stringify([c.added, c.removed]));
  ok("each with its own number", JSON.stringify(c.lines.filter((l) => l.kind !== "same").map((l) => [l.kind[0], l.n])) === '[["r",3],["a",3],["r",6],["a",6]]', JSON.stringify(c.lines));
  const long = Array.from({ length: 3000 }, (_, i) => `line ${i}`);
  const one = H.changeOf(long.join("\n"), long.map((l, i) => (i === 1500 ? "changed" : l)).join("\n"));
  ok("one line in three thousand is one line", one.added === 1 && one.removed === 1 && one.lines.length === 10, `${one.added}/${one.removed}/${one.lines.length}`);
  ok("…with what was left out counted", one.lines[0].kind === "gap" && one.lines[0].count === 1497 && one.lines.at(-1).count === 1496);
  ok("a new file is all added, and nothing removed", (() => { const n = H.changeOf(null, "a\nb"); return n.added === 2 && n.removed === 0; })());
  ok("one blank line put in is one line", (() => { const n = H.changeOf("a\nb", "a\n\nb"); return n.added === 1 && n.removed === 0 && n.lines.some((l) => l.kind === "added" && l.text === ""); })());
  ok("one blank line taken out is one line", (() => { const n = H.changeOf("a\n\nb", "a\nb"); return n.added === 0 && n.removed === 1; })());
  ok("put together again it is the new file", (() => { const n = H.changeOf(TOTAL, after); return n.lines.filter((l) => l.kind === "same" || l.kind === "added").map((l) => l.text).join("\n") === after; })());
}

async function run(project, { aliases = [], limit = 9000 } = {}) {
  const modules = Object.fromEntries(Object.entries(project).filter(([p]) => R.isCodeFile(p)).map(([p, c]) => [p, p.endsWith(".json") ? c : transform(c, { transforms: ["typescript", "jsx", "imports"], production: true, filePath: p }).code]));
  const tests = R.testFilesOf(Object.entries(project).map(([path, content]) => ({ path, content }))).map((f) => f.path);
  const source = R.harnessSource({ token: "T", modules, tests, aliases });
  return new Promise((done, bad) => {
    const self = { setTimeout, clearTimeout, console: {}, Promise };
    self.self = self;
    self.postMessage = (m) => done(R.readReport(JSON.parse(JSON.stringify(m)), "T"));
    setTimeout(() => bad(new Error("no answer")), limit).unref();
    vm.runInNewContext(source, self);
  });
}

console.log("\nthe tests are really run");
{
  const good = await run({
    "shop/cart/total.ts": "export type CartItem = { price: number; qty: number };\nexport function cartTotal(items: CartItem[]): number { return Math.round(items.reduce((s, i) => s + i.price * i.qty, 0) * 100) / 100; }\n",
    "shop/cart/total.test.ts": "import { describe, it, expect, vi } from 'vitest';\nimport { cartTotal } from './total';\ndescribe('cart', () => {\n it('2 cakes cost 2 x price', () => { expect(cartTotal([{ price: 12.5, qty: 2 }])).toBe(25); });\n it.each([[1, 10], [3, 30]])('%i cakes cost %i', (qty, total) => { expect(cartTotal([{ price: 10, qty }])).toEqual(total); });\n it('waits', async () => { await expect(Promise.resolve(3)).resolves.toBe(3); await expect(Promise.reject(new Error('no'))).rejects.toThrow('no'); });\n it('calls back', () => { const f = vi.fn(() => 4); f(1, { a: 2 }); expect(f).toHaveBeenCalledWith(1, expect.objectContaining({ a: 2 })); expect(f).toHaveReturnedWith(4); });\n});\n",
  });
  ok("a right project passes, each row of a table counted", good.passed === 5 && good.failed === 0 && good.broken.length === 0, JSON.stringify(good));
  const wrong = await run({ "a.js": "exports.two = () => 3;", "a.test.js": "const { two } = require('./a');\ntest('two', () => { expect(two()).toBe(2); });\ntest('fine', () => { expect(1).toBe(1); });" });
  ok("a wrong one fails by name, with both values", wrong.passed === 1 && wrong.failed === 1 && wrong.failures[0].name === "two" && /3/.test(wrong.failures[0].message) && /2/.test(wrong.failures[0].message), JSON.stringify(wrong));
  const node = await run({ "lib/sum.mjs": "export const sum = (a, b) => a + b;", "tests/sum.mjs": "import test, { describe } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { sum } from '../lib/sum.mjs';\ntest('sum', () => { assert.equal(sum(1, 2), 3); });\ntest('wrong', () => { assert.deepEqual({ a: 1 }, { a: 2 }); });\ndescribe('in', () => { test('throws', () => { assert.throws(() => { throw new Error('x'); }, /x/); }); });" });
  ok("node's own test words too", node.passed === 2 && node.failed === 1, JSON.stringify(node));
  const lacks = await run({ "b.test.tsx": "import React from 'react';\nimport { it } from 'vitest';\nit('x', () => { React.createElement('b'); });" });
  ok("a package it does not have is named, and counts as neither", lacks.passed === 0 && lacks.failed === 0 && lacks.broken[0]?.needs === "react", JSON.stringify(lacks));
  const aliased = await run({ "shop/x.ts": "export default 7;", "shop/x.test.ts": "import x from '@/x';\nit('x', () => { expect(x).toBe(7); });" }, { aliases: R.aliasesOf([{ path: "tsconfig.json", content: '{ // the app\n "compilerOptions": { "paths": { "@/*": ["./shop/*"], }, } }' }]) });
  ok("the project's own @/ is followed", aliased.passed === 1, JSON.stringify(aliased));
  const hooks = await run({ "h.test.js": "let n = 0; beforeEach(() => { n++; }); afterEach(() => { n = 0; }); describe('in', () => { beforeEach(() => { n += 10; }); it('a', () => { expect(n).toBe(11); }); it('b', () => { expect(n).toBe(11); }); }); it.skip('c', () => { throw new Error('ran'); }); it('d', (done) => { setTimeout(done, 5); });" });
  ok("before and after each, outer first; a skipped one is not run", hooks.passed === 3 && hooks.skipped === 1 && hooks.failed === 0, JSON.stringify(hooks));
  const only = await run({ "o.test.js": "it('a', () => { throw new Error('ran'); }); it.only('b', () => {}); describe('s', () => { it('c', () => { throw new Error('ran'); }); });" });
  ok("only means only", only.passed === 1 && only.failed === 0 && only.skipped === 2, JSON.stringify(only));
  const empty = await run({ "e.test.js": "const x = 1;" });
  ok("a file with no test in it is said, not passed", empty.passed === 0 && empty.broken.length === 1);
  const bad = await run({ "s.test.js": "it('a', () => { expect({ a: [1, 2] }).toEqual({ a: [1, 3] }); });\nit('b', () => { expect(() => { throw new TypeError('bad kind'); }).toThrow('other'); });\nit('c', () => { expect('abc').not.toContain('b'); });\nit('d', () => { expect([3, 1]).toContainEqual(1); expect({ a: { b: 2 } }).toHaveProperty('a.b', 2); expect(0.1 + 0.2).toBeCloseTo(0.3); expect({ a: 1, b: 2 }).toMatchObject({ a: 1 }); });" });
  ok("each way of being wrong is caught, and the right one passes", bad.failed === 3 && bad.passed === 1, JSON.stringify(bad));
  ok("what the model is given is what was said", /s\.test\.js › a: expected \{a: \[1, 2\]\}/.test(R.failureWords(bad)), R.failureWords(bad));
  ok("which file is a test", ["a.test.ts", "shop/__tests__/a.js", "tests/x.mjs", "a.spec.tsx"].every(R.isTestFile) && !["a.ts", "tests/readme.md", "a.test.d.ts", "shop/latest/a.ts"].some(R.isTestFile));
  ok("a helper beside the tests is not one of them", R.testFilesOf([{ path: "tests/helpers.ts", content: "export const a = 1;" }, { path: "tests/a.ts", content: "test('x', () => {})" }]).map((f) => f.path).join() === "tests/a.ts");
  ok("tests in another language are known for what they are", R.otherTests(["test_cart.py", "cart_test.go", "a.test.ts", "CartTest.java"]).length === 3);
  ok("a report from elsewhere is not one", R.readReport({ ionexaTests: true, token: "other", report: {} }, "T") === null && R.readReport("x", "T") === null);
  const frame = R.sealedRunner("T", "a</script>b");
  ok("the frame has no way out", /default-src 'none'/.test(frame) && !/connect-src|https?:/.test(frame) && !/a<\/script>b/.test(frame));
}

process.exit(end() > 0 ? 1 : 0);
