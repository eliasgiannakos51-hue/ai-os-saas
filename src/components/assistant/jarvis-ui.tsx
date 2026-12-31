"use client";

import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

/** The Assistant's few shapes, once (styles: src/app/assistant.css). */

export function Card({ title, Icon, aside, children, className = "", testid }: { title?: string; Icon?: LucideIcon; aside?: ReactNode; children: ReactNode; className?: string; testid?: string }) {
  return (
    <section className={`jv-card min-w-0 p-4 ${className}`} data-testid={testid}>
      {title && (
        <header className="mb-3 flex items-center gap-2.5">
          {Icon && <Icon className="jv-main h-[18px] w-[18px] shrink-0" aria-hidden="true" />}
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold">{title}</h2>
          {aside}
        </header>
      )}
      {children}
    </section>
  );
}

const RADIUS = 36;
const AROUND = 2 * Math.PI * RADIUS;
/** A part of a whole as a ring; `part` 0..1, or null when there is nothing to measure. */
export function Ring({ part, value, label }: { part: number | null; value: string; label: string }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-1" role="img" aria-label={`${label}: ${value}`}>
      <div className="relative h-[76px] w-[76px]">
        <svg viewBox="0 0 86 86" className="jv-ring h-full w-full" aria-hidden="true">
          <circle cx="43" cy="43" r={RADIUS} />
          {part !== null && <circle cx="43" cy="43" r={RADIUS} strokeDasharray={AROUND} strokeDashoffset={AROUND * (1 - Math.min(1, Math.max(0.004, part)))} />}
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-[13px] font-semibold tabular-nums">{value}</span>
      </div>
      <span className="jv-soft max-w-full truncate text-xs">{label}</span>
    </div>
  );
}

export function Bar({ part, label }: { part: number; label: string }) {
  const pct = Math.round(Math.min(1, Math.max(0, part)) * 100);
  return (
    <div className="jv-bar h-1.5 w-full" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div className="jv-fill" style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Chip({ onClick, children, active = false, testid, disabled }: { onClick: () => void; children: ReactNode; active?: boolean; testid?: string; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={active || undefined} data-testid={testid} className={`jv-raised jv-press inline-flex min-h-[44px] items-center gap-2 rounded-item px-3.5 text-sm disabled:opacity-50 ${active ? "jv-on" : ""}`}>
      {children}
    </button>
  );
}

export function Page({ title, hint, children, aside }: { title: string; hint?: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">{title}</h1>
          {hint && <p className="jv-soft mt-1 max-w-2xl text-sm">{hint}</p>}
        </div>
        {aside}
      </div>
      {children}
    </div>
  );
}
