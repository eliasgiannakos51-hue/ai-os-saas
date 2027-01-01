import { readScore, type Score } from "@/lib/audio/score";

/**
 * A VIDEO OR A FILM, AS SHOTS (docs/design/approved/15-Video.png, 16-Films.png), behind
 * the switches "video-stage" and "film-stage".
 *
 * One plan for both tools. A video is a few scenes; a film adds a script, people and
 * places, and has more of them. Every scene is made twice, and the first is nearly free:
 *
 *   a picture   what the scene opens on, drawn with the Image tool's models. All the
 *               drafts together are a video already: each picture held for its seconds.
 *   a clip      that same picture set moving, with sound (lib/footage/clip-models.ts).
 *               It begins as the picture that was approved, so the final is never a surprise.
 *
 * `rev` goes up whenever what a scene shows changes: a picture or a clip made for an
 * earlier one is not shown as this one's.
 *
 * Pure and safe in a browser: scripts/tests/footage.test.mjs runs it.
 */
export const RATIOS = ["16:9", "9:16", "1:1", "4:5"] as const;
export type Ratio = (typeof RATIOS)[number];
export const LOOKS = ["realistic", "cinema", "animation", "drawing"] as const;
export type Look = (typeof LOOKS)[number];
export const CLIP_MODES = ["normal", "high"] as const;
export type ClipMode = (typeof CLIP_MODES)[number];
export const CLIP_SIZES = ["720p", "1080p", "2K", "4K"] as const;
export type ClipSize = (typeof CLIP_SIZES)[number];

/** What the model of today makes in one go: whole seconds, five to twenty. */
export const MIN_SCENE_SECONDS = 5;
export const MAX_SCENE_SECONDS = 20;
export const VIDEO_LENGTHS = [5, 10, 30, 60] as const;
export const MAX_VIDEO_LENGTH = 180;
export const FILM_MINUTES = [1, 2, 3, 5, 10] as const;
export const MAX_SCENES = 80;
export const MAX_PEOPLE = 8;
export const MAX_PLACES = 8;
export const MAX_OWN_PHOTOS = 6;

/** What can be picked for one shot instead of said (components/films/film-stage.tsx). Empty: as it was written. */
export const ANGLES = ["wide", "medium", "closeUp", "fromAbove", "low"] as const;
export const LIGHTS = ["day", "goldenHour", "night", "warmInside"] as const;
export const MOVES = ["still", "slowPush", "pan", "handheld"] as const;
export type Angle = (typeof ANGLES)[number];
export type Light = (typeof LIGHTS)[number];
export type Move = (typeof MOVES)[number];

export type Person = { id: string; name: string; role: string; look: string; voice: string; rev: number };
export type Place = { id: string; name: string; when: string; look: string; rev: number };
export type Scene = {
  id: string;
  title: string;
  seconds: number;
  /** What is seen as it opens, and what moves. In English, for the models. */
  picture: string;
  motion: string;
  /** Spoken, in the video's own language. */
  says: string;
  /** Set on the picture, letter for letter. */
  words: string;
  who: string[];
  place: string | null;
  /** One of the person's own photos as the picture, by its place among them. */
  photo: number | null;
  angle: Angle | null;
  light: Light | null;
  move: Move | null;
  rev: number;
  /** Left out of the final. */
  off: boolean;
};
export type ScriptLine = { kind: "scene" | "action" | "line"; who: string; text: string; /** Written by the person and kept as it was; the rest is Ionexa's. */ own: boolean };
export type Plan = {
  kind: "video" | "film";
  ratio: Ratio;
  look: Look;
  /** One description of colour, light and camera that every picture and clip shares. */
  style: string;
  mode: ClipMode;
  size: ClipSize;
  sound: boolean;
  /** Played under it all, as the Audio tool writes music (lib/audio/score.ts). */
  music: Score | null;
  /** What is spoken, written on the picture too. */
  subtitles: boolean;
  scenes: Scene[];
  people: Person[];
  places: Place[];
  script: ScriptLine[];
  /** Where the person's own photos are kept: paths under their own folder. */
  photos: string[];
  /** A film's: which step was approved, and the most that may be spent shooting it. */
  step: Step;
  budget: number | null;
  paused: boolean;
};
export const STEPS = ["script", "characters", "storyboard", "shooting", "sound", "edit"] as const;
export type Step = (typeof STEPS)[number];

