"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { readTask, type AssistantTask } from "@/lib/assistant/tasks";

/**
 * THE ASSISTANT'S TASKS, IN THE ACCOUNT — or on this device until the account
 * can hold them. api/assistant/tasks answers "not_ready" while its table is
 * missing (supabase/migrations/20261231000000_assistant_tasks.sql is pasted by
 * hand): then they live in the browser, `where` says so on the card, and the
 * first visit after the table exists moves them over, one by one, removing
 * from the device only what the account confirmed.
 */
const KEY = "ionexa.assistant.tasks";

function onDevice(): AssistantTask[] {
  try { return (JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown[]).map(readTask).filter((x): x is AssistantTask => x !== null); }
  catch { return []; }
}
function keepOnDevice(list: AssistantTask[]) {
  try { if (list.length > 0) localStorage.setItem(KEY, JSON.stringify(list)); else localStorage.removeItem(KEY); }
  catch { /* a private window keeps them until it closes */ }
}

async function call(method: string, body?: unknown, query = ""): Promise<{ ok: boolean; code?: string; task?: unknown; tasks?: unknown[] }> {
  try {
    const res = await fetch(`/api/assistant/tasks${query}`, { method, ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
    return ((await res.json().catch(() => null)) as { ok: boolean } | null) ?? { ok: false, code: "failed" };
  } catch { return { ok: false, code: "offline" }; }
}

export function useTasks() {
  const [tasks, setTasks] = useState<AssistantTask[]>([]);
  const [where, setWhere] = useState<"loading" | "account" | "device">("loading");
  const listRef = useRef(tasks);
  listRef.current = tasks;
  const whereRef = useRef(where);
  whereRef.current = where;

  useEffect(() => {
    let live = true;
    void (async () => {
      const here = onDevice();
      const got = await call("GET");
      if (!live) return;
      if (!got.ok) { setTasks(here); setWhere("device"); return; }
      let list = (got.tasks ?? []).map(readTask).filter((x): x is AssistantTask => x !== null);
      const left: AssistantTask[] = [];
      for (const t of here) {
        const made = await call("POST", { title: t.title, dueAt: t.dueAt, timed: t.timed, done: t.done });
        const task = made.ok ? readTask(made.task) : null;
        if (task) list = [task, ...list]; else left.push(t);
      }
      keepOnDevice(left);
      if (!live) return;
      setTasks([...left, ...list]);
      setWhere("account");
    })();
    return () => { live = false; };
  }, []);

  const change = useCallback((next: AssistantTask[]) => {
    listRef.current = next;
    setTasks(next);
    if (whereRef.current !== "account") keepOnDevice(next);
  }, []);

  /** Added at once on the screen; false when the account refused it, and then it is kept on the device. */
  const add = useCallback(async (title: string, due: Date | null, timed: boolean): Promise<boolean> => {
    const task: AssistantTask = { id: `d-${crypto.randomUUID()}`, title: title.trim(), dueAt: due ? due.toISOString() : null, timed, done: false, createdAt: new Date().toISOString() };
    if (!task.title) return false;
    change([task, ...listRef.current]);
    if (whereRef.current !== "account") return true;
    const made = await call("POST", task);
    const saved = made.ok ? readTask(made.task) : null;
    if (saved) { change(listRef.current.map((t) => (t.id === task.id ? saved : t))); return true; }
    keepOnDevice([task, ...onDevice()]);
    return false;
  }, [change]);

  const toggle = useCallback(async (id: string) => {
    const now = listRef.current.find((t) => t.id === id);
    if (!now) return;
    const set = (done: boolean) => change(listRef.current.map((t) => (t.id === id ? { ...t, done } : t)));
    set(!now.done);
    if (whereRef.current === "account" && !id.startsWith("d-") && !(await call("PATCH", { id, done: !now.done })).ok) set(now.done);
  }, [change]);

  const remove = useCallback(async (id: string) => {
    const before = listRef.current;
    change(before.filter((t) => t.id !== id));
    if (whereRef.current === "account" && !id.startsWith("d-") && !(await call("DELETE", undefined, `?id=${encodeURIComponent(id)}`)).ok) change(before);
  }, [change]);

  return { tasks, where, add, toggle, remove };
}
