import { NextResponse } from "next/server";
import { normaliseTeam } from "@/lib/agents/agent-team";
import { isFeatureOn } from "@/lib/flags/flags";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { resolveEffectivePlanSlug } from "@/lib/billing/credits";
import { maxAgentsForAccount } from "@/lib/agents/agent-limits";
import { checkAgentActivationCap } from "@/lib/agents/agent-cap";
import {
  AGENT_LIMITS,
  sanitiseAgentText,
  isAgentOutputFormat,
  isAgentDeliveryMethod,
  type UserAgent,
} from "@/lib/agents/agent-config";
import { resolveDeliveryOwnership } from "@/lib/agents/delivery-ownership";
import { resolveDeliveryTarget } from "@/lib/agents/delivery-channels";
import { validateAgentCron, isValidTimeZone, nextRunAt, UNSCHEDULABLE_MESSAGE } from "@/lib/agents/cron-expression";

export const dynamic = "force-dynamic";

// Pause / resume / edit / delete for one agent.
//
// OWNERSHIP, not just authentication: every read below goes through the
// user-scoped client, so RLS (select_own_user_agents) scopes it to the
// caller's own rows, and every write is the server's, scoped by id AND
// user_id (20261015000000_agents_websites_server_written.sql). A
// stranger's id is simply not found — there is no code path where an id
// from the request body selects the row that gets written.

type PatchBody = {
  name?: unknown;
  description?: unknown;
  prompt?: unknown;
  scheduleCron?: unknown;
  timezone?: unknown;
  status?: unknown;
  needsWebSearch?: unknown;
  outputFormat?: unknown;
  deliveryMethod?: unknown;
  deliveryTarget?: unknown;
  creditCap?: unknown;
  approvalSettings?: unknown;
  enabledToolIds?: unknown;
  /** A team (lib/agents/agent-team.ts), or null to go back to one writer. */
  team?: unknown;
};

