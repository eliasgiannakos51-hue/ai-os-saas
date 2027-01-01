import "server-only";
import { catalogModel, substituteModel, type CatalogModel } from "@/lib/ai/providers/catalog";
import { cacheImpactOfRoute, cachedPrefixTokens } from "@/lib/ai/providers/cache-policy";
import { ATTEMPT_TIMEOUT_MS, classifyError } from "@/lib/ai/providers/failover";
import { resolveChain, warnIfPricesUnverified, PROVIDER_KEY_ENV_VARS } from "@/lib/ai/providers/registry";
import { recordProviderAttempts } from "@/lib/ai/providers/provider-log";
import { resolveAccountEuOnly } from "@/lib/ai/providers/eu-only";
import { usesNext } from "@/lib/ai/next/uses-next";
import type { Adapter, AiAttempt, AiOutcome, AiProvider, AiRequest } from "@/lib/ai/providers/types";
import { withGreekKeyboardNote } from "@/lib/text/greek-keyboard";
import { logApiError } from "@/lib/log-error";

/**
 * THE ONE CALL. Everything above this line is a rule; this is where a
 * request actually goes somewhere.
 *
 * WHAT THE USER SEES OF ALL THIS: nothing. That is the brief's (ε) and it
 * is enforced by what this function returns — text, tokens and a model
 * id, in one shape, whoever served it. No provider name reaches a
 * component, no error body reaches a toast. A caller that wants to know
 * can read `attempts`; nothing in the UI does.
 *
 * WHAT AN OPERATOR SEES: every attempt, in order, with the outcome, the
 * status, the latency, WHY that provider was tried, and whether the
 * prompt cache survived being routed there. That last column is the one
 * that would otherwise be invisible — a failover succeeds, the answer is
 * right, and the only trace is a bill that went up.
 *
 * ONE ATTEMPT PER PROVIDER, NOT PER MODEL. A provider that just returned
 * a 500 is not more likely to answer on its second-choice model, and a
 * retry loop inside a chain turns one slow incident into four.
 */

/**
 * THE ADAPTERS ARE LOADED WHEN ONE IS CHOSEN, NOT WHEN THIS FILE IS —
 * and the reason is the build gate, not start-up time.
 *
 * adapters/anthropic.ts imports the vendor SDK, and a static import
 * here put that SDK on the import graph of EVERY module that reaches
 * runCompletion. scripts/tests/load-ts.mjs refuses to load a module
 * whose graph contains a bare-specifier package — deliberately, because
 * "a silent stub would be a lie" — so the first call site that moved
 * onto the router took its own gate down with it: a suite that loads
 * the module to exercise two pure functions could no longer load it at
 * all. That would happen to every gate that loads a migrated module,
 * which is most of them (ΛΘ-17).
 *
 * The answer is not to teach the loader to stub a vendor package. It is
 * for the routing rules — which types.ts's own header says must be
 * inside the build gate — to carry no static path to one. A dynamic
 * import is evaluated when a provider is actually chosen, so a gate
 * that makes no call never reaches it, and Node caches the module after
 * the first import, so the cost is one resolution per process.
 *
 * ai-providers.test.mjs §0b holds the graph at zero bare packages, by
 * walking it rather than by naming these four files.
 */
const ADAPTERS: Record<AiProvider, () => Promise<Adapter>> = {
  anthropic: async () => (await import("@/lib/ai/providers/adapters/anthropic")).callAnthropic,
  openai: async () => (await import("@/lib/ai/providers/adapters/openai")).callOpenAi,
  google: async () => (await import("@/lib/ai/providers/adapters/google")).callGoogle,
  groq: async () => (await import("@/lib/ai/providers/adapters/groq")).callGroq,
  mistral: async () => (await import("@/lib/ai/providers/adapters/mistral")).callMistral,
};

export type CompleteOptions = {
  /** Defaults to process.env. Injectable so the routing rules can be
   *  exercised by a test with a made-up environment. */
  env?: Record<string, string | undefined>;
  /** For the log only. Never sent to any provider. */
  userId?: string;
  /** Per-attempt budget. See failover.ts for why it is per attempt. */
  timeoutMs?: number;
  /** THE STOP BUTTON — V4.6. The caller's request signal: when the person
   *  aborts, the attempt in flight is aborted with it and NO failover is
   *  tried — a stop is not a provider failure to route around. The
   *  outcome is `kind: "aborted"` so the route can release the hold. */
  signal?: AbortSignal;
  /**
   * «ΜΟΝΟ ΕΥΡΩΠΗ», explicit. Tests set this directly, which is also why
   * it exists rather than every caller resolving the account's own
   * setting by hand: when it is omitted and `userId` is given, runCompletion
   * resolves it itself from eu-only.ts, so passing `{ userId }` is the
   * one thing a call site must do to be covered — nothing else.
   */
  euOnly?: boolean;
};

