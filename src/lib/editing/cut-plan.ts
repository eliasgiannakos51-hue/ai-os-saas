import { FILTERS, type ClipFilter } from "@/lib/editing/clips";

/**
 * A MONTAGE, AS A LIST (docs/design/approved/17-Editing.png), behind the switch
 * "edit-stage". The person's files are never changed: a cut is where each shot begins and
 * ends INSIDE its file, and everything on the screen and in the finished video is drawn
 * from this list (lib/editing/cut-draw.ts), so that undoing is going back to the list
 * before.
 *
 * SUBTITLES BELONG TO THE SOUND, NOT TO THE CLOCK: each one is kept with the seconds of the
 * file it was said in, and is shown wherever those seconds are in the video now. A shot
 * that is cut, moved or made faster takes its own words with it.
 *
 * Pure and safe in a browser: scripts/tests/cut-stage.test.mjs runs it.
 */
export type Media = { id: string; name: string; kind: "video" | "photo" | "audio"; seconds: number; width: number; height: number; sound: boolean };
export const ZOOMS = ["none", "in", "out"] as const;
export type Zoom = (typeof ZOOMS)[number];
export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
export const CUT_RATIOS = ["9:16", "16:9", "1:1", "4:5"] as const;
export type CutRatio = (typeof CUT_RATIOS)[number];
export const CUT_SIZES = ["720p", "1080p", "4K"] as const;
export type CutSize = (typeof CUT_SIZES)[number];
export const PLACES = ["top", "middle", "bottom"] as const;
export type Place = (typeof PLACES)[number];
export const CAPTIONS = ["off", "box", "plain", "big"] as const;
export type Captions = (typeof CAPTIONS)[number];

export type Shot = { id: string; media: string; from: number; to: number; speed: number; zoom: Zoom; look: ClipFilter; volume: number; /** Which part of a wider picture is seen: 0 its start, 1 its end. */ focus: number; fade: boolean };
export type Title = { id: string; at: number; seconds: number; text: string; place: Place };
/** In the seconds of its own file. */
export type Sub = { id: string; media: string; from: number; to: number; text: string };
/** `duck`: lower while somebody speaks. */
export type Sound = { id: string; media: string; role: "music" | "voice"; at: number; from: number; to: number; volume: number; duck: boolean };
export type Chapter = { at: number; title: string };
export type Cut = { title: string; ratio: CutRatio; size: CutSize; captions: Captions; shots: Shot[]; titles: Title[]; subs: Sub[]; sounds: Sound[]; chapters: Chapter[] };

export const MIN_SHOT = 0.3;
export const MAX_SHOTS = 400;
export const MAX_SUBS = 4000;
export const MAX_MEDIA = 60;
/** Four hours: a long podcast. */
export const MAX_SECONDS = 4 * 3600;
export const PHOTO_SECONDS = 4;

const num = (v: unknown, or: number, low: number, high: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : or);
const round = (n: number) => Math.round(n * 1000) / 1000;
const text = (v: unknown, most: number) => (typeof v === "string" ? v.replace(/[\u0000-\u0009\u000B-\u001F]+/g, " ").trim().slice(0, most) : "");
const member = <T,>(v: unknown, all: readonly T[], or: T): T => (all.includes(v as T) ? (v as T) : or);
const ID = /^[a-z0-9]{1,16}$/;
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v : []).filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object");
export const freeId = (prefix: string, taken: Iterable<string>) => { const have = new Set(taken); for (let n = have.size + 1; ; n++) if (!have.has(`${prefix}${n}`)) return `${prefix}${n}`; };

export const emptyCut = (title = ""): Cut => ({ title, ratio: "9:16", size: "1080p", captions: "box", shots: [], titles: [], subs: [], sounds: [], chapters: [] });
export const shotOf = (m: Media, id: string, more: Partial<Shot> = {}): Shot => ({ id, media: m.id, from: 0, to: m.kind === "photo" ? PHOTO_SECONDS : m.seconds, speed: 1, zoom: m.kind === "photo" ? "in" : "none", look: "none", volume: m.sound ? 1 : 0, focus: 0.5, fade: false, ...more });
export const lengthOf = (s: Pick<Shot, "from" | "to" | "speed">) => (s.to - s.from) / s.speed;