export async function PATCH(request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const agentId = params.id;
    if (!agentId) {
      return NextResponse.json({ ok: false, error: "Missing agent id." }, { status: 400 });
    }

    let body: PatchBody;
    try {
      body = (await request.json()) as PatchBody;
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid request body." }, { status: 400 });
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ ok: false, error: "Not authenticated." }, { status: 401 });
    }

    const limited = await checkRateLimit({
      scope: "agent_update",
      identifier: user.id,
      maxAttempts: 60,
      windowMinutes: 60,
    });
    if (!limited.allowed) {
      return NextResponse.json({ ok: false, code: "rate_limited", error: "Too many changes — try again shortly." }, { status: 429 });
    }

    const { data: existing, error: fetchError } = await supabase
      .from("user_agents")
      .select("*")
      .eq("id", agentId)
      .maybeSingle();

    if (fetchError || !existing) {
      return NextResponse.json({ ok: false, error: "Agent not found." }, { status: 404 });
    }
    const agent = existing as UserAgent;

    const updates: Record<string, unknown> = {};

    if (typeof body.name === "string") {
      const name = body.name.trim();
      if (!name || name.length > AGENT_LIMITS.name) {
        return NextResponse.json({ ok: false, error: "That name isn't valid." }, { status: 400 });
      }
      updates.name = name;
    }

    if (typeof body.description === "string") {
      const description = body.description.trim();
      if (description.length > AGENT_LIMITS.description) {
        return NextResponse.json({ ok: false, error: "That description is too long." }, { status: 400 });
      }
      updates.description = description || null;
    }

    if (typeof body.prompt === "string") {
      const raw = body.prompt.trim();
      if (!raw || raw.length > AGENT_LIMITS.prompt) {
        return NextResponse.json({ ok: false, error: "That task isn't valid." }, { status: 400 });
      }
      // Re-sanitised on every edit: an override phrase added later is
      // exactly as dangerous as one present at creation.
      updates.prompt = sanitiseAgentText(raw).text.slice(0, AGENT_LIMITS.prompt);
    }

    // Anything that changes WHEN it runs has to recompute next_run_at in
    // the same write — a schedule the user changed and a next_run_at from
    // the old one is an agent that visibly fires at the wrong time.
    let scheduleChanged = false;
    let scheduleCron = agent.schedule_cron;
    let timezone = agent.timezone;

    if (typeof body.scheduleCron === "string") {
      const candidate = body.scheduleCron.trim();
      const check = validateAgentCron(candidate);
      if (!check.ok) return NextResponse.json({ ok: false, error: check.error }, { status: 400 });
      scheduleCron = candidate;
      updates.schedule_cron = candidate;
      scheduleChanged = true;
    }

    if (typeof body.timezone === "string") {
      const candidate = body.timezone.trim();
      if (!isValidTimeZone(candidate)) {
        return NextResponse.json({ ok: false, error: "That is not a recognised timezone." }, { status: 400 });
      }
      timezone = candidate;
      updates.timezone = candidate;
      scheduleChanged = true;
    }

    // Only the two states a user can choose. 'disabled' is set by the
    // system after repeated failures and is cleared by resuming, which is
    // an 'active' write — so a client can never put an agent INTO the
    // disabled state and fake a failure history.
    let statusChanged = false;
    let status = agent.status;
    if (body.status === "active" || body.status === "paused") {
      status = body.status;
      updates.status = status;
      statusChanged = true;
      // Resuming clears the streak: the user has looked at it and decided
      // it is fine, so it gets a full five attempts again rather than
      // disabling itself on the next single failure.
      if (status === "active" && agent.consecutive_failures > 0) updates.consecutive_failures = 0;
    } else if (body.status !== undefined) {
      return NextResponse.json({ ok: false, error: "Invalid status." }, { status: 400 });
    }

    // A RESUME is the same capacity event as creating a new active agent —
    // it moves a row from not-counted-as-active to counted-as-active — so
    // it goes through the identical gate api/agents/route.ts uses on
    // create. Only a genuine transition INTO active is checked: staying
    // active (no-op) or moving to paused never consumes capacity, and an
    // admin account has no cap to check against. See lib/agents/agent-cap.ts
    // for why both the active and total-row checks exist, and for the
    // known (documented, unfixed by design) TOCTOU gap shared by all three
    // call sites of checkAgentActivationCap.
    if (statusChanged && status === "active" && agent.status !== "active") {
      const isAdmin = isAdminEmail(user.email);
      if (!isAdmin) {
        const planSlug = await resolveEffectivePlanSlug(user);
        const cap = await maxAgentsForAccount(user.id, planSlug);
        const capCheck = await checkAgentActivationCap(user.id, cap);
        if (!capCheck.ok) {
          if (capCheck.reason === "check_failed") {
            logApiError("/api/agents/[id]", new Error(capCheck.message), { stage: "count_agents", agentId });
            return NextResponse.json({ ok: false, error: capCheck.message }, { status: 500 });
          }
          return NextResponse.json({ ok: false, limitReached: true, error: capCheck.message }, { status: 403 });
        }
      }
    }

    // Changing WHERE an agent sends goes through the same server-side
    // ownership proof as creating one: the channel must be in the caller's
    // own connected workspace, resolved here and never taken from the body.
    // Leaving this out was the quiet gap — an agent created for email could
    // otherwise never be pointed at Slack, and a half-implemented PATCH
    // that accepted the field without the check would be worse than either.
    // THE SAME OWNERSHIP PROOF AS CREATE, from the same two functions.
    //
    // This branch used to carry its own copy of the Slack check and its
    // own copy of the email check — which was correct while there were
    // two channels and is exactly how a third arrives checked in one
    // route and unchecked in the other. An agent's destination is worth
    // more care than that: it runs unattended, forever, on data the user
    // has not read yet.
    if (body.deliveryMethod !== undefined || body.deliveryTarget !== undefined) {
      const method = body.deliveryMethod === undefined ? agent.delivery_method : body.deliveryMethod;
      if (!isAgentDeliveryMethod(method)) {
        return NextResponse.json({ ok: false, error: "That delivery method is not available." }, { status: 400 });
      }

      const ownership = await resolveDeliveryOwnership(user.id, method);
      if (!ownership.ok) {
        return NextResponse.json({ ok: false, error: ownership.message }, { status: 400 });
      }
      const decision = resolveDeliveryTarget(
        method,
        // The agent's current target is the fallback, so changing ONLY
        // the method on an agent that already had a valid destination
        // does not silently reset it.
        typeof body.deliveryTarget === "string" ? body.deliveryTarget : agent.delivery_target,
        { accountEmail: user.email, ...ownership.context }
      );
      if (!decision.ok) {
        return NextResponse.json({ ok: false, error: decision.message }, { status: 400 });
      }
      updates.delivery_method = method;
      updates.delivery_target = decision.target;
    }

    if (body.needsWebSearch !== undefined || body.outputFormat !== undefined || body.enabledToolIds !== undefined) {
      updates.config = {
        ...agent.config,
        ...(body.needsWebSearch !== undefined ? { needsWebSearch: body.needsWebSearch === true } : {}),
        ...(isAgentOutputFormat(body.outputFormat) ? { outputFormat: body.outputFormat } : {}),
        ...(Array.isArray(body.enabledToolIds) ? { enabledToolIds: body.enabledToolIds.filter((id: unknown): id is string => typeof id === "string").slice(0, 50) } : {}),
      };
    }

    // A TEAM, behind its switch, re-read by normaliseTeam: whatever the
    // browser sent, what is stored is at most four named members with a
    // brief each. null takes the team away.
    if (body.team !== undefined) {
      if (!(await isFeatureOn("agent-teams", user))) {
        return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 });
      }
      const team = body.team === null ? null : normaliseTeam(body.team);
      if (body.team !== null && !team) {
        // The panel never sends this (its Save is disabled until a member has both).
        return NextResponse.json({ ok: false, code: "invalid_team" }, { status: 400 });
      }
      const base = { ...((updates.config as Record<string, unknown> | undefined) ?? agent.config ?? {}) };
      if (team) base.team = team;
      else delete base.team;
      updates.config = base;
    }

    // AG1 Κ3: credit cap — integer ≥ 0, or null to remove.
    if (body.creditCap !== undefined) {
      if (body.creditCap === null) {
        updates.credit_cap = null;
      } else {
        const n = Number(body.creditCap);
        if (!Number.isInteger(n) || n < 0 || n > 10_000_000) {
          return NextResponse.json({ ok: false, error: "Credit cap must be 0–10 000 000 or null." }, { status: 400 });
        }
        updates.credit_cap = n;
      }
    }

    // AG1 Κ3: approval settings — {send: bool, publish: bool, spend: bool}.
    if (body.approvalSettings !== undefined) {
      if (body.approvalSettings === null) {
        updates.approval_settings = null;
      } else if (typeof body.approvalSettings === "object" && body.approvalSettings !== null) {
        const s = body.approvalSettings as Record<string, unknown>;
        const valid: Record<string, boolean> = {};
        for (const kind of ["send", "publish", "spend"] as const) {
          valid[kind] = s[kind] !== false; // default true
        }
        updates.approval_settings = valid;
      }
    }

    if (scheduleChanged || statusChanged) {
      if (status === "active") {
        const next = nextRunAt(scheduleCron, new Date(), timezone);
        if (!next) {
          return NextResponse.json(
            { ok: false, error: UNSCHEDULABLE_MESSAGE },
            { status: 400 }
          );
        }
        updates.next_run_at = next.toISOString();
      } else {
        // Paused/disabled agents carry no next_run_at at all, so the
        // cron's `next_run_at <= now()` query cannot pick them up even if
        // the status filter were ever wrong.
        updates.next_run_at = null;
      }
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ ok: true, agent });
    }

    // THE SERVER'S WRITE (20261015000000_agents_websites_server_written.sql):
    // only the fields validated above, on the caller's own agent.
    const { data: updated, error: updateError } = await createAdminClient()
      .from("user_agents")
      .update(updates)
      .eq("id", agentId)
      .eq("user_id", user.id)
      .select()
      .single();

    if (updateError || !updated) {
      logApiError("/api/agents/[id]", updateError, { stage: "update", agentId });
      return NextResponse.json({ ok: false, error: "Could not save that change." }, { status: 500 });
    }

    return NextResponse.json({ ok: true, agent: updated });
  } catch (err) {
    logApiError("/api/agents/[id]", err);
    return NextResponse.json({ ok: false, error: "Something went wrong." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const agentId = params.id;
    if (!agentId) {
      return NextResponse.json({ ok: false, error: "Missing agent id." }, { status: 400 });
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ ok: false, error: "Not authenticated." }, { status: 401 });
    }

    // agent_runs cascades from user_agents, so the history goes with it.
    // The server's write, on the caller's own agent
    // (20261015000000_agents_websites_server_written.sql).
    const { error, count } = await createAdminClient()
      .from("user_agents")
      .delete({ count: "exact" })
      .eq("id", agentId)
      .eq("user_id", user.id);

    if (error) {
      logApiError("/api/agents/[id]", error, { stage: "delete", agentId });
      return NextResponse.json({ ok: false, error: "Could not delete that agent." }, { status: 500 });
    }
    if ((count ?? 0) === 0) {
      return NextResponse.json({ ok: false, error: "Agent not found." }, { status: 404 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    logApiError("/api/agents/[id]", err);
    return NextResponse.json({ ok: false, error: "Something went wrong." }, { status: 500 });
  }
}
