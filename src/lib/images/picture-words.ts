import type { PictureStyle } from "@/lib/images/picture-models";

/**
 * WHAT A PICTURE'S MODEL IS TOLD, for the Image tool on the approved screen
 * (lib/images/picture-models.ts chooses the model). The person's own words are kept
 * whole and last; what stands round them is here.
 *
 * NO WORDS ARE EVER PAINTED by the model: a title, a price or a logo is a layer on top
 * (lib/images/layers.ts), typed by the person, in letters that are right in Greek.
 *
 * Pure: scripts/tests/image-stage.test.mjs runs it.
 */
const NO_WORDS = "Do not draw any letters, words, numbers, logos, watermarks or signatures anywhere in the picture.";
const STYLE: Record<PictureStyle, string> = {
  realistic: "It must look like a real photograph taken by a professional: real light, real materials and textures, true perspective and depth of field, small natural imperfections. Nothing glossy, plastic or computer-made.",
  ai: "A polished digital artwork: a clear idea, strong composition, rich colour and light.",
};
const DIRECTIONS = ["The most direct reading of the description.", "A different composition and camera angle.", "A different light and mood of colour.", "A bolder, less expected interpretation."];

export function makePrompt(p: { description: string; style: PictureStyle; index: number; count: number; references: number; colours?: readonly string[]; ad?: boolean }): string {
  return [
    p.count > 1 ? `Create one image. Version ${p.index + 1} of ${p.count}. ${DIRECTIONS[p.index % DIRECTIONS.length]}` : "Create one image.",
    STYLE[p.style],
    NO_WORDS,
    ...(p.references > 0 ? [`${p.references === 1 ? "A reference picture is" : `${p.references} reference pictures are`} given. The product, object or invented character in ${p.references === 1 ? "it" : "them"} must be exactly the same one in the new image: shape, proportions, colours, materials and details. Everything else follows the description.`] : []),
    ...(p.ad ? ["It is an advertising photograph of the product in the reference picture: the product is the hero, in a believable setting that suits it, with calm empty space in the upper third where words will be set later."] : []),
    ...(p.colours && p.colours.length > 0 ? [`Where it is natural, let these brand colours be present in the setting: ${p.colours.join(", ")}.`] : []),
    "",
    "Description:",
    p.description,
  ].join("\n");
}

export const changePrompt = (instruction: string) =>
  ["Change this image as follows, and change nothing else: keep the composition, the subject, the style and the colours wherever the request does not touch them.", NO_WORDS, "", "Change:", instruction].join("\n");

export const areaPrompt = (instruction: string) =>
  [
    "Two images are given. The first is the picture. The second is the same picture with one area painted over in bright magenta.",
    "Return the first picture with the request carried out inside that area only. Outside the area every detail stays exactly as it is in the first picture, at the same size and position. No magenta may be left anywhere.",
    "What is new must match the picture's own light, shadows, perspective, grain and colours.",
    NO_WORDS,
    "",
    "Request for the area:",
    instruction,
  ].join("\n");

export const backgroundPrompt = (instruction: string) =>
  ["Replace only the background of this image. The main subject stays exactly as it is: same shape, position, size, colours and details. Light and shadow where the subject meets the new background must be believable.", NO_WORDS, "", "New background:", instruction].join("\n");

/** For a model that returns real transparency. Naming a checkerboard or a plain colour here would paint one. */
export const CUTOUT_PROMPT = "The main subject of this image, isolated on a transparent background. The subject stays exactly as it is: same shape, position, size, colours and details, with clean natural edges. No shadow.";
/** For one that does not: a colour the subject does not have, taken out afterwards (lib/images/picture-pixels.ts). */
export const keyedPrompt = (colour: string) =>
  `Replace the whole background of this image with one flat, even ${colour}, with no shadow, gradient, texture or reflection. The main subject stays exactly as it is: same shape, position, size, colours and details, with clean sharp edges. None of that colour may fall on the subject.`;

export const LARGER_PROMPT = "Reproduce this exact image at the highest resolution and detail. Do not change the composition, the subject, the colours, the style or anything in it.";
