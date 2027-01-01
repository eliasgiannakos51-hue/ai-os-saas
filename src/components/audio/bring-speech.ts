"use client";

import type { SpeechProject } from "@/components/audio/audio-stage";
import { joinMp3 } from "@/lib/footage/mp3";
import { gapAfter, spokenOf } from "@/lib/footage/speech";

/** A voice-over or a podcast of the person's own as one file, for another tool that was sent it (Editing). Null when it is not there, or not spoken yet. */
export async function bringSpeech(id: string): Promise<File | null> {
  try {
    const data = (await fetch(`/api/speech/${encodeURIComponent(id)}`).then((r) => r.json())) as { ok?: boolean; project?: SpeechProject };
    if (!data.ok || !data.project) return null;
    const { plan, takes, title } = data.project;
    const spoken = spokenOf(plan, takes);
    const lines = await Promise.all(plan.lines.map(async (l, i) => { const url = spoken.get(l.id)?.url; return url ? { bytes: new Uint8Array(await (await fetch(url)).arrayBuffer()), gapMs: gapAfter(plan, i) } : null; }));
    const bytes = joinMp3(lines.filter((x): x is NonNullable<typeof x> => x !== null), title);
    return bytes && lines.some(Boolean) ? new File([bytes], `${title}.mp3`, { type: "audio/mpeg" }) : null;
  } catch {
    return null;
  }
}
