import { NextResponse } from "next/server";

/** What a program is told when it is not answered: a code that it can act on, and a sentence in English for whoever wrote it. */
const SAYS: Record<string, string> = {
  rate_limited: "Too many requests. Ask again later.",
  insufficient_credits: "There are not enough credits in this account.",
  ai_unavailable: "The model did not answer. Nothing was charged. Ask again.",
  unusable: "The model's answer was empty. Ask again.",
  failed: "Something went wrong on our side. Ask again.",
};
export function refusal(status: number, code: string, message?: string): NextResponse {
  return NextResponse.json({ error: { code, message: message ?? SAYS[code] ?? SAYS.failed } }, { status, headers: { "Cache-Control": "no-store", ...(status === 429 ? { "Retry-After": "60" } : {}) } });
}
/** The same for what the charged step answered, which speaks to a page. */
export async function refusalOf(response: Response): Promise<NextResponse> {
  const said = (await response.json().catch(() => null)) as { code?: string } | null;
  return refusal(response.status, said?.code ?? "failed");
}
