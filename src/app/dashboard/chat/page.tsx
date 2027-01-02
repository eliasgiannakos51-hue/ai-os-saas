import { pageTitle } from "@/lib/page-title";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { createClient } from "@/lib/supabase/server";
import { PrivateChat } from "@/components/chat/private-chat";
import { ChatWorkspace } from "@/components/chat/chat-workspace";
import type { ChatConversation } from "@/types/chat";
import type { SidebarProject } from "@/lib/nav/recent-tools";
import { resolveEffectivePlan } from "@/lib/billing/credits";
import { loadLegacyEntitlements } from "@/lib/billing/legacy-entitlements";
import { getFreeChatStatus } from "@/lib/billing/free-chat-usage";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { hasActiveBetaBypass } from "@/lib/beta";
import { loadFavoriteIds } from "@/lib/favorites";
import { readExampleParam } from "@/lib/overview/first-screen-examples";
import { readWorkMode } from "@/lib/chat/work-modes";
import { isFeatureOn } from "@/lib/flags/flags";
import { loadHelpers, talksOfHelpers } from "@/lib/helpers/load";
import { greetingName } from "@/lib/greeting";
import { getTranslations } from "next-intl/server";
import { accountHasCapability } from "@/lib/billing/capability-gate";
import { upgradeWallProps } from "@/lib/billing/feature-catalog";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("sidebar.items.chat");
}

