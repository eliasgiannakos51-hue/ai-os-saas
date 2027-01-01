import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAiCallForDailySpend, fingerprintRequest } from "@/lib/ai-circuit-breaker";
import { CostAccumulator } from "@/lib/billing/cost-accumulator";
import { hasActiveBetaBypass } from "@/lib/beta";
import { hasEnoughCredits } from "@/lib/billing/credits";
import { releaseReservation, reserveCredits, settleReservation } from "@/lib/billing/reservations";
import { markAiMade } from "@/lib/images/ai-mark";
import { markAiVideo } from "@/lib/footage/ai-video-mark";
import { CLIP_MODEL, PROVIDER_MODE, PROVIDER_RATIO, PROVIDER_SIZE, clipUsd, talkingUsd } from "@/lib/footage/clip-models";
import { isBusy, readPlan, sameFrame, stateOf, type ClipMode, type ClipSize, type Plan, type Take, type TakeStatus } from "@/lib/footage/plan";
import { presenterPath } from "@/lib/footage/presenters";
import { avatarAsPlan, readSpeech } from "@/lib/footage/speech";
import { personPicture, placePicture, presenterClip, sceneClip, scenePicture } from "@/lib/footage/words";
import { imageGate, readPicture, spendingAllowed, storePicture, type ImageGate } from "@/lib/images/image-access";
import { imageCreditsOnAccount } from "@/lib/images/image-pricing";
import { IMAGE_BUCKET, IMAGE_URL_TTL_SECONDS } from "@/lib/images/image-studio";
import { bflKey, pictureKeys, stand, theirs } from "@/lib/images/make-picture";
import { madeAndSeen } from "@/lib/safety/seen";
import { mediaCredits, paidPicture } from "@/lib/images/paid-picture";
import { makeSteps, stepUsd } from "@/lib/images/picture-models";
import { forModel } from "@/lib/images/picture-pixels";
import { logApiError } from "@/lib/log-error";
import { getSiteUrl } from "@/lib/site-url";

/**
 * EVERY PICTURE AND CLIP OF A VIDEO OR A FILM IS MADE HERE, and goes one way:
 *
 *   waiting → working → storing → ready        or failed, refused, stopped
 *
 * A clip takes minutes at the provider, longer than a request or a page stays open. So
 * the row (footage_takes) remembers it, and whoever comes first finishes it: the page
 * that is open and asks, the provider's own call (api/webhooks/footage), or the sweep
 * every five minutes (api/cron/footage). Each step is taken by changing the row's status
 * from the one before, so two who come at once cannot both take it, or both charge it.
 *
 * MONEY. A take's price is held when it starts, charged when its file is kept, and given
 * back in every other case. Nothing starts that the credits do not cover, or that would
 * pass what was approved for a film.
 */
export const CLIP_FEATURE = "video_clip";
export const TAKE_COLUMNS = "id, project_id, user_id, scene, rev, kind, status, mode, size, seconds, ms, credits, path, created_at, started_at";
export type TakeRow = { id: string; project_id: string; user_id: string; scene: string; rev: number; kind: "picture" | "clip" | "voice"; status: TakeStatus; mode: ClipMode | null; size: ClipSize | null; seconds: number; ms: number; credits: number; path: string | null; created_at: string; started_at: string | null; provider_url?: string | null; reservation_id?: string | null };
export type ProjectRow = { id: string; user_id: string; kind: "video" | "film" | "avatar" | "voice" | "podcast"; title: string; plan: unknown; created_at: string; updated_at: string };

const ALL = `${TAKE_COLUMNS}, provider_url, reservation_id`;
/** At once, for one video: what the provider takes from an account without making it wait. */
const PICTURES_AT_ONCE = 4;
const CLIPS_AT_ONCE = 4;
/** The provider keeps a finished clip for an hour; by then it is over either way. */
const GIVE_UP_MS = 55 * 60_000;
const LARGEST_CLIP = 480 * 1024 * 1024;

