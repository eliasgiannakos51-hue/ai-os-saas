import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { PART_KEY } from "@/lib/client-link/rules";
import { pictureOf } from "@/lib/client-link/store";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { may } from "@/lib/team/space";
import { asLink, hasTeamPlan, itemIn, teamOf } from "@/lib/team/space-store";
import { thingIn } from "@/lib/team/project";
import { partWith } from "@/lib/team/together-store";
import { isImagePath } from "@/lib/pdf/blocks";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** A picture inside something common (docs/QUEUE.md TM46.3), for whoever is in the team at this moment. GET ?item&part, with &thing for one thing of a common project, or &file for a document that is being written (its paragraphs move about): only a file that stands in that document, of whoever has it. */
export async function GET(request: Request) {
  const none = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } }), q = new URL(request.url).searchParams, id = q.get("item") ?? "", part = q.get("part") ?? "", file = q.get("file"), thing = q.get("thing");
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return new Response(null, { status: 401, headers: { "Cache-Control": "no-store" } });
  if (!/^[0-9a-f-]{36}$/i.test(id) || !PART_KEY.test(part) || (file !== null && !isImagePath(file))) return none();
  const { allowed } = await checkRateLimit({ scope: "team_picture", identifier: user.id, maxAttempts: 1_200, windowMinutes: 60 });
  if (!allowed) return new Response(null, { status: 429 });
  try {
    const admin = createAdminClient(), team = await teamOf(admin, user, hasTeamPlan(user)), named = team && may(team.standing, "see") ? await itemIn(admin, team.ownerId, id) : null, item = named && thing !== null ? await thingIn(admin, named, thing) : named, picture = item && item.kind !== "project" && item.kind !== "whiteboard" && (await pictureOf(admin, asLink(item), file === null ? part : await partWith(admin, item, file)));
    return picture ? new Response(new Uint8Array(picture.data), { headers: { "Content-Type": picture.mime, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } }) : none();
  } catch (err) {
    logApiError("/api/team/picture", err, { userId: user.id });
    return none();
  }
}
