/**
 * HOW BUSY A CONNECTED COMPUTER IS, as its IOWork app measured it
 * (load.rs in the agent crate): five numbers, checked here before they are
 * kept and again before they are shown. Anything that is not a sensible
 * number is no reading at all, never a zero.
 *
 * Pure: scripts/tests/iowork-load.test.mjs runs it.
 */
export type ComputerLoad = { cpu: number; memoryUsedMb: number; memoryTotalMb: number; diskFreeGb: number; diskTotalGb: number };

/** Older than this is not «now»: the app is closed or asleep. */
export const LOAD_FRESH_MS = 60_000;
/** Past any computer there is; a larger number is a broken one. */
const MOST = 100_000_000;

export function readLoad(raw: unknown): ComputerLoad | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const whole = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= MOST ? v : null);
  const cpu = whole(r.cpu), memoryUsedMb = whole(r.memoryUsedMb), memoryTotalMb = whole(r.memoryTotalMb), diskFreeGb = whole(r.diskFreeGb), diskTotalGb = whole(r.diskTotalGb);
  if (cpu === null || memoryUsedMb === null || memoryTotalMb === null || diskFreeGb === null || diskTotalGb === null) return null;
  if (cpu > 100 || memoryTotalMb === 0 || memoryUsedMb > memoryTotalMb || diskFreeGb > diskTotalGb) return null;
  return { cpu, memoryUsedMb, memoryTotalMb, diskFreeGb, diskTotalGb };
}

/** The shares the screen draws, 0 to 1. A disk that could not be told is left out. */
export function loadShares(l: ComputerLoad): { cpu: number; memory: number; disk: number | null } {
  return { cpu: l.cpu / 100, memory: l.memoryUsedMb / l.memoryTotalMb, disk: l.diskTotalGb > 0 ? 1 - l.diskFreeGb / l.diskTotalGb : null };
}