export default async function ChatPage(
  props: {
    // `ask` is the Home screen's "understand" example (see
    // lib/overview/first-screen-examples.ts). The name is a runtime string
    // on both sides — nothing here would stop compiling if the link sent
    // `?question=` instead — so first-screen.test.mjs compares the two.
    searchParams: Promise<{ preset?: string; c?: string; ask?: string; project?: string; mode?: string; helper?: string; private?: string }>;
  }
) {
  const searchParams = await props.searchParams;
  const supabase = await createClient();

  const user = await getCurrentUser();

  if (!user) {
    redirect("/login");
  }

  // A TALK THAT IS KEPT NOWHERE (docs/QUEUE.md PAR-10): its own screen, before anything of theirs is read.
  if (searchParams.private === "1" && (await isFeatureOn("private-chat", user))) {
    return (
      <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
        <PrivateChat />
      </div>
    );
  }

  // The conversation list, the plan and the bypass check are three
  // independent reads and were three sequential waits. The favourites
  // lookup below genuinely depends on the list — it is keyed by the ids —
  // so it stays behind it; nothing else does.
  const [{ data: conversationRows }, bypassesCredits, plan, stage, skills, helping, hasPrivate] = await Promise.all([
    supabase
      .from("chat_conversations")
      // SCOPED HERE AS WELL AS BY RLS. The Chats page has always said
      // `.eq("user_id", …)` on the same table (app/dashboard/chats/page.tsx);
      // this query left it to the policy alone, which is one layer where
      // the other screen has two. Found on 2026-10-17 by the prodtest for
      // the conversation column, which seeds a second account's row and
      // requires the list not to carry it.
      .select("id, title, is_pinned, created_at, updated_at")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false }),
    // Admins and beta testers already pay nothing, so a "free messages
    // left" counter would be meaningless noise for them — the route skips
    // the allowance for those accounts entirely.
    isAdminEmail(user.email) ? Promise.resolve(true) : hasActiveBetaBypass(user),
    resolveEffectivePlan(user),
    // THE SWITCH "chat-stage": files, drawings, cards and voice as the owner asked
    // for them (docs/QUEUE.md, CD1 and CG1). It brings "chat-attachments" with it.
    isFeatureOn("chat-stage", user),
    isFeatureOn("skills-stage", user),
    // Their own helpers, and which talk is with which (the switch "own-helpers").
    isFeatureOn("own-helpers", user).then(async (on) => (on ? { on, list: (await loadHelpers(supabase, user.id)).helpers, of: await talksOfHelpers(supabase, user.id) } : null)),
    // The way to a talk that is kept nowhere (the switch "private-chat").
    isFeatureOn("private-chat", user),
  ]);
  // "chat-opens-tools" (package 7) is unconditional since 2026-10-22,
  // verified end-to-end across several rounds with no open blocker.
  const opensTools = true;

  // Starred state comes from user_favorites, not from a column here — one
  // batched read for the whole list rather than a query per row.
  const rows = (conversationRows ?? []) as Omit<ChatConversation, "is_favorited">[];
  const favoritedIds = await loadFavoriteIds(
    supabase,
    user.id,
    "chat_conversations",
    rows.map((c) => c.id)
  );
  const conversations: ChatConversation[] = rows.map((c) => ({
    ...c,
    is_favorited: favoritedIds.has(c.id),
  }));

  // THE PROJECTS THIS PERSON OWNS, for two different jobs out of ONE
  // read. RLS scopes it, and the ids are compared rather than the
  // parameter trusted, for the same reason `?c=` is validated above.
  //
  // Job one is validating `?project=`, which is what this query was for
  // until 2026-10-17 and which still ranges over every project the
  // person has, archived included: an id that was legal yesterday does
  // not stop being theirs.
  //
  // Job two is «Μεταφορά σε Έργο» in the conversation column's ⋯ menu
  // (components/chat/conversation-column.tsx). That menu lists only
  // ACTIVE projects, the same fifty in the same order as the Chats page
  // (app/dashboard/chats/page.tsx), so the same conversation offers the
  // same folders in both places.
  //
  // It stays ONE query on purpose: scripts/tests/navigation-cost.test.mjs
  // counts this page's sequential awaits and a second read would be one
  // over, which is the whole reason the four above share a Promise.all.
  const { data: projectRows } = await supabase
    .from("projects")
    .select("id, name, status")
    // The owner's id as well as the policy, for the same reason as the
    // conversation query above and as app/dashboard/chats/page.tsx.
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(200);
  const ownProjectIds = new Set((projectRows ?? []).map((row) => String((row as { id?: unknown }).id ?? "")));
  const projects: SidebarProject[] = (projectRows ?? [])
    .filter((row) => String((row as { status?: unknown }).status ?? "") === "active")
    .slice(0, 50)
    .map((row) => ({
      id: String((row as { id?: unknown }).id ?? ""),
      name: String((row as { name?: unknown }).name ?? ""),
    }));

  // Same entitlements the route honours, so the counter the user sees and
  // the allowance the server enforces cannot disagree for a grandfathered
  // account.
  const legacy = bypassesCredits ? null : await loadLegacyEntitlements(user.id);
  const freeChat = bypassesCredits
    ? null
    : await getFreeChatStatus(user.id, plan?.slug ?? "free", legacy);

  // THE SITE OPENED FROM CHAT, ON A PLAN WITHOUT THE SITE (package 7): the
  // same gate /dashboard/website-builder and /api/websites/generate ask,
  // so the pane shows the plan's wall instead of a «Φτιάξ' το» the route
  // refuses with an English sentence (found 2026-10-08 by
  // scripts/tests/chat-opens-tools-edges.prodtest.mjs).
  const siteWall =
    opensTools && !accountHasCapability(plan.slug, "websiteBuilder", isAdminEmail(user.email))
      ? upgradeWallProps("websiteBuilder", (await getTranslations("dashboard.websiteBuilder"))("title"))
      : null;

  const initialMentorPreset =
    searchParams.preset === "trading" ? "trading" : searchParams.preset === "product" ? "product" : undefined;

  return (
    // Below md the bottom bar takes 4rem more (mobile-tab-bar.tsx), and
    // the composer must stay above it.
    <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
      <ChatWorkspace
        initialConversations={conversations}
        // THE FOLDERS «Μεταφορά σε Έργο» offers, in the conversation
        // column's ⋯ menu. Same list, same order as the Chats page.
        projects={projects}
        initialMentorPreset={initialMentorPreset}
        // THE NAME THE EMPTY CHAT GREETS WITH (MASTER 14.2), the same one
        // Home uses: the display name, never the email.
        greeting={greetingName(user.user_metadata)}
        // Deep link from /dashboard/favorites. Validated against the
        // user's own list rather than trusted: an id in the URL must not
        // be able to make the workspace ask for someone else's thread.
        initialConversationId={
          searchParams.c && conversations.some((c) => c.id === searchParams.c)
            ? searchParams.c
            : undefined
        }
        initialFreeChatRemaining={freeChat && freeChat.limit > 0 ? freeChat.remaining : undefined}
        // ASKED ON ARRIVAL, not typed. Clamped rather than trusted: this
        // comes out of a URL anyone can edit, and the send path charges
        // credits.
        initialAsk={readExampleParam(searchParams.ask)}
        // THE WAY OF WORKING a Home quick action opened this in
        // (lib/chat/work-modes.ts). Read through readWorkMode, so a URL
        // anyone can edit names one of four modes or none.
        initialWorkMode={readWorkMode(searchParams.mode) ?? undefined}
        // THE SWITCH "chat-work-area" (MASTER Μέρος 13 Β): the work area
        // beside the conversation, for you and the test account first.
        workArea={await isFeatureOn("chat-work-area", user)}
        link={await isFeatureOn("view-link", user)}
        privateTalk={hasPrivate}
        helpers={helping ? { list: helping.list.map(({ id, name, asks }) => ({ id, name, asks })), of: helping.of, asked: helping.list.find((h) => h.id === searchParams.helper)?.id ?? null } : null}
        // THE SWITCH "chat-opens-tools" (package 7): «φτιάξε μου site»
        // opens the Site beside the conversation.
        opensTools={opensTools}
        siteWall={siteWall}
        attachments={stage || (await isFeatureOn("chat-attachments", user))}
        sees={await isFeatureOn("voice-sight", user)}
        stage={stage}
        skills={skills}
        askWhy={await isFeatureOn("help-desk", user)}
        // THE PROJECT A NEW CONVERSATION STARTS IN, and the only moment
        // it can be chosen. It is validated against the person's OWN
        // projects rather than trusted, exactly as `?c=` is above: an id
        // in a URL must not be able to make the workspace ask for
        // somebody else's folder.
        //
        // FIXED FOR THE CONVERSATION'S LIFE. The whole value of a project
        // is that the context prefix is stable enough to be cached, and a
        // mid-conversation switch would rewrite that prefix on the
        // message that flipped it — the same money for a broken cache.
        // So this is read on arrival and there is no control anywhere
        // that moves an existing conversation.
        initialProjectId={
          searchParams.project && ownProjectIds.has(searchParams.project) ? searchParams.project : undefined
        }
      />
    </div>
  );
}