function readShot(x: Record<string, unknown>, m: Media, id: string): Shot | null {
  const own = shotOf(m, id);
  const end = m.kind === "photo" ? 60 : m.seconds;
  const from = m.kind === "photo" ? 0 : num(x.from, own.from, 0, Math.max(0, end - MIN_SHOT));
  const to = num(x.to, own.to, 0, end) - (m.kind === "photo" ? num(x.from, 0, 0, end) : 0);
  if (to - from < MIN_SHOT - 1e-6) return null;
  return { id, media: m.id, from: round(from), to: round(to), speed: m.kind === "photo" ? 1 : num(x.speed, 1, 0.25, 4), zoom: member(x.zoom, ZOOMS, own.zoom), look: member(x.look, FILTERS, "none"), volume: m.sound ? num(x.volume, 1, 0, 2) : 0, focus: num(x.focus, 0.5, 0, 1), fade: x.fade === true };
}

/** What may be in it: only the person's own files, only parts that are in them. Anything else is left out. */
export function readCut(raw: unknown, media: readonly Media[]): Cut | null {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== "object") return null;
  const of = new Map(media.map((m) => [m.id, m]));
  const ids = new Set<string>();
  const own = (v: unknown, prefix: string) => { const id = typeof v === "string" && ID.test(v) && !ids.has(v) ? v : freeId(prefix, ids); ids.add(id); return id; };
  const shots: Shot[] = [];
  let all = 0;
  for (const x of list(r.shots)) {
    const m = of.get(String(x.media));
    if (!m || m.kind === "audio" || shots.length >= MAX_SHOTS) continue;
    const s = readShot(x, m, own(x.id, "s"));
    if (!s || all + lengthOf(s) > MAX_SECONDS) continue;
    all += lengthOf(s);
    shots.push(s);
  }
  const titles = list(r.titles).slice(0, 200).flatMap((x): Title[] => { const words = text(x.text, 200); return words ? [{ id: own(x.id, "t"), at: round(num(x.at, 0, 0, MAX_SECONDS)), seconds: round(num(x.seconds, 3, MIN_SHOT, MAX_SECONDS)), text: words, place: member(x.place, PLACES, "middle") }] : []; });
  const subs = list(r.subs).slice(0, MAX_SUBS).flatMap((x): Sub[] => {
    const m = of.get(String(x.media)), words = text(x.text, 200);
    const from = num(x.from, -1, 0, MAX_SECONDS), to = num(x.to, -1, 0, MAX_SECONDS);
    return m && words && from >= 0 && to > from ? [{ id: own(x.id, "w"), media: m.id, from: round(from), to: round(to), text: words }] : [];
  }).sort((a, b) => (a.media === b.media ? a.from - b.from : a.media < b.media ? -1 : 1));
  const sounds = list(r.sounds).slice(0, 40).flatMap((x): Sound[] => {
    const m = of.get(String(x.media));
    if (!m || !m.sound || m.seconds <= 0) return [];
    const from = num(x.from, 0, 0, Math.max(0, m.seconds - MIN_SHOT)), to = num(x.to, m.seconds, from, m.seconds);
    const role = x.role === "voice" ? "voice" : "music";
    return to - from < MIN_SHOT - 1e-6 ? [] : [{ id: own(x.id, "m"), media: m.id, role, at: round(num(x.at, 0, 0, MAX_SECONDS)), from: round(from), to: round(to), volume: num(x.volume, role === "music" ? 0.6 : 1, 0, 2), duck: role === "music" && x.duck !== false }];
  });
  const chapters = list(r.chapters).slice(0, 100).flatMap((x): Chapter[] => { const title = text(x.title, 120); return title ? [{ at: round(num(x.at, 0, 0, MAX_SECONDS)), title }] : []; }).sort((a, b) => a.at - b.at);
  return { title: text(r.title, 120), ratio: member(r.ratio, CUT_RATIOS, "9:16"), size: member(r.size, CUT_SIZES, "1080p"), captions: member(r.captions, CAPTIONS, "box"), shots, titles, subs, sounds, chapters };
}

// -- where everything is --

