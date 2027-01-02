"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CostEstimateHint } from "@/components/credits/cost-estimate";
import { useCredits } from "@/components/credits/credits-context";
import { useCostEstimate } from "@/components/credits/use-cost-estimate";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import type { Proposal } from "@/lib/team/proposal";
import { WorkController } from "@/lib/work/client";

/** What one more proposal is about to cost, and that it changes nothing by itself: said before the comment is sent. */
export function ProposalPrice({ chars, words }: { chars: number; words: number }) {
  const t = useTranslations("teamTalk"), { credits } = useCostEstimate("documentEdit", { inputChars: chars + words });
  return <div data-testid="team-proposal-price" className="mt-1 text-[13px] text-muted"><p>{t("proposal.hint")}</p><CostEstimateHint credits={credits} /></div>;
}

/** «@Ionexa» IN A COMMENT (docs/QUEUE.md CO51.3; lib/team/proposal.ts): the section as it would be, under the words that asked for it. Whoever has the document puts it in; until then nothing has changed. */
export function TeamProposal({ item, id, first, mine, chars, has, by, mayLeave, start, onUsed }: { item: string; id: string; first: Proposal | null; mine: boolean; chars: number; /** The one who reads this has the document. */ has: boolean; by: string; mayLeave: boolean; /** Just written: it starts by itself, with the price already said. */ start: boolean; onUsed: () => void }) {
  const t = useTranslations("teamTalk"), router = useRouter(), { reportUsage } = useCredits(), abortRef = useRef<WorkController | null>(null);
  const [proposal, setProposal] = useState(first), [busy, setBusy] = useState(false), [said, setSaid] = useState<string | null>(null), started = useRef(false);
  const why = (code: unknown) => (code === "changed" ? t("proposal.changed") : code === "insufficient_credits" ? t("proposal.noCredits") : code === "not_included" ? t("proposal.notIncluded") : code === "rate_limited" ? t("tooMany") : code === "already" ? t("proposal.already") : t("failed"));
  const ask = (method: "POST" | "PATCH", body: Record<string, unknown>, controller?: WorkController) => fetch("/api/team/comments/proposal", { method, headers: controller ? controller.headers({ "Content-Type": "application/json" }) : { "Content-Type": "application/json" }, signal: controller?.signal, body: JSON.stringify({ item, id, ...body }) }).then((r) => r.json()).catch(() => null);

  async function write() {
    if (busy) return;
    const controller = new WorkController();
    abortRef.current = controller;
    setBusy(true); setSaid(null);
    const d = await ask("POST", {}, controller);
    setBusy(false);
    if (controller.signal.aborted) return;
    void reportUsage(d);
    if (d?.ok) setProposal(d.proposal as Proposal);
    else setSaid(why(d?.code));
  }
  async function decide(use: boolean) {
    setBusy(true); setSaid(null);
    const d = await ask("PATCH", { use });
    setBusy(false);
    if (!d?.ok) { setSaid(why(d?.code)); return; }
    setProposal((p) => p && { ...p, state: use ? "used" : "left" });
    if (use) { onUsed(); router.refresh(); }
  }
  useEffect(() => {
    if (!start || started.current) return;
    started.current = true;
    void write();
    // Once, when the comment has just been kept: what it asks is in it, and does not change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start]);
  if (!proposal && !mine) return null;
  return (
    <div data-testid="team-proposal" data-state={proposal?.state ?? (busy ? "writing" : "none")} className="mt-2 rounded-item bg-panel-hover p-3">
      {!proposal ? (
        busy ? (
          <div className="flex flex-wrap items-center gap-2"><span className="inline-flex items-center gap-2 text-sm text-muted"><ThinkingIndicator size="sm" />{t("proposal.writing")}</span><button type="button" data-testid="team-proposal-stop" onClick={() => abortRef.current?.stop()} className="btn-quiet">{t("proposal.stop")}</button></div>
        ) : <><button type="button" data-testid="team-proposal-write" onClick={() => void write()} className="btn-outline">{t("proposal.write")}</button><ProposalPrice chars={chars} words={0} /></>
      ) : (
        <>
          <p className="text-[13px] font-semibold text-foreground">{t("proposal.title")}</p>
          <div data-testid="team-proposal-words" className="client-words mt-2 max-h-96 overflow-y-auto break-words text-sm text-body" dangerouslySetInnerHTML={{ __html: proposal.html }} />
          {proposal.state === "open" ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {has ? <button type="button" disabled={busy} data-testid="team-proposal-use" onClick={() => void decide(true)} className="btn-outline">{busy && <ThinkingIndicator size="sm" />}{t("proposal.use")}</button> : <p className="text-[13px] text-muted">{t("proposal.waits", { name: by || t("somebody") })}</p>}
              {mayLeave && <button type="button" disabled={busy} data-testid="team-proposal-leave" onClick={() => void decide(false)} className="btn-quiet">{t("proposal.leave")}</button>}
            </div>
          ) : <p data-testid="team-proposal-done" className="mt-2 text-[13px] text-muted">{proposal.state === "used" ? t("proposal.used") : t("proposal.left")}</p>}
        </>
      )}
      {said && <p role="alert" data-testid="team-proposal-said" className="mt-2 text-sm text-warning">{said}</p>}
    </div>
  );
}
