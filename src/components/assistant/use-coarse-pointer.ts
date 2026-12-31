"use client";

import { useSyncExternalStore } from "react";

/** A phone or a tablet, by its pointer. There, listening while speaking cuts the sound off. */
const QUERY = "(pointer: coarse)";
const follow = (changed: () => void) => {
  const m = window.matchMedia(QUERY);
  m.addEventListener("change", changed);
  return () => m.removeEventListener("change", changed);
};
export function useCoarsePointer(): boolean {
  return useSyncExternalStore(follow, () => window.matchMedia(QUERY).matches, () => false);
}