/**
 * GREEK TYPED ON AN ENGLISH LAYOUT, read for the model (2026-12-02).
 * The LAST user message only — earlier turns were read when they were
 * last — and only its text: the lines typed that way get their Greek
 * reading appended (lib/text/greek-keyboard.ts). Every route that calls a
 * model reaches it through here, so no route has to remember.
 */
export function withNotedLastUserMessage(request: AiRequest): AiRequest {
  const at = request.messages.map((m) => m.role).lastIndexOf("user");
  if (at < 0) return request;
  const last = request.messages[at];
  const content =
    typeof last.content === "string"
      ? withGreekKeyboardNote(last.content)
      : last.content.map((b) => (b.type === "text" ? { ...b, text: withGreekKeyboardNote(b.text) } : b));
  if (content === last.content) return request;
  const messages = request.messages.slice();
  messages[at] = { ...last, content };
  return { ...request, messages };
}

export async function runCompletion(
  incoming: AiRequest,
  options: CompleteOptions = {}
): Promise<AiOutcome> {
  const request = withNotedLastUserMessage(incoming);
  const env = options.env ?? process.env;
  const timeoutMs = options.timeoutMs ?? ATTEMPT_TIMEOUT_MS;
  const requires = request.requires ?? [];

  warnIfPricesUnverified(env);

  // EXPLICIT BEATS RESOLVED, because a test sets this directly and must
  // never have it overwritten by a database read it did not ask for.
  // Omitted AND a userId given is the one case this actually looks it
  // up — every other call shape (no userId, a background/cron job with
  // no account) gets `false`, honestly: there is no account to have made
  // the promise.
  const euOnly = options.euOnly ?? (options.userId ? await resolveAccountEuOnly(options.userId) : false);

  const chain = resolveChain({ env, purpose: request.purpose, requires, euOnly });
  const attempts: AiAttempt[] = [];

  if (chain.order.length === 0) {
    // THREE DIFFERENT FAILURES WEARING THE SAME FACE, and they need
    // different fixes. "nothing is configured" is an env problem, "the
    // configured providers cannot do this" is a routing problem, and
    // "configured, capable, and not in the EU while this account asked
    // for the EU" is a promise this layer is keeping by refusing rather
    // than by quietly answering from the wrong place. euOnlyBlocked is
    // checked FIRST: resolveChain only sets it true when a provider was
    // otherwise usable and was ruled out purely for region, so it cannot
    // misfire on a chain that was always going to be empty.
    const capabilityBlocked =
      requires.length > 0 && chain.skipped.some((s) => s.reason.startsWith("does not offer"));
    return {
      ok: false,
      kind: chain.euOnlyBlocked ? "eu_only_blocked" : capabilityBlocked ? "unsupported" : "no_provider",
      detail:
        `purpose=${request.purpose} source=${chain.source} euOnly=${euOnly} ` +
        `skipped=[${chain.skipped.map((s) => `${s.provider}: ${s.reason}`).join("; ")}] ` +
        `warnings=[${chain.warnings.map((w) => `${w.envVar}=${w.value} (${w.reason})`).join("; ")}]`,
      attempts,
    };
  }

  // Failover off means the chain is one long. Truncating here rather than
  // branching below keeps ONE loop: two code paths for "with failover"
  // and "without" is two places for the logging to diverge.
  const order = chain.failoverEnabled ? chain.order : chain.order.slice(0, 1);

  const originModel = catalogModel(request.model);
  const originTier: CatalogModel["tier"] = originModel?.tier ?? "mid";
  const prefixTokens = cachedPrefixTokens(request.system);

  let lastFailure: { kind: "bad_request" | "all_failed"; detail: string } | null = null;

  for (let i = 0; i < order.length; i += 1) {
    const provider = order[i];
    const previous = attempts[attempts.length - 1];
    const reason =
      i === 0
        ? `primary for ${request.purpose} (from ${chain.source})`
        : `failover after ${previous?.provider}/${previous?.outcome}`;

    // The caller's model when this provider serves it, otherwise the
    // cheapest model here that is at least as capable. Null means this
    // provider has nothing adequate — skipped, with the reason recorded,
    // rather than served by something weaker without saying so.
    const model =
      originModel && originModel.provider === provider
        ? originModel
        : substituteModel(provider, originTier, requires);
    if (!model) {
      attempts.push({
        provider,
        model: "",
        outcome: "unsupported",
        status: null,
        latencyMs: 0,
        reason: `${reason} — no model at ${originTier} tier or above offering ${requires.join(", ") || "the basics"}`,
        cacheKept: null,
      });
      continue;
    }

    const impact = cacheImpactOfRoute({
      fromModel: originModel?.id,
      toModel: model.id,
      cachedPrefixTokens: prefixTokens,
    });

    const apiKey = env[PROVIDER_KEY_ENV_VARS[provider]];
    if (!apiKey) {
      // resolveChain already checked this; re-checked because between the
      // two the only thing standing between a missing key and a vendor
      // SDK constructor is this line, and that constructor throws.
      attempts.push({
        provider,
        model: model.id,
        outcome: "auth_error",
        status: null,
        latencyMs: 0,
        reason: `${reason} — ${PROVIDER_KEY_ENV_VARS[provider]} disappeared between resolve and call`,
        cacheKept: impact.keptCache,
      });
      continue;
    }

    if (options.signal?.aborted) {
      void recordProviderAttempts({ userId: options.userId, purpose: request.purpose, attempts });
      return { ok: false, kind: "aborted", detail: "stopped by the caller before the attempt", attempts };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onCallerAbort = () => controller.abort();
    options.signal?.addEventListener("abort", onCallerAbort);
    const startedAt = Date.now();
    try {
      const adapter = await ADAPTERS[provider]();
      const response = await adapter({
        apiKey,
        model: model.id,
        request,
        signal: controller.signal,
        ...(provider === "anthropic" && options.userId && (await usesNext(options.userId)) ? { newer: true } : {}),
      });
      attempts.push({
        provider,
        model: model.id,
        outcome: "success",
        status: 200,
        latencyMs: Date.now() - startedAt,
        reason: impact.keptCache === false && impact.lostTokens > 0 ? `${reason}; ${impact.reason}` : reason,
        cacheKept: impact.keptCache,
      });
      void recordProviderAttempts({ userId: options.userId, purpose: request.purpose, attempts });
      return {
        ok: true,
        provider,
        model: model.id,
        reportedModel: response.reportedModel,
        text: response.text,
        toolCalls: response.toolCalls,
        // SPREAD, NOT ASSIGNED, so an adapter that reports no citations
        // leaves the key OFF the result rather than setting it to
        // undefined. `"citations" in result` is the question Deep
        // Research asks, and `{ citations: undefined }` answers it the
        // wrong way round — see AiResult.citations in types.ts.
        ...(response.citations ? { citations: response.citations } : {}),
        usage: response.usage,
        stopReason: response.stopReason,
        attempts,
      };
    } catch (err) {
      if (options.signal?.aborted) {
        // The person stopped it. Not a timeout, not a vendor fault, and
        // not something to try on the next provider.
        attempts.push({
          provider,
          model: model.id,
          outcome: "timeout",
          status: null,
          latencyMs: Date.now() - startedAt,
          reason: `${reason}; stopped by the caller`,
          cacheKept: impact.keptCache,
        });
        void recordProviderAttempts({ userId: options.userId, purpose: request.purpose, attempts });
        return { ok: false, kind: "aborted", detail: "stopped by the caller", attempts };
      }
      const classified = classifyError(err);
      attempts.push({
        provider,
        model: model.id,
        outcome: classified.outcome,
        status: classified.status,
        latencyMs: Date.now() - startedAt,
        reason,
        cacheKept: impact.keptCache,
      });
      // A model its provider no longer serves: the next one is asked, and this is said out loud.
      if (classified.status === 404) logApiError("ai:model-gone", new Error(`${model.id} is not served any more`), { provider, purpose: request.purpose });
      if (!classified.failover) {
        // OUR BUG, NOT THE VENDOR'S. Stop, and say so, instead of paying
        // three providers to reject the same malformed request.
        // The provider's own sentence goes with it (2026-12-16: «status=400»
        // twice on the IOWork plan said nothing; a 400 is as often «credit
        // balance too low» as a malformed request, and only the words tell).
        const said = String((err as { message?: unknown })?.message ?? "").replace(/\s+/g, " ").slice(0, 240);
        lastFailure = { kind: "bad_request", detail: `${provider}/${classified.outcome} status=${classified.status}${said ? ` — ${said}` : ""}` };
        break;
      }
      lastFailure = { kind: "all_failed", detail: `${provider}/${classified.outcome} status=${classified.status}` };
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onCallerAbort);
    }
  }

  void recordProviderAttempts({ userId: options.userId, purpose: request.purpose, attempts });
  return {
    ok: false,
    kind: lastFailure?.kind ?? "all_failed",
    detail: lastFailure?.detail ?? "no attempt was made",
    attempts,
  };
}
