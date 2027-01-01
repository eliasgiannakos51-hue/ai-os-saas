"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { foldWord } from "@/lib/skills/use";

/**
 * «/» IN THE CHAT'S FIELD: the skills by name (the owner's «29. SKILLS», part 4: «ή με /όνομα»).
 * They are asked for the first time a «/» is typed and not before, so an ordinary message costs
 * the page nothing. Up, down, Enter, Tab or a press; Escape leaves the «/» as it was typed.
 */
type Named = { id: string; name: string; whenUsed: string };
export function useSlash(on: boolean, text: string) {
  const [all, setAll] = useState<Named[] | null>(null), [at, setAt] = useState(0), [shut, setShut] = useState(""), asked = useRef(false);
  const open = on && /^\/[^\n]{0,60}$/.test(text) && shut !== text;
  useEffect(() => {
    if (!open || asked.current) return;
    asked.current = true;
    fetch("/api/skills").then((r) => r.json()).then((d) => setAll(d?.ok ? d.skills : [])).catch(() => { asked.current = false; });
  }, [open]);
  const typed = foldWord(text.slice(1).trim());
  const found = open && all ? all.filter((s) => foldWord(s.name).includes(typed)).slice(0, 8) : [];
  // Its whole name and a space: it is chosen, and the rest is the message.
  const list = found.some((s) => foldWord(text.slice(1)).startsWith(`${foldWord(s.name)} `)) ? [] : found;
  useEffect(() => setAt(0), [typed]);
  return { list, at: Math.min(at, Math.max(0, list.length - 1)), move: (by: number) => setAt((n) => (n + by + list.length) % Math.max(1, list.length)), close: () => setShut(text), none: open && all !== null && all.length === 0 };
}

export function SlashList({ list, at, onPick }: { list: Named[]; at: number; onPick: (s: Named) => void }) {
  const t = useTranslations("dashboard.skills");
  if (list.length === 0) return null;
  return (
    <ul role="listbox" id="skill-slash" aria-label={t("name")} data-testid="skill-slash" className="surface-tight absolute inset-x-0 bottom-full z-30 mb-2 max-h-72 overflow-y-auto !p-1">
      {list.map((s, i) => (
        <li key={s.id} id={`skill-slash-${i}`} role="option" aria-selected={i === at} onPointerDown={(e) => { e.preventDefault(); onPick(s); }} className={`flex min-h-[44px] cursor-pointer flex-col justify-center rounded-item px-3 py-1.5 ${i === at ? "bg-panel-hover" : ""}`}>
          <span className="text-sm text-foreground">/{s.name}</span>
          {s.whenUsed && <span className="text-[12px] leading-snug text-muted">{s.whenUsed}</span>}
        </li>
      ))}
    </ul>
  );
}