export type Laid = { shot: Shot; at: number; seconds: number };
export function layout(cut: Cut): Laid[] {
  let at = 0;
  return cut.shots.map((shot) => { const seconds = lengthOf(shot); const l = { shot, at, seconds }; at += seconds; return l; });
}
/** As long as its pictures; with none, as its sounds: a podcast that is only heard. */
export function totalOf(cut: Cut): number {
  const shots = cut.shots.reduce((n, s) => n + lengthOf(s), 0);
  return shots > 0 ? shots : Math.max(0, ...cut.sounds.filter((s) => s.role === "voice").map((s) => s.at + s.to - s.from));
}
export function shotAt(laid: readonly Laid[], t: number): Laid | null {
  return laid.find((l) => t >= l.at && t < l.at + l.seconds) ?? (laid.length > 0 && t >= laid.at(-1)!.at ? laid.at(-1)! : null);
}
/** Which second of its file is seen then. */
export const sourceTime = (l: Laid, t: number) => Math.min(l.shot.to - 0.001, l.shot.from + Math.max(0, t - l.at) * l.shot.speed);
export type LaidSub = { id: string; at: number; seconds: number; text: string };
/** The subtitles where they are in the video now: of the shots, and of a voice laid over them. */
export function laidSubs(cut: Cut): LaidSub[] {
  const out: LaidSub[] = [];
  const put = (media: string, from: number, to: number, at: number, speed: number) => {
    for (const s of cut.subs) {
      if (s.media !== media || s.to <= from || s.from >= to) continue;
      const a = Math.max(from, s.from), b = Math.min(to, s.to);
      // Less than a tenth of a second of a word is not read.
      if ((b - a) / speed >= 0.1) out.push({ id: s.id, at: at + (a - from) / speed, seconds: (b - a) / speed, text: s.text });
    }
  };
  for (const l of layout(cut)) put(l.shot.media, l.shot.from, l.shot.to, l.at, l.shot.speed);
  for (const s of cut.sounds) if (s.role === "voice") put(s.media, s.from, s.to, s.at, 1);
  return out.sort((a, b) => a.at - b.at);
}
export const at = <T extends { at: number; seconds: number }>(all: readonly T[], t: number): T | null => all.find((x) => t >= x.at && t < x.at + x.seconds) ?? null;

/** How loud the music is then: lower while somebody speaks, and it gets there gently. */
export const DUCKED = 0.28;
export function spokenRanges(cut: Cut): { from: number; to: number }[] {
  const subs = laidSubs(cut).map((s) => ({ from: s.at, to: s.at + s.seconds }));
  const voices = cut.sounds.filter((s) => s.role === "voice").map((s) => ({ from: s.at, to: s.at + s.to - s.from }));
  // A shot whose words have been written down is lower only under them; of the others, under all of it.
  const known = new Set(cut.subs.map((s) => s.media));
  const shots = layout(cut).filter((l) => l.shot.volume > 0 && !known.has(l.shot.media)).map((l) => ({ from: l.at, to: l.at + l.seconds, media: l.shot.media }));
  const merged: { from: number; to: number }[] = [];
  for (const r of [...subs, ...voices, ...shots].sort((a, b) => a.from - b.from)) {
    const last = merged.at(-1);
    if (last && r.from <= last.to + 0.6) last.to = Math.max(last.to, r.to); else merged.push({ from: r.from, to: r.to });
  }
  return merged;
}
export function duckAt(ranges: readonly { from: number; to: number }[], t: number): number {
  const RAMP = 0.3;
  let level = 1;
  for (const r of ranges) {
    if (t < r.from - RAMP || t > r.to + RAMP) continue;
    const near = t < r.from ? (r.from - t) / RAMP : t > r.to ? (t - r.to) / RAMP : 0;
    level = Math.min(level, DUCKED + (1 - DUCKED) * near);
  }
  return level;
}

// -- changes by hand --

export type CutEdit =
  | { what: "shot"; id: string; set: Partial<Omit<Shot, "id" | "media">> }
  | { what: "add"; media: string; after?: string | null; from?: number; to?: number }
  | { what: "split"; id: string; /** Seconds from the beginning of the shot, as it runs. */ at: number }
  | { what: "move"; id: string; to: number }
  | { what: "remove"; id: string }
  | { what: "title"; id?: string; set: Partial<Omit<Title, "id">> }
  | { what: "sub"; id: string; text: string }
  | { what: "subs"; media: string; list: { from: number; to: number; text: string }[] }
  | { what: "sound"; id?: string; media?: string; set: Partial<Omit<Sound, "id" | "media">> }
  | { what: "frame"; ratio?: CutRatio; size?: CutSize; captions?: Captions; title?: string }
  | { what: "look"; look: ClipFilter };

