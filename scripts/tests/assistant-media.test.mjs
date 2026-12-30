/*
 * THE SAFE MEDIA FILTER — src/lib/assistant/media.ts (the owner, 2026-12-30:
 * «κάνε βίντεο με τις φωτογραφίες στον υπολογιστή»). When the Auto Edit is
 * pointed at a folder, only photos and clips may come out; a script, an app,
 * an archive or a document is dropped by name before it is ever read.
 *
 * Run: node scripts/tests/assistant-media.test.mjs
 */
import { loadTs } from "./load-ts.mjs";

const { mediaKind, isSafeMedia, pickMedia, extensionOf, MAX_MEDIA } = await loadTs("src/lib/assistant/media.ts");

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
}

console.log("== extension ==");
check("the last extension, lower case", extensionOf("Holiday.JPG") === "jpg");
check("a path keeps only the file's extension", extensionOf("Vacation/2026/IMG.png") === "png");
check("no extension is empty", extensionOf("README") === "");
check("a dotfile with no extension is empty", extensionOf(".gitignore") === "");

console.log("\n== which files are media ==");
for (const ok of ["a.jpg", "b.jpeg", "c.png", "d.webp", "e.gif", "f.heic", "g.mp4", "h.mov", "i.webm", "j.m4v", "k.mkv"]) {
  check(`${ok} is media`, isSafeMedia(ok));
}
for (const no of ["run.exe", "install.sh", "App.app", "photos.zip", "disk.dmg", "script.js", "note.pdf", "letter.docx", "sheet.xlsx", "data.csv", "archive.tar", "lib.dll", "x.bat", "p.py"]) {
  check(`${no} is NOT media`, !isSafeMedia(no));
}

console.log("\n== the allowlist cannot be fooled by a disguised extension ==");
// the one that matters: a double extension must be judged by its LAST part.
check("holiday.jpg.exe is dropped (judged by .exe, not .jpg)", mediaKind("holiday.jpg.exe") === null);
check("clip.mov.app is dropped", mediaKind("clip.mov.app") === null);
check("a real photo.jpg is kept", mediaKind("photo.jpg") === "image");

console.log("\n== picking a folder ==");
const names = [
  "IMG_10.jpg", "IMG_2.jpg", "clip.MOV", "clip.mov", // duplicate by case
  "ransomware.exe", "notes.txt", "resume.pdf", "Thumbs.db",
  "a.png", "b.webm",
];
const picked = pickMedia(names);
check("the scripts and documents are gone", picked.media.every((m) => isSafeMedia(m.name)));
check("exactly the five distinct media stay", picked.media.length === 5, JSON.stringify(picked.media));
check("the duplicate clip (case) collapses to one", picked.media.filter((m) => m.name.toLowerCase() === "clip.mov").length === 1);
check("four non-media were dropped (exe, txt, pdf, db)", picked.dropped === 4, String(picked.dropped));
check("IMG_2 sorts before IMG_10 (numeric)", picked.media.findIndex((m) => m.name === "IMG_2.jpg") < picked.media.findIndex((m) => m.name === "IMG_10.jpg"));
check("each carries its kind", picked.media.find((m) => m.name === "a.png")?.kind === "image" && picked.media.find((m) => m.name === "b.webm")?.kind === "video");

console.log("\n== the cap ==");
const many = Array.from({ length: MAX_MEDIA + 7 }, (_, i) => `p${String(i).padStart(3, "0")}.jpg`);
const capped = pickMedia(many);
check(`no more than ${MAX_MEDIA} are taken`, capped.media.length === MAX_MEDIA, String(capped.media.length));
check("the overflow is counted", capped.over === 7, String(capped.over));
check("an empty folder is empty, not an error", pickMedia([]).media.length === 0);

console.log(failures.length === 0 ? `\nALL PASS: ${pass} passed, 0 failed` : `\nFAILURES: ${failures.length}\n${failures.join("\n")}`);
process.exit(failures.length === 0 ? 0 : 1);
