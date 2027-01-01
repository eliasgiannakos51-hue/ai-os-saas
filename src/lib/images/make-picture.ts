import "server-only";
import type { CostAccumulator } from "@/lib/billing/cost-accumulator";
import { IMAGE_CALL_TIMEOUT_MS, imageApiKey } from "@/lib/images/gemini-image";
import { readImageAnswer, type ImageOutcome } from "@/lib/images/image-answer";
import { PICTURE_MODELS, needsTwo, type Keys, type Step } from "@/lib/images/picture-models";
import { doubled, forModel, sizeOf, type Picture } from "@/lib/images/picture-pixels";

/**
 * ONE PICTURE, FROM WHICHEVER PROVIDER THE STEP NAMES (lib/images/picture-models.ts),
 * for the Image tool on the approved screen.
 *
 *   Google             one call that answers with the picture (generateContent).
 *   Black Forest Labs  a task: asked for, looked at until it is ready, then fetched from
 *                      their delivery address, which is good for an hour. Asked in the EU
 *                      first (api.eu.bfl.ai), and wherever it is served if it is not there.
 *
 * A picture that was DECLINED is not taken to somebody else: the answer is no. One that
 * failed goes to the next step, which never costs more than the button said
 * (picture-models.ts, choose). What was made is recorded at its own price.
 */
export function pictureKeys(): Keys {
  return { google: Boolean(imageApiKey()), bfl: Boolean(bflKey()) };
}
const bflKey = () => (process.env.BFL_API_KEY ?? "").trim();
/** For the tests on this machine only: an address on this computer, and never on Vercel. */
const stand = (name: "GEMINI_TEST_BASE" | "BFL_TEST_BASE") => { const v = process.env[name] ?? ""; return !process.env.VERCEL && /^http:\/\/127\.0\.0\.1:\d+$/.test(v) ? v : null; };

export type Ask = { prompt: string | ((step: Step) => string); images?: readonly Picture[]; /** Null: as the first picture is. */ aspect: string | null; signal?: AbortSignal };
export type Made = (Extract<ImageOutcome, { ok: true }> & { step: Step }) | Extract<ImageOutcome, { ok: false }>;