export function applyCutEdit(cut: Cut, e: CutEdit, media: readonly Media[]): Cut | null {
  const ids = [...cut.shots, ...cut.titles, ...cut.subs, ...cut.sounds].map((x) => x.id);
  const again = (next: Cut) => readCut(next, media);
  switch (e.what) {
    case "shot": {
      const was = cut.shots.find((s) => s.id === e.id), m = was && media.find((x) => x.id === was.media);
      const now = was && m ? readShot({ ...was, ...e.set }, m, was.id) : null;
      return now ? { ...cut, shots: cut.shots.map((s) => (s.id === e.id ? now : s)) } : null;
    }
    case "add": {
      const m = media.find((x) => x.id === e.media);
      if (!m) return null;
      if (m.kind === "audio") return again({ ...cut, sounds: [...cut.sounds, { id: freeId("m", ids), media: m.id, role: "music", at: 0, from: 0, to: m.seconds, volume: 0.6, duck: true }] });
      const s = readShot({ ...shotOf(m, "x"), ...(e.from !== undefined ? { from: e.from } : {}), ...(e.to !== undefined ? { to: e.to } : {}) }, m, freeId("s", ids));
      if (!s || cut.shots.length >= MAX_SHOTS) return null;
      const where = e.after === undefined ? cut.shots.length : e.after === null ? 0 : cut.shots.findIndex((x) => x.id === e.after) + 1;
      const shots = [...cut.shots];
      shots.splice(where, 0, s);
      return { ...cut, shots };
    }
    case "split": {
      const i = cut.shots.findIndex((s) => s.id === e.id);
      if (i < 0) return null;
      const s = cut.shots[i], point = round(s.from + e.at * s.speed);
      if (point - s.from < MIN_SHOT || s.to - point < MIN_SHOT) return null;
      const shots = [...cut.shots];
      shots.splice(i, 1, { ...s, to: point }, { ...s, id: freeId("s", ids), from: point, fade: false });
      return { ...cut, shots };
    }
    case "move": {
      const i = cut.shots.findIndex((s) => s.id === e.id);
      if (i < 0) return null;
      const shots = [...cut.shots];
      const [s] = shots.splice(i, 1);
      shots.splice(Math.max(0, Math.min(shots.length, e.to)), 0, s);
      return { ...cut, shots };
    }
    case "remove":
      return ids.includes(e.id) ? { ...cut, shots: cut.shots.filter((s) => s.id !== e.id), titles: cut.titles.filter((s) => s.id !== e.id), subs: cut.subs.filter((s) => s.id !== e.id), sounds: cut.sounds.filter((s) => s.id !== e.id) } : null;
    case "title": {
      if (e.id) return cut.titles.some((t) => t.id === e.id) ? again({ ...cut, titles: cut.titles.map((t) => (t.id === e.id ? { ...t, ...e.set } : t)) }) : null;
      if (!text(e.set.text, 200)) return null;
      return again({ ...cut, titles: [...cut.titles, { id: freeId("t", ids), at: 0, seconds: 3, place: "middle", ...e.set, text: e.set.text! }] });
    }
    case "sub": {
      const words = text(e.text, 200);
      return words && cut.subs.some((s) => s.id === e.id) ? { ...cut, subs: cut.subs.map((s) => (s.id === e.id ? { ...s, text: words } : s)) } : null;
    }
    case "subs": {
      const keep = cut.subs.filter((s) => s.media !== e.media);
      const taken = new Set([...cut.shots, ...cut.titles, ...keep, ...cut.sounds].map((x) => x.id));
      let n = 0;
      const made = e.list.map((s) => { do n++; while (taken.has(`w${n}`)); return { ...s, id: `w${n}`, media: e.media }; });
      return again({ ...cut, captions: cut.captions === "off" ? "box" : cut.captions, subs: [...keep, ...made] });
    }
    case "sound": {
      if (e.id) return cut.sounds.some((s) => s.id === e.id) ? again({ ...cut, sounds: cut.sounds.map((s) => (s.id === e.id ? { ...s, ...e.set } : s)) }) : null;
      const m = media.find((x) => x.id === e.media);
      return m?.sound ? again({ ...cut, sounds: [...cut.sounds, { id: freeId("m", ids), media: m.id, role: "music", at: 0, from: 0, to: m.seconds, volume: e.set.role === "voice" ? 1 : 0.6, duck: true, ...e.set }] }) : null;
    }
    case "frame":
      return again({ ...cut, ...(e.ratio ? { ratio: e.ratio } : {}), ...(e.size ? { size: e.size } : {}), ...(e.captions ? { captions: e.captions } : {}), ...(e.title !== undefined ? { title: e.title } : {}) });
    case "look":
      return FILTERS.includes(e.look) ? { ...cut, shots: cut.shots.map((s) => ({ ...s, look: e.look })) } : null;
  }
}

// -- the quiet parts --