export const footageFolder = (userId: string, projectId: string) => `${userId}/footage/${projectId}`;
export const ownPath = (userId: string) => (path: string) => path.startsWith(`${userId}/`) && !path.includes("..");
/** What is to be made of a row. A presenter's lines are scenes here (lib/footage/speech.ts, avatarAsPlan). */
export function planOf(row: Pick<ProjectRow, "plan" | "user_id" | "kind">): Plan | null {
  if (row.kind !== "avatar") return readPlan(row.plan, ownPath(row.user_id));
  const speech = readSpeech({ ...(row.plan as object), kind: "avatar" });
  return speech ? avatarAsPlan(speech) : null;
}
export const clipsReady = () => Boolean(bflKey());

export type FootageGate = ImageGate;
export const footageGate = (user: User) => imageGate(user);
export const clipCredits = (gate: FootageGate, mode: ClipMode, size: ClipSize, seconds: number): number => mediaCredits(CLIP_FEATURE, clipUsd(mode, size, seconds), gate);
/** A presenter saying a line: dearer by the second, because a picture and a voice are given with it. */
export const talkingCredits = (gate: FootageGate, mode: ClipMode, size: ClipSize, seconds: number): number => mediaCredits(CLIP_FEATURE, talkingUsd(mode, size, seconds), gate);
const costOf = (kind: ProjectRow["kind"]) => (kind === "avatar" ? { usd: talkingUsd, credits: talkingCredits } : { usd: clipUsd, credits: clipCredits });
/** One draft picture, on this account: null when no provider's key is set. */
export function pictureCredits(gate: FootageGate): number | null {
  const steps = makeSteps("draft", pictureKeys());
  return steps.length > 0 ? imageCreditsOnAccount(stepUsd(steps[0]), gate.plan, gate.packPriceEur) : null;
}

const admin = () => createAdminClient();
/** From one status to the next, if it is still there: whoever changes it goes on, and nobody else. */
async function take(id: string, from: readonly TakeStatus[], to: Record<string, unknown>): Promise<TakeRow | null> {
  const { data, error } = await admin().from("footage_takes").update(to).eq("id", id).in("status", [...from]).select(ALL).maybeSingle();
  if (error) logApiError("footage", error, { stage: "claim", to: String(to.status) });
  return (data as TakeRow | null) ?? null;
}
const end = (id: string, status: "failed" | "refused" | "stopped", why: string) => take(id, ["waiting", "working", "storing"], { status, error: why.slice(0, 500), finished_at: new Date().toISOString(), provider_url: null });

// -- asking for what is to be made --

export type Wanted = { scene: string; rev: number; kind: "picture" | "clip"; seconds: number };
/** Puts what is asked for in the row of things to make. What is being made already is not asked for twice. */
export async function ask(project: ProjectRow, plan: Plan, gate: FootageGate, wanted: readonly Wanted[], rows: readonly TakeRow[]): Promise<boolean> {
  const perPicture = pictureCredits(gate) ?? 0;
  const list = wanted
    .filter((w) => !rows.some((r) => r.scene === w.scene && r.kind === w.kind && isBusy(r)))
    .map((w) => {
      const scene = plan.scenes.find((s) => s.id === w.scene);
      // The person's own photo is the picture: nothing is drawn, and nothing is paid.
      const own = w.kind === "picture" && scene && scene.photo !== null ? plan.photos[scene.photo] : null;
      const base = { project_id: project.id, user_id: project.user_id, scene: w.scene, rev: w.rev, kind: w.kind };
      if (own) return { ...base, status: "ready", path: own, credits: 0, seconds: 0, mode: null, size: null };
      return w.kind === "clip"
        ? { ...base, status: "waiting", path: null, mode: plan.mode, size: plan.size, seconds: w.seconds, credits: costOf(project.kind).credits(gate, plan.mode, plan.size, w.seconds) }
        : { ...base, status: "waiting", path: null, mode: null, size: null, seconds: 0, credits: perPicture };
    });
  if (list.length === 0) return true;
  const { error } = await admin().from("footage_takes").insert(list);
  if (error) logApiError("footage", error, { stage: "ask" });
  return !error;
}

