import "server-only";
import { CostAccumulator } from "@/lib/billing/cost-accumulator";
import { BACKDROPS, PRESENTERS, type Avatar, type Backdrop, type Presenter } from "@/lib/footage/speech";
import { presenterPicture } from "@/lib/footage/words";
import type { Ratio } from "@/lib/footage/plan";
import { markAiMade } from "@/lib/images/ai-mark";
import { readPicture, storePicture } from "@/lib/images/image-access";
import { makePicture, pictureKeys } from "@/lib/images/make-picture";
import { makeSteps } from "@/lib/images/picture-models";
import { forModel } from "@/lib/images/picture-pixels";
import { logApiError } from "@/lib/log-error";

/**
 * THE READY-MADE PRESENTERS: six invented people, in front of four places, in three shapes
 * (lib/footage/speech.ts). Each picture is drawn once, the first time anybody needs it,
 * and kept for everybody: seventy-two at most, a few cents each, paid by the product.
 * The one in front of a plain wall is drawn first, and the others from it, so that a
 * presenter is the same person everywhere.
 */
const pathOf = (p: Presenter, b: Backdrop, r: Ratio) => `shared/presenters/${p}-${b}-${r.replace(":", "x")}.png`;

/** Being drawn on this server right now: whoever asks meanwhile waits for the same one. */
const drawing = new Map<string, Promise<Buffer | null>>();
function draw(p: Presenter, b: Backdrop, r: Ratio): Promise<Buffer | null> {
  const path = pathOf(p, b, r);
  const now = drawing.get(path) ?? drawOnce(p, b, r, path).finally(() => drawing.delete(path));
  drawing.set(path, now);
  return now;
}
async function drawOnce(p: Presenter, b: Backdrop, r: Ratio, path: string): Promise<Buffer | null> {
  const have = await readPicture(path);
  if (have) return have.data;
  const steps = makeSteps("high", pictureKeys());
  if (steps.length === 0) return null;
  const first = b === "plain" && r === "1:1" ? null : await draw(p, "plain", "1:1");
  const prompt = presenterPicture(PRESENTERS[p], BACKDROPS[b], r);
  const made = await makePicture(steps, { prompt: first ? `${prompt}\nThe person is exactly the one in the given picture: the same face, hair and clothes.` : prompt, images: first ? [await forModel(first, 1024)] : [], aspect: r }, new CostAccumulator());
  if (!made.ok) { logApiError("presenters", new Error(made.detail), { presenter: p }); return null; }
  const data = Buffer.from(markAiMade(made.data));
  // Somebody else may have drawn the same one meanwhile: the last one stays, and it is the same person.
  return (await storePicture(path, data, made.mime, true)) ? data : null;
}
/** Where the picture of this presenter is, drawn if it was not yet. */
export async function presenterPath(a: Pick<Avatar, "presenter" | "backdrop" | "ratio">): Promise<string | null> {
  return (await draw(a.presenter, a.backdrop, a.ratio)) ? pathOf(a.presenter, a.backdrop, a.ratio) : null;
}
/** The same, small, for the screen. */
export async function presenterView(p: Presenter, b: Backdrop, r: Ratio, side: number): Promise<Buffer | null> {
  const data = await draw(p, b, r);
  return data ? (await forModel(data, side)).data : null;
}
