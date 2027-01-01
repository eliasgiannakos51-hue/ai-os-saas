import "server-only";
import { logApiError } from "@/lib/log-error";
import { createAdminClient } from "@/lib/supabase/admin";
import { cleanSkill } from "@/lib/skills/write";
import { readSkillToken } from "@/lib/skills/share";
import type { SkillBody } from "@/lib/skills/types";

/**
 * What a shared link shows: the name, when it is for and its steps, and nothing about whose it
 * is. Read past RLS, because the reader is another person and the link is the permission; cleaned
 * again on the way out, so nothing that was written before the cleaning existed leaves by it.
 */
export async function sharedSkill(token: unknown): Promise<SkillBody | null> {
  const id = readSkillToken(token);
  if (!id) return null;
  const { data, error } = await createAdminClient().from("user_skills").select("name, when_used, steps").eq("id", id).maybeSingle();
  if (error) { logApiError("skills:shared", error); return null; }
  return data ? (cleanSkill({ name: data.name, whenUsed: data.when_used, steps: data.steps })?.body ?? null) : null;
}