/** How loud each twentieth of a second is, out of a mono sound. */
export const LEVEL_STEP = 0.05;
export function levelsOf(samples: Float32Array, rate: number): number[] {
  const step = Math.max(1, Math.round(rate * LEVEL_STEP));
  const out: number[] = [];
  for (let i = 0; i + step <= samples.length; i += step) { let sum = 0; for (let n = i; n < i + step; n++) sum += samples[n] * samples[n]; out.push(Math.sqrt(sum / step)); }
  return out;
}
/** Where nobody speaks for `least` seconds: quiet beside how loud THIS recording is, not beside a number. */
export function silencesOf(levels: readonly number[], least = 0.6): { from: number; to: number }[] {
  if (levels.length === 0) return [];
  const sorted = [...levels].sort((a, b) => a - b);
  const loud = sorted[Math.floor(sorted.length * 0.9)], floor = sorted[Math.floor(sorted.length * 0.1)];
  if (loud < 0.002) return [];
  const limit = Math.min(loud * 0.35, Math.max(loud * 0.08, floor * 1.8));
  const PAD = 0.12;
  const out: { from: number; to: number }[] = [];
  for (let i = 0; i < levels.length; i++) {
    if (levels[i] >= limit) continue;
    let n = i;
    while (n < levels.length && levels[n] < limit) n++;
    // A breath is kept at each side, except where the recording itself begins or ends.
    const from = i === 0 ? 0 : i * LEVEL_STEP + PAD, to = n === levels.length ? n * LEVEL_STEP : n * LEVEL_STEP - PAD;
    if (to - from >= least - 2 * PAD && (n - i) * LEVEL_STEP >= least) out.push({ from: round(from), to: round(to) });
    i = n;
  }
  return out;
}
/** The same montage without those parts of that file. */
export function withoutParts(cut: Cut, media: string, parts: readonly { from: number; to: number }[]): Cut {
  const ids = new Set([...cut.shots, ...cut.titles, ...cut.subs, ...cut.sounds].map((x) => x.id));
  const shots = cut.shots.flatMap((s): Shot[] => {
    if (s.media !== media) return [s];
    const kept: Shot[] = [];
    let from = s.from;
    const put = (to: number) => { if (to - from >= MIN_SHOT) { const id = kept.length === 0 ? s.id : freeId("s", ids); ids.add(id); kept.push({ ...s, id, from: round(from), to: round(to), fade: s.fade && kept.length === 0 }); } };
    for (const p of parts) { if (p.to <= from || p.from >= s.to) continue; put(Math.min(p.from, s.to)); from = Math.max(from, p.to); }
    put(s.to);
    return kept;
  });
  return shots.length > 0 && shots.length <= MAX_SHOTS ? { ...cut, shots } : cut;
}

// -- the words --

export type Word = { from: number; to: number; text: string };
/** Subtitles out of words with their seconds: a few words to one, a new one where somebody stops. Letters go together in a language without spaces. */
export function subsOf(words: readonly Word[], vertical: boolean): { from: number; to: number; text: string }[] {
  const most = vertical ? 22 : 42;
  const out: { from: number; to: number; text: string }[] = [];
  let now: { from: number; to: number; text: string } | null = null;
  for (const w of words) {
    const said = w.text.trim();
    if (!said || w.to <= w.from) continue;
    const dense = /[\u3040-\u30ff\u3400-\u9fff]/.test(said);
    const joined: string = now ? now.text + (dense ? "" : " ") + said : said;
    const width = [...joined].reduce((n, c) => n + (/[\u3040-\u30ff\u3400-\u9fff\uff00-\uffef]/.test(c) ? 1.8 : 1), 0);
    if (now && (width > most || w.from - now.to > 0.6 || /[.!?;…。！？؟]$/.test(now.text) || w.to - now.from > 5)) { out.push(now); now = null; }
    now = now ? { from: now.from, to: w.to, text: joined } : { from: w.from, to: w.to, text: said };
  }
  if (now) out.push(now);
  // One stays until the next begins, when that is soon: words that go out and in again are hard to read.
  return out.map((s, i) => ({ ...s, to: out[i + 1] && out[i + 1].from - s.to < 0.35 ? out[i + 1].from : s.to + 0.15 }));
}
/** SRT, for the places that take subtitles as a file. */
export function srtOf(cut: Cut): string {
  const time = (s: number) => { const ms = Math.round(s * 1000); return `${String(Math.floor(ms / 3600000)).padStart(2, "0")}:${String(Math.floor(ms / 60000) % 60).padStart(2, "0")}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")},${String(ms % 1000).padStart(3, "0")}`; };
  return laidSubs(cut).map((s, i) => `${i + 1}\n${time(s.at)} --> ${time(s.at + s.seconds)}\n${s.text}\n`).join("\n");
}