const str = (v: unknown, most: number) => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000B-\u001F]/g, " ").trim().slice(0, most) : "");
const int = (v: unknown, lo: number, hi: number, or: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : or; };
const oneOf = <T extends string>(v: unknown, list: readonly T[], or: T): T => (list.includes(v as T) ? (v as T) : or);
const list = (v: unknown) => (Array.isArray(v) ? v : []).filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object");
export const SCENE_ID = /^[a-z0-9]{1,16}$/;

function readScene(s: Record<string, unknown>, i: number, people: readonly Person[], places: readonly Place[], photos: number): Scene {
  const photo = s.photo === null || s.photo === undefined ? null : int(s.photo, -1, MAX_OWN_PHOTOS, -1);
  return {
    id: typeof s.id === "string" && SCENE_ID.test(s.id) ? s.id : `s${i + 1}`,
    title: str(s.title, 80) || `${i + 1}`,
    seconds: int(s.seconds, MIN_SCENE_SECONDS, MAX_SCENE_SECONDS, 7),
    picture: str(s.picture, 1200),
    motion: str(s.motion, 800),
    says: str(s.says, 400),
    words: str(s.words, 120),
    who: (Array.isArray(s.who) ? s.who : []).filter((x): x is string => people.some((p) => p.id === x)).slice(0, 4),
    place: places.some((p) => p.id === s.place) ? (s.place as string) : null,
    photo: photo !== null && photo >= 0 && photo < photos ? photo : null,
    angle: ANGLES.includes(s.angle as Angle) ? (s.angle as Angle) : null,
    light: LIGHTS.includes(s.light as Light) ? (s.light as Light) : null,
    move: MOVES.includes(s.move as Move) ? (s.move as Move) : null,
    rev: int(s.rev, 1, 9999, 1),
    off: s.off === true,
  };
}

function musicOf(raw: unknown): Score | null {
  const score = raw ? readScore(raw) : null;
  return score?.kind === "music" ? score : null;
}

/** Whatever was stored or sent, as a plan that can be made; null when there is nothing in it. */
export function readPlan(raw: unknown, mayHold: (path: string) => boolean = () => false): Plan | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const photos = (Array.isArray(r.photos) ? r.photos : []).filter((p): p is string => typeof p === "string" && p.length < 300 && mayHold(p)).slice(0, MAX_OWN_PHOTOS);
  const ids = new Set<string>();
  const named = <T extends { id: string }>(items: T[]) => items.filter((x) => (ids.has(x.id) ? false : (ids.add(x.id), true)));
  const people = named(list(r.people).slice(0, MAX_PEOPLE).map((p, i) => ({ id: typeof p.id === "string" && SCENE_ID.test(p.id) ? p.id : `p${i + 1}`, name: str(p.name, 60) || `${i + 1}`, role: str(p.role, 80), look: str(p.look, 600), voice: str(p.voice, 200), rev: int(p.rev, 1, 9999, 1) })));
  const places = named(list(r.places).slice(0, MAX_PLACES).map((p, i) => ({ id: typeof p.id === "string" && SCENE_ID.test(p.id) ? p.id : `l${i + 1}`, name: str(p.name, 60) || `${i + 1}`, when: str(p.when, 60), look: str(p.look, 600), rev: int(p.rev, 1, 9999, 1) })));
  const scenes = named(list(r.scenes).slice(0, MAX_SCENES).map((s, i) => readScene(s, i, people, places, photos.length))).filter((s) => s.picture || s.photo !== null);
  if (scenes.length === 0) return null;
  return {
    kind: r.kind === "film" ? "film" : "video",
    ratio: oneOf(r.ratio, RATIOS, "16:9"),
    look: oneOf(r.look, LOOKS, "realistic"),
    style: str(r.style, 600),
    mode: oneOf(r.mode, CLIP_MODES, "normal"),
    size: oneOf(r.size, CLIP_SIZES, "720p"),
    sound: r.sound !== false,
    music: musicOf(r.music),
    subtitles: r.subtitles === true,
    scenes,
    people,
    places,
    script: list(r.script).slice(0, 400).map((l) => ({ kind: oneOf(l.kind, ["scene", "action", "line"] as const, "action"), who: str(l.who, 60), text: str(l.text, 600), own: l.own === true })).filter((l) => l.text),
    photos,
    step: oneOf(r.step, STEPS, "script"),
    budget: typeof r.budget === "number" && Number.isFinite(r.budget) && r.budget > 0 ? Math.round(r.budget) : null,
    paused: r.paused === true,
  };
}

