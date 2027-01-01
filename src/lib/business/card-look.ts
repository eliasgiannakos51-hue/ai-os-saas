import { contrastRatio } from "@/lib/contrast";

/** What a colour starts as before it is chosen: the first, the second and the third. */
export const FIRST_COLOUR = ["#1d4ed8", "#f2c230", "#111318"] as const;
/** The card's one colour and what is written on it: the business's own, and ink that can be read on it (4.5 to 1 is WCAG 1.4.3). Pure. */
export function cardLook(colours: readonly string[]): { accent: string; ink: string } {
  const accent = colours[0] ?? "#1c2434";
  return { accent, ink: contrastRatio("#ffffff", accent) >= 4.5 || contrastRatio("#ffffff", accent) >= contrastRatio("#111318", accent) ? "#ffffff" : "#111318" };
}
/** Where the address is, in the map of whoever opens it. A link and never a map inside the page: nobody is followed for reading an address. */
export const mapHref = (name: string, address: string): string => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([name, address].filter(Boolean).join(", "))}`;
export const callHref = (phone: string): string => `tel:${phone.replace(/[^\d+]/g, "")}`;