/** A scene that changed only in what moves or is said keeps its picture: the one it has, for what it says now. */
export async function carry(project: ProjectRow, before: Plan, after: Plan): Promise<void> {
  if (before.ratio !== after.ratio || before.look !== after.look) return;
  const pairs = after.scenes.flatMap((now) => { const was = before.scenes.find((s) => s.id === now.id); return was && was.rev !== now.rev && sameFrame(was, now) ? [{ was, now }] : []; });
  if (pairs.length === 0) return;
  const rows = await rowsOf(project.id);
  const list = pairs.flatMap(({ was, now }) => { const r = readyPicture(rows, was); return r?.path ? [{ project_id: project.id, user_id: project.user_id, scene: now.id, rev: now.rev, kind: "picture", status: "ready", path: r.path, credits: 0, seconds: 0, mode: null, size: null }] : []; });
  if (list.length === 0) return;
  const { error } = await admin().from("footage_takes").insert(list);
  if (error) logApiError("footage", error, { stage: "carry" });
}

// -- making them --

async function rowsOf(projectId: string): Promise<TakeRow[]> {
  const { data, error } = await admin().from("footage_takes").select(ALL).eq("project_id", projectId).order("created_at", { ascending: false }).limit(1000);
  if (error) throw error;
  return (data ?? []) as TakeRow[];
}
const asTake = (r: TakeRow): Take => ({ id: r.id, scene: r.scene, rev: r.rev, kind: r.kind, status: r.status, mode: r.mode, size: r.size, seconds: r.seconds, ms: r.ms, credits: r.credits, url: null, createdAt: r.created_at });
const readyPicture = (rows: readonly TakeRow[], target: { id: string; rev: number }) => rows.find((r) => r.id === stateOf(target, rows.map(asTake)).picture?.id) ?? null;

/** The pictures that go with a scene's: its people, its place, and the first scene, so that all of them are of one world. */
function references(plan: Plan, rows: readonly TakeRow[], sceneId: string): { name: string; path: string }[] {
  const scene = plan.scenes.find((s) => s.id === sceneId);
  if (!scene) return [];
  const out: { name: string; path: string }[] = [];
  for (const p of plan.people.filter((x) => scene.who.includes(x.id))) { const r = readyPicture(rows, p); if (r?.path) out.push({ name: p.name, path: r.path }); }
  const place = plan.places.find((x) => x.id === scene.place);
  if (place) { const r = readyPicture(rows, place); if (r?.path) out.push({ name: `the place, ${place.name}`, path: r.path }); }
  const first = plan.scenes.find((s) => s.id !== sceneId && s.photo === null && readyPicture(rows, s));
  const r = first ? readyPicture(rows, first) : null;
  if (r?.path && out.length < 4) out.push({ name: "another scene of the same video, for its colours, light and people", path: r.path });
  return out.slice(0, 4);
}

