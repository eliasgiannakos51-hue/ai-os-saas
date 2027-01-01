"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type HandSaving = "saved" | "saving" | "failed" | null;

/**
 * WHAT IS CHANGED BY HAND IS SAVED BY ITSELF, a moment after the last change,
 * for every tool that lets the work be typed on where it stands (Slides,
 * Document, Posts, Research).
 *
 * `now()` sends what is waiting and answers whether the account has what the
 * screen shows: a change by words, a download and going back to a version all
 * wait for it, because each of them reads the stored row. One save at a time,
 * in order. One that fails stays waiting, so the next of any of those sends it
 * again; leaving the page sends it too.
 */
export function useHandSave<T>(send: (id: string, value: T) => Promise<boolean>, afterMs = 600): {
  saving: HandSaving;
  later: (id: string, value: T) => void;
  now: () => Promise<boolean>;
  clear: () => void;
} {
  const [saving, setSaving] = useState<HandSaving>(null);
  const waiting = useRef<{ id: string; value: T } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const run = useRef<Promise<boolean>>(Promise.resolve(true));
  const sender = useRef(send);
  sender.current = send;

  const now = useCallback((): Promise<boolean> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    run.current = run.current.then(async () => {
      const job = waiting.current;
      if (!job) return true;
      waiting.current = null;
      setSaving("saving");
      const ok = await sender.current(job.id, job.value).catch(() => false);
      if (!ok) {
        waiting.current ??= job;
        setSaving("failed");
        return false;
      }
      if (!waiting.current) setSaving("saved");
      return true;
    });
    return run.current;
  }, []);

  const later = useCallback(
    (id: string, value: T) => {
      waiting.current = { id, value };
      setSaving("saving");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void now(), afterMs);
    },
    [now, afterMs]
  );

  useEffect(() => {
    const go = () => { if (waiting.current) void now(); };
    window.addEventListener("pagehide", go);
    return () => {
      window.removeEventListener("pagehide", go);
      go();
    };
  }, [now]);

  return { saving, later, now, clear: useCallback(() => setSaving(null), []) };
}