async function fromGoogle(step: Step, ask: Ask, images: readonly Picture[], limit: AbortSignal): Promise<ImageOutcome> {
  const upscale = step.task === "upscale";
  const config: Record<string, unknown> = { imageSize: step.size };
  if (upscale) Object.assign(config, { task: "UPSCALE", imageOutputOptions: { mimeType: "image/jpeg" } });
  else {
    if (ask.aspect) config.aspectRatio = ask.aspect;
    if (step.task === "cutout") config.background = "TRANSPARENT";
  }
  const parts: Record<string, unknown>[] = images.map((p) => ({ inlineData: { mimeType: p.mime, data: p.data.toString("base64") } }));
  // Enlarging takes no words: it is refused with any.
  if (!upscale) parts.push({ text: typeof ask.prompt === "function" ? ask.prompt(step) : ask.prompt });
  const base = stand("GEMINI_TEST_BASE") ?? "https://generativelanguage.googleapis.com";
  const response = await fetch(`${base}/v1beta/models/${encodeURIComponent(step.model)}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": imageApiKey(), "content-type": "application/json" },
    body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { responseModalities: ["IMAGE"], imageConfig: config }, ...(step.web ? { tools: [{ google_search: {} }] } : {}) }),
    signal: limit,
  });
  return readImageAnswer(response.status, await response.json().catch(() => null));
}

const LARGEST = 60 * 1024 * 1024;
/** Their own addresses and no other: what an answer names is not fetched from anywhere it likes. */
function theirs(raw: unknown, base: string | null): URL | null {
  try {
    const url = new URL(String(raw));
    if (base && url.origin === base) return url;
    return url.protocol === "https:" && (url.hostname === "bfl.ai" || url.hostname.endsWith(".bfl.ai")) && !url.username && !url.port ? url : null;
  } catch {
    return null;
  }
}
const pause = (ms: number, signal: AbortSignal) => new Promise<void>((done) => { const t = setTimeout(done, ms); signal.addEventListener("abort", () => { clearTimeout(t); done(); }, { once: true }); });

async function fromBfl(step: Step, ask: Ask, images: readonly Picture[], limit: AbortSignal): Promise<ImageOutcome> {
  const failed = (detail: string): ImageOutcome => ({ ok: false, kind: "provider", detail: `bfl: ${detail}` });
  const local = stand("BFL_TEST_BASE");
  const headers = { "x-key": bflKey(), "content-type": "application/json" };
  const body = JSON.stringify({
    prompt: typeof ask.prompt === "function" ? ask.prompt(step) : ask.prompt,
    ...(images.length > 0 ? { images: images.map((p) => p.data.toString("base64")) } : {}),
    ...(ask.aspect ? { aspect_ratio: ask.aspect } : {}),
    resolution: step.size.toLowerCase(),
    output_format: "png",
    safety_tolerance: 2,
    // Only the large one looks on the web, and it does unless it is told not to.
    ...(step.model === "flux-3-image" ? { grounding: step.web === true } : {}),
  });
  let asked: Response | null = null;
  for (const base of local ? [local] : ["https://api.eu.bfl.ai", "https://api.bfl.ai"]) {
    asked = await fetch(`${base}/v1/${step.model}`, { method: "POST", headers, body, signal: limit });
    if (asked.status !== 404) break;
  }
  const task = (await asked!.json().catch(() => null)) as { polling_url?: unknown; detail?: unknown } | null;
  if (!asked!.ok) return failed(`${asked!.status}`);
  const poll = theirs(task?.polling_url, local);
  if (!poll) return failed("no address to ask at");
  for (let wait = 500; !limit.aborted; wait = Math.min(2000, wait + 150)) {
    await pause(wait, limit);
    if (limit.aborted) break;
    const looked = await fetch(poll, { headers: { "x-key": headers["x-key"] }, signal: limit });
    if (looked.status === 429 || looked.status >= 500) continue;
    const state = (await looked.json().catch(() => null)) as { status?: string; result?: { sample?: unknown } | null } | null;
    const status = state?.status ?? "";
    if (status === "Ready") {
      const at = theirs(state?.result?.sample, local);
      if (!at) return failed("no address to fetch from");
      const file = await fetch(at, { signal: limit, redirect: "error" });
      const mime = (file.headers.get("content-type") ?? "").split(";")[0].trim();
      if (!file.ok || Number(file.headers.get("content-length") ?? 0) > LARGEST) return failed(`delivery ${file.status}`);
      const data = Buffer.from(await file.arrayBuffer());
      const kind = /^image\/(png|jpeg|webp)$/.test(mime) ? mime : data[0] === 0x89 ? "image/png" : data[0] === 0xff ? "image/jpeg" : null;
      return kind && data.length > 0 && data.length <= LARGEST ? { ok: true, data, mime: kind } : failed(`unexpected ${mime}`);
    }
    if (/Moderated/.test(status)) return { ok: false, kind: "refused", detail: status };
    if (!/^(Pending|Reasoning|Generating)$/.test(status)) return failed(status || `looked ${looked.status}`);
  }
  return failed("took too long");
}

/** Two million dots: less than this cannot be enlarged to 8K in one go. */
const ENOUGH_FOR_8K = 2_100_000;

export async function makePicture(steps: readonly Step[], ask: Ask, costs: CostAccumulator): Promise<Made> {
  let last: Made = { ok: false, kind: "provider", detail: "not_configured" };
  for (const step of steps) {
    const provider = PICTURE_MODELS[step.model].provider;
    const limit = AbortSignal.timeout(step.size === "1K" || step.size === "2K" ? IMAGE_CALL_TIMEOUT_MS : 240_000);
    const signal = ask.signal ? AbortSignal.any([ask.signal, limit]) : limit;
    const once = async (s: Step, images: readonly Picture[]): Promise<ImageOutcome> => {
      const out = await (provider === "google" ? fromGoogle(s, ask, images, signal) : fromBfl(s, ask, images, signal));
      if (out.ok) costs.recordExternal("generation", { provider: provider === "google" ? "google" : "black-forest-labs", usdCost: s.usd, units: 1, unit: "image" });
      return out;
    };
    try {
      let images: readonly Picture[] = ask.images ?? [];
      if (needsTwo(step) && images[0]) {
        const { width, height } = await sizeOf(images[0].data);
        if (width * height < ENOUGH_FOR_8K) {
          const first = await once({ ...step, size: "2K", usd: PICTURE_MODELS["gemini-nano-banana-3"].usd["2K"] }, images);
          if (!first.ok) { last = first; if (first.kind !== "provider") return first; continue; }
          images = [{ data: first.data, mime: first.mime }];
        }
      }
      let out = await once(step, images);
      if (out.ok && step.double) { const big = await doubled(out.data); out = { ok: true, data: big.data, mime: big.mime }; }
      if (out.ok) return { ...out, step };
      last = out;
      if (out.kind !== "provider") return out;
    } catch (err) {
      if (ask.signal?.aborted) return { ok: false, kind: "aborted", detail: "stopped" };
      last = { ok: false, kind: "provider", detail: err instanceof Error ? err.name : "failed" };
    }
    if (ask.signal?.aborted) return { ok: false, kind: "aborted", detail: "stopped" };
  }
  return last;
}

/** Pictures of the person's own, as a model takes them: [data address, ...] from the browser, each really a picture. */
export async function readReferences(raw: unknown, most: number): Promise<Picture[] | null> {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > most) return null;
  const out: Picture[] = [];
  for (const r of raw) {
    const m = typeof r === "string" && r.length <= 2_400_000 ? /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(r) : null;
    if (!m) return null;
    try { out.push(await forModel(Buffer.from(m[1], "base64"), 1536)); } catch { return null; }
  }
  return out;
}