async function drawPicture(user: User, gate: FootageGate, project: ProjectRow, plan: Plan, row: TakeRow, rows: readonly TakeRow[]): Promise<void> {
  const steps = makeSteps("draft", pictureKeys());
  const scene = plan.scenes.find((s) => s.id === row.scene), person = plan.people.find((p) => p.id === row.scene), place = plan.places.find((p) => p.id === row.scene);
  if (steps.length === 0 || !(scene ?? person ?? place)) { await end(row.id, "failed", "nothing to draw it with, or nothing to draw"); return; }
  const with_ = scene ? references(plan, rows, scene.id) : [];
  const images = (await Promise.all(with_.map(async (w) => { const p = await readPicture(w.path); return p ? { name: w.name, picture: await forModel(p.data, 1024) } : null; }))).filter((x): x is NonNullable<typeof x> => x !== null);
  const prompt = scene ? scenePicture(plan, scene, images.map((i) => i.name)) : person ? personPicture(plan, person) : placePicture(plan, place!);
  const paid = await paidPicture<string>({
    user, gate, endpoint: "footage_picture", fingerprint: `${project.id}:${row.scene}:${row.rev}:${row.id}`, usd: stepUsd(steps[0]), route: "footage",
    metadata: { kind: "footage_picture", project: project.id, scene: row.scene, model: steps[0].model },
    run: async (costs) => {
      const made = await madeAndSeen(user, "video", steps, { prompt, images: images.map((i) => i.picture), aspect: scene ? plan.ratio : person ? "4:5" : "16:9" }, costs);
      if (!made.ok) return made;
      const path = `${footageFolder(row.user_id, project.id)}/${row.id}.${made.mime === "image/png" ? "png" : made.mime === "image/webp" ? "webp" : "jpg"}`;
      return (await storePicture(path, Buffer.from(markAiMade(made.data)), made.mime)) ? { ok: true, value: path } : { ok: false, kind: "save", detail: "the picture could not be kept" };
    },
  });
  if (paid.ok) { await take(row.id, ["working"], { status: "ready", path: paid.value, credits: paid.creditsCharged, finished_at: new Date().toISOString() }); return; }
  const code = String(((await paid.response.json().catch(() => null)) as { code?: unknown } | null)?.code ?? "failed");
  await end(row.id, code === "refused" ? "refused" : "failed", code);
}

const secretOf = (takeId: string) => createHmac("sha256", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").update(`footage:${takeId}`).digest("hex");
export function isTheirCall(takeId: string, given: string | null): boolean {
  const a = Buffer.from(secretOf(takeId)), b = Buffer.from(given ?? "");
  return Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY) && a.length === b.length && timingSafeEqual(a, b);
}

/** Asks for one clip. The scene's approved picture is its first frame. */
async function startClip(user: User, gate: FootageGate, project: ProjectRow, plan: Plan, row: TakeRow, rows: readonly TakeRow[]): Promise<void> {
  const scene = plan.scenes.find((s) => s.id === row.scene);
  const speech = project.kind === "avatar" ? readSpeech({ ...(project.plan as object), kind: "avatar" }) : null;
  const line = speech?.lines.find((l) => l.id === row.scene);
  const spoken = line ? rows.find((r) => r.kind === "voice" && r.scene === line.id && r.rev === line.rev && r.status === "ready") : undefined;
  const opening = speech?.avatar ? await presenterPath(speech.avatar) : scene ? (readyPicture(rows, scene)?.path ?? null) : null;
  const [picture, voice] = await Promise.all([opening ? readPicture(opening) : null, spoken?.path ? readPicture(spoken.path) : null]);
  if (!scene || !picture || (speech && !voice) || !row.mode || !row.size) { await end(row.id, "failed", "no_picture"); return; }
  const spend = await spendingAllowed(user, gate, CLIP_FEATURE, fingerprintRequest(`${project.id}:${row.scene}:${row.rev}:${row.id}`, CLIP_FEATURE));
  if (spend instanceof NextResponse) { await end(row.id, "failed", "rate_limited"); return; }
  const price = costOf(project.kind).credits(gate, row.mode, row.size, row.seconds);
  let reservation = "";
  if (!spend.bypass && gate.plan) {
    const held = (await hasEnoughCredits(user.id, price, gate.plan)).ok ? await reserveCredits(user.id, price, CLIP_FEATURE, { project: project.id, scene: row.scene }) : null;
    if (!held?.ok) { await end(row.id, "failed", "insufficient_credits"); return; }
    reservation = held.reservationId;
  }
  try {
    const small = await forModel(picture.data, 1920);
    const site = getSiteUrl();
    const body = JSON.stringify({
      ...(voice
        ? { prompt: presenterClip(scene.says), references: [{ type: "image", base64: small.data.toString("base64") }, { type: "audio", base64: `data:audio/mpeg;base64,${voice.data.toString("base64")}` }] }
        : { prompt: sceneClip(plan, scene), start_frame: small.data.toString("base64") }),
      mode: PROVIDER_MODE[row.mode],
      resolution: PROVIDER_SIZE[row.size],
      aspect_ratio: PROVIDER_RATIO[plan.ratio],
      duration: row.seconds,
      safety_tolerance: 2,
      ...(site.startsWith("https://") ? { webhook_url: `${site}/api/webhooks/footage?take=${row.id}`, webhook_secret: secretOf(row.id) } : {}),
    });
    const local = stand(process.env.BFL_TEST_BASE);
    let answer: Response | null = null;
    for (const base of local ? [local] : ["https://api.eu.bfl.ai", "https://api.bfl.ai"]) {
      answer = await fetch(`${base}/v1/${CLIP_MODEL}`, { method: "POST", headers: { "x-key": bflKey(), "content-type": "application/json" }, body, signal: AbortSignal.timeout(60_000) });
      if (answer.status !== 404) break;
    }
    const said = (await answer!.json().catch(() => null)) as { id?: unknown; polling_url?: unknown } | null;
    // Asked with a call of its own at the end, the answer names no address: the one every task of theirs has.
    const at = theirs(said?.polling_url, local) ?? (answer!.ok && typeof said?.id === "string" && /^[\w-]{6,80}$/.test(said.id) ? new URL(`${local ?? "https://api.bfl.ai"}/v1/get_result?id=${said.id}`) : null);
    if (!answer!.ok || !at) throw new Error(`the provider answered ${answer!.status}`);
    void recordAiCallForDailySpend(price);
    const kept = await take(row.id, ["working"], { provider_url: at.toString(), reservation_id: reservation, credits: price });
    // Stopped between the two: what the provider makes of it is not fetched, and nothing is charged.
    if (!kept) await releaseReservation(user.id, reservation);
  } catch (err) {
    await releaseReservation(user.id, reservation);
    logApiError("footage", err, { stage: "start clip" });
    await end(row.id, "failed", "ai_unavailable");
  }
}

