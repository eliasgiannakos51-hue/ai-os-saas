import { useEffect } from "react";

/** One thing opened as the screen arrives, when its address names it (`?record=`, lib/my-stuff/sources.ts). Once: what the person opens next is theirs. */
export function useOpenRecord(id: string | null | undefined, open: (id: string) => unknown): void {
  useEffect(() => {
    if (id) void open(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
