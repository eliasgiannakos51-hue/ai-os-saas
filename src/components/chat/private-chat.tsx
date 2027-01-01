"use client";

import { useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ToolShell, type ShellTurn } from "@/components/shell/tool-shell";
import { MessageContent } from "@/components/chat/message-content";
import { useCredits } from "@/components/credits/credits-context";
import { CostEstimateHint } from "@/components/credits/cost-estimate";
import { estimateForAction } from "@/lib/billing/estimate";
import { DEFAULTS } from "@/lib/billing/pricing-config";
import { MAX_PRIVATE_WORDS, PRIVATE_MODEL, fitPrivate, type PrivateTurn } from "@/lib/chat/private";
import { WorkController, stopWork } from "@/lib/work/client";

/** A PRIVATE TALK (docs/QUEUE.md PAR-10; the switch "private-chat"; lib/chat/private.ts). What is said lives in this page's memory alone: nothing of it goes to the browser's storage, to the address, or to a table of ours. */
export function PrivateChat() {
  const t = useTranslations("privateChat"), locale = useLocale(), { accountCreditPriceEur, planSlug, refresh, reportUsage } = useCredits();
  const [talk, setTalk] = useState<(PrivateTurn & { id: number; trouble?: boolean })[]>([]), [sending, setSending] = useState(false), [length, setLength] = useState(0);
  const abortRef = useRef<WorkController | null>(null), count = useRef(0);
  const add = (turn: PrivateTurn & { trouble?: boolean }) => setTalk((all) => [...all, { ...turn, id: count.current++ }]);

  async function send(words: string) {
    const text = words.trim();
    if (!text || sending) return;
    if (text.length > MAX_PRIVATE_WORDS) return add({ role: "assistant", text: t("tooLong"), trouble: true });
    // What went wrong is for the person to read, and is never sent as something that was said.
    const said = fitPrivate([...talk.filter((x) => !x.trouble), { role: "user", text }]), controller = new WorkController();
    add({ role: "user", text }); setSending(true); abortRef.current = controller;
    try {
      const d = await fetch("/api/chat/private", { method: "POST", headers: controller.headers({ "Content-Type": "application/json" }), signal: controller.signal, body: JSON.stringify({ talk: said.map(({ role, text: words }) => ({ role, text: words })), locale }) }).then((r) => r.json());
      if (d?.creditsCharged !== undefined) void reportUsage(d);
      if (d?.ok) add({ role: "assistant", text: String(d.answer) });
      else add({ role: "assistant", trouble: true, text: d?.code === "insufficient_credits" ? t("noCredits") : d?.code === "rate_limited" ? t("busy") : d?.code === "stopped" ? t("stopped") : t("failed") });
    } catch {
      add({ role: "assistant", trouble: true, text: controller.signal.aborted ? t("stopped") : t("failed") });
    } finally {
      setSending(false); abortRef.current = null; void refresh();
    }
  }

  const sofar = talk.reduce((n, x) => n + x.text.length, 0);
  const estimate = useMemo(() => estimateForAction("chatMessage", { model: PRIVATE_MODEL, inputChars: 9_000 + sofar + length, planSlug }, DEFAULTS, accountCreditPriceEur ?? undefined), [sofar, length, planSlug, accountCreditPriceEur]);
  const turns: ShellTurn[] = talk.map((x) => (x.role === "user" || x.trouble ? { id: `p${x.id}`, role: x.role === "user" ? "user" : "tool", text: x.text } : { id: `p${x.id}`, role: "tool", text: "", extra: <div data-testid="private-answer"><MessageContent content={x.text} /></div> }));
  return (
    <ToolShell
      name={t("title")}
      turns={turns}
      placeholder={t("placeholder")}
      sending={sending}
      onSend={(text) => void send(text)}
      onStop={() => stopWork(abortRef.current)}
      onLengthChange={setLength}
      empty={{ heading: t("heading"), why: t("why"), examples: [{ key: "salary", label: t("examples.salary") }, { key: "partner", label: t("examples.partner") }, { key: "worry", label: t("examples.worry") }] }}
      footer={talk.length > 0 && !sending ? (
        <div className="flex flex-wrap items-center gap-x-4">
          <button type="button" data-testid="private-again" onClick={() => setTalk([])} className="inline-flex min-h-[44px] items-center text-sm text-muted underline underline-offset-4 hover:text-foreground">{t("again")}</button>
          {length > 0 && <CostEstimateHint credits={estimate.estimatedCredits} />}
        </div>
      ) : length > 0 && !sending ? <CostEstimateHint credits={estimate.estimatedCredits} /> : null}
    />
  );
}