/** Looks at one clip that is being made, and keeps and charges it when it is there. */
async function look(user: User, gate: FootageGate, row: TakeRow, kind: ProjectRow["kind"]): Promise<void> {
  const local = stand(process.env.BFL_TEST_BASE);
  const at = theirs(row.provider_url, local);
  const age = Date.now() - new Date(row.started_at ?? row.created_at).getTime();
  const over = async (status: "failed" | "refused", why: string) => { if (await end(row.id, status, why)) await releaseReservation(row.user_id, row.reservation_id ?? ""); };
  if (!at) { if (age > 3 * 60_000) await over("failed", "it was never asked for"); return; }
  const answer = await fetch(at, { headers: { "x-key": bflKey() }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  const state = answer && answer.status !== 429 ? ((await answer.json().catch(() => null)) as { status?: string; result?: { sample?: unknown } | null } | null) : null;
  const status = state?.status ?? "";
  if (/Moderated/.test(status)) return over("refused", "refused");
  if (status !== "Ready") {
    if (/^(Error|Failed|Task not found)$/.test(status) || age > GIVE_UP_MS) await over("failed", status || "took_too_long");
    return;
  }
  // FROM HERE ON, ONE OF US: the page, the provider's call and the sweep can all see it ready at once.
  const mine = await take(row.id, ["working"], { status: "storing" });
  if (!mine) return;
  const from = theirs(state?.result?.sample, local);
  const path = `${footageFolder(row.user_id, row.project_id)}/${row.id}.mp4`;
  try {
    if (!from) throw new Error("no address to fetch from");
    const file = await fetch(from, { redirect: "error", signal: AbortSignal.timeout(200_000) });
    if (!file.ok || Number(file.headers.get("content-length") ?? 0) > LARGEST_CLIP) throw new Error(`delivery ${file.status}`);
    const mime = (file.headers.get("content-type") ?? "").split(";")[0].trim();
    const data = Buffer.from(await file.arrayBuffer());
    if (!/^(video\/(mp4|webm)|application\/octet-stream|binary\/octet-stream|)$/.test(mime) || data.length < 100 || data.length > LARGEST_CLIP) throw new Error(`unexpected ${mime}`);
    if (!(await storePicture(path, Buffer.from(markAiVideo(data)), mime === "video/webm" ? "video/webm" : "video/mp4", true))) throw new Error("the clip could not be kept");
  } catch (err) {
    logApiError("footage", err, { stage: "keep clip", take: row.id });
    // Their file waits an hour: once more in a while, and then it is given up without a charge.
    if (age > 20 * 60_000) await over("failed", "could_not_keep");
    else await take(row.id, ["storing"], { status: "working" });
    return;
  }
  // READY FIRST, CHARGED AFTER: a turn cut short between the two leaves a clip that was not charged, never one charged twice.
  if (!(await take(row.id, ["storing"], { status: "ready", path, provider_url: null, finished_at: new Date().toISOString() }))) return;
  const costs = new CostAccumulator();
  costs.recordExternal("generation", { provider: "black-forest-labs", usdCost: costOf(kind).usd(row.mode ?? "normal", row.size ?? "720p", row.seconds), units: row.seconds, unit: "second" });
  const { isAdmin } = gate;
  const isBeta = await hasActiveBetaBypass(user);
  const bypass = isAdmin || isBeta;
  const settled = await settleReservation({ userId: row.user_id, reservationId: row.reservation_id ?? "", feature: CLIP_FEATURE, costs, plan: gate.plan, bypassCharge: bypass, metadata: { project: row.project_id, scene: row.scene, seconds: row.seconds, size: row.size, mode: row.mode, model: CLIP_MODEL } });
  if (settled.creditsCharged !== row.credits) await admin().from("footage_takes").update({ credits: settled.creditsCharged }).eq("id", row.id);
}

/**
 * ONE ROUND: what is being made is looked at, and what waits is started. `pictures`: the
 * caller has time to draw (a picture is made while it waits; a clip is only asked for).
 */
export async function round(user: User, project: ProjectRow, { pictures }: { pictures: boolean }): Promise<void> {
  const plan = planOf(project);
  if (!plan) return;
  let rows = await rowsOf(project.id);
  if (!rows.some(isBusy)) return;
  const gate = await footageGate(user);
  if (gate instanceof NextResponse) { await Promise.all(rows.filter((r) => r.status === "waiting").map((r) => end(r.id, "failed", "not_included"))); return; }

  // Somebody began to keep it, or to draw it, and was cut off: it is taken up again, or given up.
  const old = (r: TakeRow, ms: number) => Date.now() - new Date(r.started_at ?? r.created_at).getTime() > ms;
  await Promise.all(rows.filter((r) => r.status === "storing" && old(r, 10 * 60_000)).map((r) => take(r.id, ["storing"], { status: "working" })));
  await Promise.all(rows.filter((r) => r.kind === "picture" && r.status === "working" && old(r, 6 * 60_000)).map((r) => end(r.id, "failed", "took_too_long")));
  await Promise.all(rows.filter((r) => r.kind === "clip" && r.status === "working").map((r) => look(user, gate, r, project.kind).catch((err) => logApiError("footage", err, { stage: "look" }))));

  if (plan.paused) return;
  rows = await rowsOf(project.id);
  const spent = rows.filter((r) => r.kind === "clip" && (r.status === "ready" || r.status === "working" || r.status === "storing")).reduce((n, r) => n + r.credits, 0);
  let room = plan.budget === null ? Infinity : plan.budget - spent;
  const begin = async (r: TakeRow) => take(r.id, ["waiting"], { status: "working", started_at: new Date().toISOString() });

  // In the order of the film: everything that was asked for together has the same moment.
  const turn = (r: TakeRow) => plan.scenes.findIndex((s) => s.id === r.scene);
  const clips = rows.filter((r) => r.kind === "clip" && r.status === "waiting").sort((a, b) => turn(a) - turn(b)).slice(0, Math.max(0, CLIPS_AT_ONCE - rows.filter((r) => r.kind === "clip" && r.status === "working").length));
  await Promise.all(clips.map(async (r) => {
    if (r.credits > room) return;
    room -= r.credits;
    const mine = await begin(r);
    if (mine) await startClip(user, gate, project, plan, mine, rows);
  }));

  if (!pictures) return;
  for (;;) {
    rows = await rowsOf(project.id);
    const waiting = rows.filter((r) => r.kind === "picture" && r.status === "waiting").sort((a, b) => turn(a) - turn(b));
    if (waiting.length === 0) return;
    // People and places first, and then ONE scene before the rest: the others are drawn after it.
    const before = waiting.filter((r) => !plan.scenes.some((s) => s.id === r.scene));
    const anchored = plan.scenes.some((s) => s.photo === null && readyPicture(rows, s)) || plan.scenes.length === 1;
    const next = (before.length > 0 ? before : anchored ? waiting : waiting.slice(0, 1)).slice(0, PICTURES_AT_ONCE);
    const mine = (await Promise.all(next.map(begin))).filter((r): r is TakeRow => r !== null);
    if (mine.length === 0) return;
    await Promise.all(mine.map((r) => drawPicture(user, gate, project, plan, r, rows).catch(async (err) => { logApiError("footage", err, { stage: "draw" }); await end(r.id, "failed", "failed"); })));
  }
}

/** For who comes without the person: the provider's call and the sweep. */
export async function roundFor(projectId: string, pictures: boolean): Promise<boolean> {
  const { data } = await admin().from("footage_projects").select("*").eq("id", projectId).maybeSingle();
  const project = data as ProjectRow | null;
  if (!project) return false;
  const { data: found } = await admin().auth.admin.getUserById(project.user_id);
  if (!found?.user) return false;
  await round(found.user, project, { pictures });
  return true;
}

/** Everything that waits is let go, and what is being made is not fetched; its hold goes back. */
export async function stopAll(rows: readonly TakeRow[]): Promise<void> {
  await Promise.all(rows.filter(isBusy).map(async (r) => { if (r.status === "storing") return; const was = await end(r.id, "stopped", "stopped"); if (was?.reservation_id) await releaseReservation(r.user_id, was.reservation_id); }));
}

// -- showing them --

export async function signed(paths: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (paths.length === 0) return out;
  const { data } = await admin().storage.from(IMAGE_BUCKET).createSignedUrls([...new Set(paths)], IMAGE_URL_TTL_SECONDS);
  for (const d of data ?? []) if (d.path && d.signedUrl) out.set(d.path, d.signedUrl);
  return out;
}
/** The plan and its takes as the page draws them: for each thing the newest few, every one that is ready with its address. */
export async function show(project: ProjectRow): Promise<{ id: string; kind: ProjectRow["kind"]; title: string; plan: Plan; takes: Take[]; /** What its clips have cost so far, the ones made over again with them. */ spent: number; updatedAt: string } | null> {
  const plan = planOf(project);
  if (!plan) return null;
  const rows = await rowsOf(project.id);
  const targets = [...plan.scenes, ...plan.people, ...plan.places];
  const keep = rows.filter((r) => targets.some((t) => t.id === r.scene && t.rev === r.rev));
  const urls = await signed(keep.flatMap((r) => (r.status === "ready" && r.path ? [r.path] : [])));
  return { id: project.id, kind: project.kind, title: project.title, plan: { ...plan, photos: plan.photos.map(() => "") }, takes: keep.map((r) => ({ ...asTake(r), url: r.path ? (urls.get(r.path) ?? null) : null })), spent: rows.filter((r) => r.kind === "clip" && r.status === "ready").reduce((n, r) => n + r.credits, 0), updatedAt: project.updated_at };
}
