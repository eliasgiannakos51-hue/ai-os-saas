/** In the browser: a picture ready to be drawn on a canvas, and the page's own letters for what is written on it. Used by the Image screen (components/images/picture-view.tsx) and by a customer's page (components/client-link/client-page.tsx). */
export const pictureFont = () => getComputedStyle(document.body).fontFamily;

export function loadPicture(url: string): Promise<HTMLImageElement> {
  return new Promise((done, bad) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => done(img);
    img.onerror = () => bad(new Error("picture"));
    img.src = url;
  });
}
