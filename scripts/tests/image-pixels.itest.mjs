// THE ARITHMETIC ROUND A PICTURE'S MODEL (src/lib/images/picture-pixels.ts), on pictures
// drawn here: what is changed stays inside the painted area whatever comes back, and a
// background comes away without taking the subject with it.
//
// Run: node scripts/tests/image-pixels.itest.mjs
import sharp from "sharp";
import { loadTsWithDeps } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const X = await loadTsWithDeps("src/lib/images/picture-pixels.ts");
const svg = (w, h, inner) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${inner}</svg>`)).png().toBuffer();
const raw = async (data, channels = 3) => { const s = sharp(data); const { data: d, info } = await (channels === 4 ? s.ensureAlpha() : s.removeAlpha()).raw().toBuffer({ resolveWithObject: true }); return { at: (x, y) => [...d.subarray((y * info.width + x) * channels, (y * info.width + x) * channels + channels)], ...info }; };

const scene = await svg(400, 300, '<rect width="400" height="300" fill="#8fb6d8"/><rect y="200" width="400" height="100" fill="#c9b08c"/><circle cx="120" cy="170" r="60" fill="#b5651d"/>');
const mask = await svg(200, 150, '<rect width="200" height="150" fill="black"/><circle cx="140" cy="50" r="25" fill="white"/>');

console.log("\nonly the painted area");
{
  const shown = await X.marked(scene, mask);
  const m = await raw(shown.data);
  ok("the model is shown where, in magenta, and the rest as it is", m.width === 400 && m.at(280, 100).join() === "255,0,255" && m.at(120, 170).join() === (await raw(scene)).at(120, 170).join(), m.at(280, 100));
  // A model that changed EVERYTHING, at another size.
  const wild = await svg(512, 384, '<rect width="512" height="384" fill="#00aa44"/>');
  const out = await raw((await X.insideOnly(scene, wild, mask)).data);
  const was = await raw(scene);
  let outside = 0;
  for (let y = 0; y < 300; y += 3) for (let x = 0; x < 400; x += 3) if (Math.hypot(x - 280, y - 100) > 62 && out.at(x, y).join() !== was.at(x, y).join()) outside++;
  ok("outside it not one dot is different, whatever came back", outside === 0 && out.width === 400 && out.height === 300, outside);
  ok("inside it is what was made", out.at(280, 100).join() === "0,170,68", out.at(280, 100));
  const edge = out.at(280 + 50, 100);
  const mixed = Array.from({ length: 30 }, (_, i) => out.at(315 + i, 100).join()).filter((d) => d !== "0,170,68" && d !== was.at(330, 100).join()).length;
  ok("the edge between them is soft", edge[1] > 168 && mixed >= 5, [edge, mixed]);
  ok("nothing painted is nothing to do", (await X.marked(scene, await svg(10, 10, '<rect width="10" height="10" fill="black"/>'))) === null && (await X.insideOnly(scene, wild, await svg(10, 10, '<rect width="10" height="10" fill="black"/>'))) === null);
}

console.log("\na background that comes away");
{
  ok("the colour asked for is one the picture has little of", (await X.keyColour(await svg(60, 60, '<rect width="60" height="60" fill="#22aa33"/>'))).name.startsWith("magenta") && (await X.keyColour(scene)).name.startsWith("green"));
  const keyed = await svg(400, 300, '<rect width="400" height="300" fill="#06f20c"/><circle cx="200" cy="150" r="80" fill="#b5651d"/>');
  const cut = await X.keyedOut(keyed, [0, 255, 0]);
  const c = await raw(cut.data, 4);
  ok("clear round the subject, whole inside it", c.at(5, 5)[3] === 0 && c.at(200, 150)[3] === 255, [c.at(5, 5), c.at(200, 150)]);
  ok("the subject keeps its colour", c.at(200, 150).slice(0, 3).join() === "181,101,29", c.at(200, 150));
  let green = 0;
  for (let a = 0; a < 360; a += 5) { const p = c.at(Math.round(200 + 80 * Math.cos(a)), Math.round(150 + 80 * Math.sin(a))); if (p[3] > 40 && p[1] > Math.max(p[0], p[2]) + 12) green++; }
  ok("no green is left on its edge", green === 0, green);
  ok("it knows that it is see-through, and that a photo is not", (await X.seeThrough(cut.data)) && !(await X.seeThrough(scene)));
  ok("a picture with no such background says so, and nothing is made up", (await X.keyedOut(scene, [0, 255, 0])) === null);
}

console.log("\nsizes");
{
  const big = await X.doubled(scene);
  const s = await X.sizeOf(big.data);
  ok("twice as wide and as high", s.width === 800 && s.height === 600 && big.mime === "image/jpeg", s);
  const sent = await X.forModel(await sharp({ create: { width: 5000, height: 2500, channels: 3, background: "#888888" } }).jpeg().toBuffer(), 2048);
  const n = await X.sizeOf(sent.data);
  ok("what is sent is no larger than it needs to be", n.width === 2048 && n.height === 1024, n);
  const turned = await sharp({ create: { width: 200, height: 100, channels: 3, background: "#888888" } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
  ok("a photo taken sideways is as wide as it looks", (await X.sizeOf(turned)).width === 100 && (await X.sizeOf((await X.forModel(turned)).data)).width === 100);
}
process.exit(end() > 0 ? 1 : 0);
