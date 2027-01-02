import "server-only";
import { checkDailyPlatformCap } from "@/lib/ai-circuit-breaker";
import { checkRateLimit } from "@/lib/rate-limit";

/**
 * HOW OFTEN A PROGRAM MAY ASK (docs/QUEUE.md PAR-28). A person's own twenty an hour would be nothing for a program, and a program that spent them
 * would leave its person without Chat; so it has its own count. And all programs together have one more: the platform's day is one for
 * everybody, and what programs ask must never be the reason that a person is refused.
 */
export const PER_HOUR = 120, PER_DAY = 1_000, ALL_PER_DAY = 2_000;
export async function mayAsk(userId: string): Promise<{ allowed: boolean }> {
  for (const [scope, identifier, maxAttempts, windowMinutes] of [["api_hour", userId, PER_HOUR, 60], ["api_day", userId, PER_DAY, 1_440], ["api_all", "all", ALL_PER_DAY, 1_440]] as const)
    if (!(await checkRateLimit({ scope, identifier, maxAttempts, windowMinutes })).allowed) return { allowed: false };
  return { allowed: (await checkDailyPlatformCap()).allowed };
}