/** How many scenes a video of this length is asked for in, and how long each is: they add up to it exactly. */
export function sceneLengths(seconds: number, typical = 7.5): number[] {
  const total = Math.min(MAX_VIDEO_LENGTH * 4, Math.max(MIN_SCENE_SECONDS, Math.round(seconds)));
  const most = Math.floor(total / MIN_SCENE_SECONDS);
  const n = Math.min(MAX_SCENES, most, Math.max(1, Math.ceil(total / MAX_SCENE_SECONDS), Math.round(total / typical)));
  const base = Math.floor(total / n);
  return Array.from({ length: n }, (_, i) => base + (i < total - base * n ? 1 : 0));
}
export const planSeconds = (plan: Pick<Plan, "scenes">) => plan.scenes.reduce((n, s) => n + s.seconds, 0);

/** What is free to change by hand: an order, a length, words on the picture, how the next clips are made. */
export type Edit =
  | { what: "scene"; id: string; seconds?: number; words?: string; title?: string; off?: boolean; angle?: Angle | null; light?: Light | null; move?: Move | null }
  | { what: "remove"; id: string }
  | { what: "move"; id: string; to: number }
  | { what: "music"; score: Score | null }
  | { what: "settings"; ratio?: Ratio; look?: Look; mode?: ClipMode; size?: ClipSize; sound?: boolean; subtitles?: boolean; step?: Step; budget?: number | null; paused?: boolean };

export function applyEdit(plan: Plan, raw: unknown): Plan | null {
  const e = raw as Partial<Record<string, unknown>> | null;
  if (!e || typeof e !== "object") return null;
  if (e.what === "settings") {
    let next = { ...plan };
    // Another shape or another look is another picture of everything.
    for (const [key, all] of [["ratio", RATIOS], ["look", LOOKS]] as const) {
      if (e[key] === undefined || e[key] === next[key]) continue;
      if (!(all as readonly unknown[]).includes(e[key])) return null;
      const again = <T extends { rev: number }>(x: T): T => ({ ...x, rev: x.rev + 1 });
      next = { ...next, [key]: e[key], scenes: next.scenes.map(again), ...(key === "look" ? { people: next.people.map(again), places: next.places.map(again) } : {}) };
    }
    if (e.mode !== undefined) { if (!CLIP_MODES.includes(e.mode as ClipMode)) return null; next.mode = e.mode as ClipMode; }
    if (e.size !== undefined) { if (!CLIP_SIZES.includes(e.size as ClipSize)) return null; next.size = e.size as ClipSize; }
    if (e.step !== undefined) { if (!STEPS.includes(e.step as Step)) return null; next.step = e.step as Step; }
    if (typeof e.sound === "boolean") next.sound = e.sound;
    if (typeof e.subtitles === "boolean") next.subtitles = e.subtitles;
    if (typeof e.paused === "boolean") next.paused = e.paused;
    if (e.budget === null) next.budget = null;
    else if (e.budget !== undefined) { if (typeof e.budget !== "number" || !(e.budget > 0) || e.budget > 1_000_000) return null; next.budget = Math.round(e.budget); }
    return next;
  }
  if (e.what === "music") {
    const music = musicOf(e.score);
    return e.score !== null && !music ? null : { ...plan, music };
  }
  const at = plan.scenes.findIndex((s) => s.id === e.id);
  if (at < 0) return null;
  const scenes = [...plan.scenes];
  const scene = scenes[at];
  if (e.what === "remove") {
    if (scenes.length === 1) return null;
    scenes.splice(at, 1);
  } else if (e.what === "move") {
    const to = int(e.to, 0, scenes.length - 1, at);
    scenes.splice(at, 1);
    scenes.splice(to, 0, scene);
  } else if (e.what === "scene") {
    scenes[at] = {
      ...scene,
      ...(e.seconds !== undefined ? { seconds: int(e.seconds, MIN_SCENE_SECONDS, MAX_SCENE_SECONDS, scene.seconds) } : {}),
      ...(typeof e.words === "string" ? { words: str(e.words, 120) } : {}),
      ...(typeof e.title === "string" && e.title.trim() ? { title: str(e.title, 80) } : {}),
      ...(typeof e.off === "boolean" ? { off: e.off } : {}),
    };
    for (const [key, all] of [["angle", ANGLES], ["light", LIGHTS], ["move", MOVES]] as const) {
      if (e[key] === undefined || e[key] === scene[key]) continue;
      if (e[key] !== null && !(all as readonly unknown[]).includes(e[key])) return null;
      scenes[at] = { ...scenes[at], [key]: e[key], rev: scene.rev + 1 };
    }
  } else return null;
  return { ...plan, scenes };
}

