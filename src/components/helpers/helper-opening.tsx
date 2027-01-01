"use client";

import { Earth } from "@/components/brand/earth";
import type { HelperSeen } from "@/lib/helpers/helper";

/**
 * A talk with a helper of one's own, before its first word: its name where the greeting is, and the
 * questions the person wrote for it: one is sent as it is, and one that ends with «:» waits in the field
 * for what goes after it. The Chat with nobody chosen stays as the owner asked (the
 * earth, the greeting and the field: components/chat/chat-workspace.tsx).
 */
export function HelperOpening({ helper, disabled, onAsk }: { helper: HelperSeen; disabled: boolean; onAsk: (ask: string) => void }) {
  return (
    <div data-testid="helper-opening" className="mx-auto flex min-h-full max-w-md flex-col items-center justify-end pb-2 text-center">
      <Earth variant="small" px={96} />
      <h1 className="mt-4 break-words text-2xl font-semibold tracking-tight text-foreground">{helper.name}</h1>
      {helper.asks.length > 0 && (
        <ul className="mt-4 flex flex-wrap justify-center gap-2" data-testid="helper-asks">
          {helper.asks.map((ask) => <li key={ask}><button type="button" onClick={() => onAsk(ask)} disabled={disabled} className="min-h-[44px] rounded-item bg-panel px-3.5 py-2 text-sm text-foreground hover:bg-panel-hover disabled:opacity-50">{ask}</button></li>)}
        </ul>
      )}
    </div>
  );
}
