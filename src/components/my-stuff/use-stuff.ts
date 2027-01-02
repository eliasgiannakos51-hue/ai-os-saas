"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useCredits } from "@/components/credits/credits-context";
import { WorkController } from "@/lib/work/client";
import { BUCKET_KINDS, type MyStuffBucket } from "@/lib/my-stuff/buckets";
import type { MyStuffItem } from "@/lib/my-stuff/load";
import type { InProjects } from "@/lib/my-stuff/projects-of";
import type { MyStuffKind } from "@/lib/my-stuff/sources";
import type { MyStuffCitation, MyStuffSession } from "@/lib/my-stuff/types";

export type StuffStart = { items: MyStuffItem[]; failed: MyStuffKind[]; inProjects: InProjects; query: string; sessions: MyStuffSession[] };
export type Answer = { question: string; text: string; citations: MyStuffCitation[] };

/**
 * The list of My Stuff, kept in step with what is typed and picked, and the asking of it.
 * The same two requests as the screen before it (api/my-stuff/browse and api/my-stuff/ask):
 * typing narrows the list and costs nothing, asking is a press of its own.
 */
export function useStuff(start: StuffStart) {
  const t = useTranslations("dashboard.myStuff.errors");
  const { refresh } = useCredits();
  const [items, setItems] = useState(start.items);
  const [failed, setFailed] = useState(start.failed);
  const [inProjects, setInProjects] = useState(start.inProjects);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState(start.query);
  const [bucket, setBucket] = useState<MyStuffBucket | null>(null);
  const [project, setProject] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [sessions, setSessions] = useState(start.sessions);
  const session = useRef<string | null>(null);

  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const stop = new AbortController();
    const wait = setTimeout(() => {
      setLoading(true);
      const at = new URLSearchParams({ projects: "1" });
      if (query.trim()) at.set("q", query.trim());
      if (bucket) for (const kind of BUCKET_KINDS[bucket]) at.append("kind", kind);
      if (project) at.set("project", project);
      fetch(`/api/my-stuff/browse?${at}`, { signal: stop.signal })
        .then((r) => r.json())
        .then((data: { ok?: boolean; items?: MyStuffItem[]; failed?: MyStuffKind[]; inProjects?: InProjects }) => {
          if (!data.ok) return;
          setItems(data.items ?? []);
          setFailed(data.failed ?? []);
          if (data.inProjects) setInProjects(data.inProjects);
        })
        // The list that was there stays: a read that failed is not an empty account.
        .catch(() => undefined)
        .finally(() => { if (!stop.signal.aborted) setLoading(false); });
    }, 180);
    return () => { clearTimeout(wait); stop.abort(); };
  }, [query, bucket, project, round]);

  function refusal(code: unknown): string {
    switch (code) {
      case "empty": return t("empty");
      case "too_long": return t("tooLong");
      case "insufficient_credits": case "reserve_failed": return t("insufficient");
      case "rate_limited": case "bypass_ceiling": return t("rateLimited");
      case "ai_unavailable": return t("unavailable");
      case "stopped": return t("stopped");
      default: return t("failed");
    }
  }
  async function ask(question: string) {
    if (asking || !question.trim()) return;
    setAsking(true);
    setProblem(null);
    const work = new WorkController();
    try {
      const res = await fetch("/api/my-stuff/ask", { method: "POST", headers: work.headers({ "Content-Type": "application/json" }), signal: work.signal, body: JSON.stringify({ question: question.trim(), sessionId: session.current }) });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; sessionId?: string; answer?: string; citations?: MyStuffCitation[] } | null;
      void refresh();
      if (!res.ok || !data?.ok) { setProblem(refusal(data?.error)); return; }
      const made = { question: question.trim(), text: String(data.answer ?? ""), citations: data.citations ?? [] }, id = data.sessionId ?? null;
      setAnswer(made);
      session.current = id;
      if (id) setSessions((all) => {
        const turns = [{ role: "user" as const, text: made.question }, { role: "tool" as const, text: made.text, citations: made.citations }];
        const was = all.find((s) => s.id === id);
        return was ? all.map((s) => (s.id === id ? { ...s, turns: [...s.turns, ...turns] } : s)) : [{ id, title: made.question.slice(0, 120), turns }, ...all];
      });
    } catch {
      setProblem(t("offline"));
    } finally {
      setAsking(false);
    }
  }

  return {
    items, failed, inProjects, loading, query, setQuery, bucket, setBucket, project, setProject, refresh: () => setRound((n) => n + 1),
    /** It was deleted: out of the list at once, and the list is read again. */
    gone: (key: string) => { setItems((all) => all.filter((i) => i.key !== key)); setRound((n) => n + 1); },
    ask, asking, problem, answer, sessions,
    /** The answer is put away, and the next question is a new conversation. */
    dismiss: () => { setAnswer(null); setProblem(null); session.current = null; },
    /** An earlier conversation, opened at its last answer; what is asked next goes on with it. */
    reopen: (id: string) => {
      const was = sessions.find((s) => s.id === id), last = was?.turns.findLast((x) => x.role === "tool"), asked = was?.turns.findLast((x) => x.role === "user");
      if (!was || !last) return;
      session.current = id;
      setProblem(null);
      setAnswer({ question: asked?.text ?? was.title, text: last.text, citations: last.citations ?? [] });
    },
  };
}