/** Whether two versions of a scene open on the same picture: then it is kept, and only the clip is made again. */
export const sameFrame = (a: Scene, b: Scene) => a.picture === b.picture && a.photo === b.photo && a.angle === b.angle && a.light === b.light && a.place === b.place && a.who.join() === b.who.join();
/** What is written on a scene: its own words, or what is spoken in it. */
export const wordsOn = (plan: Pick<Plan, "subtitles">, s: Scene) => s.words || (plan.subtitles ? s.says : "");

/** What a model answered for some of the scenes, put in their place: only what it changed moves their `rev`. */
export function mergeChange(plan: Plan, answer: unknown, only: string | null): { plan: Plan; changed: string[] } | null {
  const a = answer as { scenes?: unknown; style?: unknown } | null;
  if (!a || typeof a !== "object") return null;
  const changed: string[] = [];
  const given = new Map(list(a.scenes).map((s) => [String(s.id ?? ""), s] as const));
  const scenes = plan.scenes.map((was, i) => {
    const said = given.get(was.id);
    if (!said || (only && was.id !== only)) return was;
    const now = readScene({ ...was, ...Object.fromEntries(Object.entries(said).filter(([, v]) => v !== null && v !== undefined)), id: was.id, rev: was.rev, off: was.off }, i, plan.people, plan.places, plan.photos.length);
    // Another picture was asked for: the person's own photo is not it any more.
    if (now.picture !== was.picture && said.photo === undefined) now.photo = null;
    if (!sameFrame(was, now) || now.motion !== was.motion || now.says !== was.says) { now.rev = was.rev + 1; changed.push(was.id); }
    return now;
  });
  const added = only ? [] : list(a.scenes).filter((s) => s.id === undefined || s.id === null || s.id === "new").slice(0, Math.max(0, MAX_SCENES - scenes.length));
  for (const s of added) {
    const id = freshId(scenes.map((x) => x.id));
    const now = readScene({ ...s, id, rev: 1 }, scenes.length, plan.people, plan.places, plan.photos.length);
    if (!now.picture) continue;
    scenes.push(now);
    changed.push(id);
  }
  const style = str(a.style, 600) || plan.style;
  return { plan: { ...plan, scenes, style }, changed };
}
export function freshId(taken: readonly string[], letter = "s"): string {
  for (let n = taken.length + 1; ; n++) if (!taken.includes(`${letter}${n}`)) return `${letter}${n}`;
}

/** One thing made or being made for a scene, a person or a place: a row of `footage_takes`. */
export type TakeStatus = "waiting" | "working" | "storing" | "ready" | "failed" | "refused" | "stopped";
export type Take = { id: string; scene: string; rev: number; kind: "picture" | "clip" | "voice"; status: TakeStatus; mode: ClipMode | null; size: ClipSize | null; seconds: number; /** A spoken line's own length. */ ms: number; credits: number; url: string | null; createdAt: string };

const BUSY: readonly TakeStatus[] = ["waiting", "working", "storing"];
export const isBusy = (t: Pick<Take, "status">) => BUSY.includes(t.status);
export type SceneState = { picture: Take | null; clip: Take | null; busy: Take | null; failed: Take | null };

/** What a scene has to show: made for what it says now, the newest of each. `takes` newest first. */
export function stateOf(target: { id: string; rev: number; seconds?: number }, takes: readonly Take[]): SceneState {
  const mine = takes.filter((t) => t.scene === target.id && t.rev === target.rev);
  const newest = mine[0] ?? null;
  return {
    picture: mine.find((t) => t.kind === "picture" && t.status === "ready") ?? null,
    // A scene made longer or shorter since needs another clip: this one runs for other seconds.
    clip: mine.find((t) => t.kind === "clip" && t.status === "ready" && (target.seconds === undefined || t.seconds === target.seconds)) ?? null,
    busy: mine.find(isBusy) ?? null,
    failed: newest && (newest.status === "failed" || newest.status === "refused") ? newest : null,
  };
}

/** Of the scenes still to be finished, as many from the first as there are credits for. */
export function affordable(prices: readonly { id: string; credits: number }[], have: number): string[] {
  const out: string[] = [];
  let left = have;
  for (const p of prices) {
    if (p.credits > left) break;
    left -= p.credits;
    out.push(p.id);
  }
  return out;
}

export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
