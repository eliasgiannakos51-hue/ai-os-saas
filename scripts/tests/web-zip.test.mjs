// A ZIP OPENED AND WRITTEN WITH WHAT THE BROWSER HAS (src/lib/zip/web-zip.ts), against the system's own zip and unzip.
//
// Run: node scripts/tests/web-zip.test.mjs
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { deflateRawSync } from "node:zlib";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const Z = await loadTs("src/lib/zip/web-zip.ts");
const text = (s) => new TextEncoder().encode(s);
const word = (b) => new TextDecoder().decode(b);
const code = async (p) => { try { await p; return "opened"; } catch (e) { return e.code ?? String(e); } };

console.log("\nwritten here, opened elsewhere");
const files = [{ name: "[Content_Types].xml", bytes: text("<Types/>") }, { name: "word/έγγραφο.xml", bytes: text("α".repeat(5000)) }, { name: "media/a.bin", bytes: new Uint8Array(900).map((_, i) => (i * 7919) % 251) }, { name: "empty.txt", bytes: new Uint8Array(0) }];
const zip = await Z.writeZip(files);
const back = await Z.readZip(zip);
ok("what goes in comes out, in the same order", JSON.stringify(back.map((f) => f.name)) === JSON.stringify(files.map((f) => f.name)) && back.every((f, i) => Buffer.compare(Buffer.from(f.bytes), Buffer.from(files[i].bytes)) === 0));
ok("it is packed, not only kept", zip.length < 5000, zip.length);
const dir = mkdtempSync(path.join(tmpdir(), "zip-"));
writeFileSync(path.join(dir, "a.zip"), zip);
const py = spawnSync("python3", ["-I", "-c", "import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); print(z.testzip(), len(z.namelist()), z.read(z.namelist()[1]).decode()[:3])", path.join(dir, "a.zip")], { encoding: "utf8" });
if (py.error) console.log("  (no python3 here: read back only by our own reader)");
else ok("another program finds every check sum right", py.stdout.trim() === "None 4 ααα", py.stdout + py.stderr);

console.log("\nwritten elsewhere, opened here");
{
  mkdirSync(path.join(dir, "shop/src"), { recursive: true });
  writeFileSync(path.join(dir, "shop/src/a.ts"), "export const a = 1;\n".repeat(50));
  writeFileSync(path.join(dir, "shop/b.md"), "# γεια");
  const made = spawnSync("python3", ["-I", "-c", "import sys,zipfile,os\nos.chdir(sys.argv[1])\nz=zipfile.ZipFile('b.zip','w',zipfile.ZIP_DEFLATED)\nz.write('shop'); z.write('shop/src/a.ts'); z.write('shop/b.md'); z.comment=b'x'*300; z.close()", dir], { encoding: "utf8" });
  if (!made.error && made.status === 0) {
    const r = await Z.readZip(new Uint8Array(readFileSync(path.join(dir, "b.zip"))));
    ok("a zip with a folder and a comment", r.length === 2 && word(r[1].bytes) === "# γεια" && r[0].bytes.length === 1000, r.map((f) => f.name));
  }
}

/** One entry by hand, to say what an honest writer never would. */
function raw({ name = "a.txt", body = deflateRawSync(Buffer.from("hello")), method = 8, flags = 0, says = 5 }) {
  const n = Buffer.from(name);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(flags, 6); local.writeUInt16LE(method, 8); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(says, 22); local.writeUInt16LE(n.length, 26);
  const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(flags, 8); c.writeUInt16LE(method, 10); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(says, 24); c.writeUInt16LE(n.length, 28);
  const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(1, 8); e.writeUInt16LE(1, 10); e.writeUInt32LE(46 + n.length, 12); e.writeUInt32LE(30 + n.length + body.length, 16);
  return new Uint8Array(Buffer.concat([local, n, body, c, n, e]));
}
console.log("\nnothing a zip says is believed");
ok("one that says five bytes and holds ten million stops", (await code(Z.readZip(raw({ body: deflateRawSync(Buffer.alloc(10_000_000)), says: 5 }), { maxFile: 1_000_000 }))) === "too_large");
ok("…and all of them together have a limit too", (await code(Z.readZip(await Z.writeZip([1, 2, 3].map((i) => ({ name: `${i}`, bytes: new Uint8Array(400_000) }))), { maxTotal: 1_000_000 }))) === "too_large");
ok("a name that climbs out is left where it is", (await Z.readZip(raw({ name: "../../etc/x" }))).length === 0 && (await Z.readZip(raw({ name: "/x" }))).length === 0 && (await Z.readZip(raw({ name: "a\\..\\x" }))).length === 0);
ok("one with a password says so", (await code(Z.readZip(raw({ flags: 1 })))) === "encrypted");
ok("one cut in half is broken, not half read", (await code(Z.readZip(raw({ body: Buffer.from([1, 2, 3]) })))) === "broken");
ok("a picture is not a zip", (await code(Z.readZip(text("not a zip at all, only words".repeat(4))))) === "not_zip" && (await code(Z.readZip(new Uint8Array(0)))) === "not_zip");
ok("only what is wanted is opened", (await Z.readZip(zip, { want: (n) => n.endsWith(".xml") })).length === 2);
process.exit(end() > 0 ? 1 : 0);
