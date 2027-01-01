/**
 * FASTER OR SLOWER WITHOUT ANOTHER VOICE: pieces of the sound are laid closer together or
 * further apart, each one where it goes on best from the one before (WSOLA), so that what
 * is said at 1.5× is said by the same person. The browser's own player does the same in
 * the preview; this is for the file.
 *
 * Pure: scripts/tests/cut-stage.test.mjs runs it.
 */
const WINDOW = 2048;
const HOP = WINDOW / 2;
const SEARCH = 480;

export function stretch(channels: readonly Float32Array[], speed: number): Float32Array<ArrayBuffer>[] {
  const length = channels[0]?.length ?? 0, out = Math.round(length / speed);
  if (speed === 1 || length < WINDOW * 2) return channels.map((c) => { const o = new Float32Array(out); for (let i = 0; i < out; i++) o[i] = c[Math.min(length - 1, Math.floor(i * speed))] ?? 0; return o; });
  const fade = Float32Array.from({ length: WINDOW }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINDOW));
  const made = channels.map(() => new Float32Array(out + WINDOW));
  const lead = channels[0];
  let from = 0;
  for (let to = 0; to < out; to += HOP) {
    const wanted = Math.round(to * speed);
    let best = Math.min(Math.max(0, wanted), length - WINDOW);
    if (to > 0) {
      // Where the piece before would have gone on: what is looked for around the place wanted.
      const next = from + HOP;
      let most = -Infinity;
      for (let d = Math.max(0, wanted - SEARCH); d <= Math.min(length - WINDOW, wanted + SEARCH); d += 4) {
        let same = 0, own = 1e-9;
        for (let i = 0; i < HOP; i += 8) { const a = lead[next + i] ?? 0, b = lead[d + i]; same += a * b; own += b * b; }
        const score = same / Math.sqrt(own);
        if (score > most) { most = score; best = d; }
      }
    }
    channels.forEach((c, n) => { const o = made[n]; for (let i = 0; i < WINDOW; i++) o[to + i] += (c[best + i] ?? 0) * (to === 0 && i < HOP ? 1 : fade[i]); });
    from = best;
  }
  return made.map((o) => o.slice(0, out));
}
