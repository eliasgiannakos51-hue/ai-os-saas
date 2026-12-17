/**
 * Cell references, A1 ⇄ (row, column) — Excel's own numbering, from 1.
 * Apart from lib/sheets/engine.ts so the parts that only need to read a
 * reference (lib/sheets/build.ts, its gate) carry no formula engine.
 */
export const REF = /^([A-Z]{1,3})([1-9][0-9]{0,5})$/;

/** «C» → 3, «AA» → 27 (Excel's own numbering, from 1). */
export function columnNumber(letters: string): number {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}
/** 3 → «C», 27 → «AA». */
export function columnLetters(n: number): string {
  let s = "";
  let x = n;
  while (x > 0) {
    const r = (x - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
}
export function refOf(row: number, col: number): string {
  return `${columnLetters(col)}${row}`;
}
export function parseRef(ref: string): { row: number; col: number } | null {
  const m = REF.exec(ref.toUpperCase());
  return m ? { col: columnNumber(m[1]), row: Number(m[2]) } : null;
}

