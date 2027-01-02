"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { arrived } from "@/lib/origin/carry";
import { useLocale, useTranslations } from "next-intl";
import { CalendarCheck, CalendarDays, ChevronDown, Clock, Download, ImageIcon, Trash2, X } from "lucide-react";
import { useToast } from "@/components/toast/toast-context";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { CopyButton } from "@/components/ui/copy-button";
import { CostEstimateHint, useCostEstimate } from "@/components/credits/cost-estimate";
import { ToolShell, ChosenBox, OPTION, type ShellTurn } from "@/components/shell/tool-shell";
import { useEditorShell } from "@/components/shell/editor-shell-context";
import { ShellHistoryColumn } from "@/components/shell/shell-history-column";
import { useHandSave } from "@/components/shell/use-hand-save";
import { ClientLinkMenu } from "@/components/client-link/client-link-menu";
import { VersionsMenu } from "@/components/shell/versions-menu";
import { PriceCheck } from "@/components/business/price-check";
import { ApprovePosts, PostsBoard } from "@/components/posts/posts-board";
import { MonthChoices, MonthPlan, useMonth } from "@/components/posts/month-plan";
import { MAX_WORDS as MONTH_WORDS } from "@/lib/posts/month";
import { saveBlob } from "@/components/ui/download-pdf-button";
import { byTime, postsCalendar, readTyped, swapTimes, unapproved, withOfferedTimes } from "@/lib/posts/plan";
import type { ChatComposerHandle } from "@/components/chat/chat-composer";
import { createClient } from "@/lib/supabase/client";
import {
  ACCEPTED_ATTACHMENT_IMAGE_TYPES,
  CREATE_ATTACHMENT_BUCKET,
  MAX_ATTACHMENT_IMAGE_BYTES,
  buildAttachmentImagePath,
} from "@/lib/create-attachment-image";
import { POST_IMAGE_SIZES, type PostImageSource } from "@/lib/posts/post-images";
import { UNSPLASH_HOME_URL, withUnsplashUtm } from "@/lib/website-image-placeholders";
import { WorkController, stopWork } from "@/lib/work/client";
import {
  MAX_DESCRIPTION_CHARS,
  PLATFORMS,
  POST_PLATFORMS,
  parseStoredPostSet,
  postClipboardText,
  postsEstimateInputChars,
  type Post,
  type PostPlatform,
  type PostRow,
  type PostSet,
} from "@/lib/posts/platforms";

type Shown = { id: string | null; set: PostSet; platforms: PostPlatform[] };

/**
 * POSTS IN THE SHELL (MASTER 14.3, package 3), for everybody (its switch
 * was removed 2026-10-23). The same routes as
 * components/posts/posts-workspace.tsx, the older page, which no address
 * draws any more but which still holds PostRow:
 * /api/posts/generate writes, generated_posts keeps the history.
 *
 * What is said in the field is the brief; the posts open on the right, one
 * per platform, each with its copy button. Two options under the field:
 * the platforms, and what was written before. What it does NOT do is one
 * line under the field, not a box.
 *
 * A PICTURE ON EVERY POST (package 15), behind the switch "posts-images":
 * a third option, none / the person's own photo (added with the field's
 * «+») / one from Unsplash, which the posts' own words find. Each post then
 * shows its picture at its platform's size, cut by api/posts/[id]/image,
 * with its own download button and, for Unsplash, the photographer's credit.
 */
export function PostsShell({
  history,
  initialDescription,
  initialOpenId = null,
  pictures = false,
  day = null,
  unsplashConfigured = false,
  stage = false,
  client = false,
  month: monthly = false,
}: {
  history: PostRow[];
  initialDescription?: string;
  /** Posts to open on arrival — `?record=` from the Library. */
  initialOpenId?: string | null;
  /** The switch "posts-images" is on for this person. */
  pictures?: boolean;
  /** The first example in the days before a holiday, or none. */
  day?: string | null;
  /** UNSPLASH_ACCESS_KEY is set: the Unsplash choice is offered only then. */
  unsplashConfigured?: boolean;
  /** The switch "posts-stage": the approved screen (components/posts/posts-board.tsx). */
  stage?: boolean;
  /** «Στον πελάτη» (the switch "client-link", components/client-link/client-link-menu.tsx). */
  client?: boolean;
  /** A month planned ahead, and other versions of a post (the switch "posts-month", lib/posts/month.ts). */
  month?: boolean;
}) {
  const t = useTranslations("posts");
  const editor = useEditorShell();
  const tShell = useTranslations("dashboard.toolShell");
  const tNames = useTranslations("dashboard.tools.names");
  const tSteps = useTranslations("aiSteps");
  const tMonth = useTranslations("postsMonth");
  const locale = useLocale();
  const router = useRouter();
  const { addToast } = useToast();
  const supabase = useMemo(() => createClient(), []);
  const composerRef = useRef<ChatComposerHandle>(null);

  const [platforms, setPlatforms] = useState<PostPlatform[]>([...POST_PLATFORMS]);
  const [choosing, setChoosing] = useState<"platforms" | "picture" | null>(null);
  const [pictureSource, setPictureSource] = useState<PostImageSource>("none");
  const [ownPhoto, setOwnPhoto] = useState<{ file: File; preview: string } | null>(null);
  const [length, setLength] = useState(initialDescription?.length ?? 0);
  const [running, setRunning] = useState(false);
  const [turns, setTurns] = useState<{ id: string; role: "user" | "tool"; text: string; shown?: Shown }[]>([]);
  const asked = initialOpenId ? history.find((row) => row.id === initialOpenId && row.set) : undefined;
  const [open, setOpen] = useState<"posts" | "recent" | "month" | null>(asked ? "posts" : null);
  const [shown, setShownSet] = useState<Shown | null>(() => (asked?.set ? timed({ id: asked.id, set: asked.set, platforms: asked.platforms }) : null));

  // THE BOARD (`stage`). The picked post, a number that changes when words come
  // from somewhere other than the board, and each set as it is now: the page's
  // own list and a card of the conversation both hold what it was.
  const [picked, setPicked] = useState<PostPlatform | null>(null);
  const [revision, setRevision] = useState(0);
  const [approving, setApproving] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [approveBusy, setApproveBusy] = useState(false);
  const newest = useRef(new Map<string, PostSet>());
  const { saving, later: saveLater, now: saveNow, clear: clearSaving } = useHandSave<readonly Post[]>((id, posts) => putPosts(id, posts).then(Boolean));
  /** A set with an hour offered for every post that has none: shown, and kept only once something is changed or approved. */
  function timed(next: Shown): Shown {
    return stage ? { ...next, set: { ...next.set, posts: withOfferedTimes(next.set.posts, new Date()) } } : next;
  }
  function setShown(next: Shown | null) {
    if (stage) void saveNow();
    const now = next?.id ? newest.current.get(next.id) : undefined;
    setShownSet(next && timed(now ? { ...next, set: now } : next));
    setPicked(null);
    setRevision((v) => v + 1);
    clearSaving();
  }
  async function putPosts(id: string, posts: readonly Post[], approve: PostPlatform[] = []): Promise<{ set: PostSet; reminders: boolean } | null> {
    const res = await fetch(`/api/posts/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ posts: posts.map((p) => ({ platform: p.platform, typed: postClipboardText(p), at: p.at })), approve }),
      keepalive: true,
    });
    const body = await res.json().catch(() => null);
    return res.ok && body?.ok ? { set: body.set as PostSet, reminders: body.reminders !== false } : null;
  }
  /** A change by hand to one post; what was approved is what was read, so the approval goes. */
  function handPost(platform: PostPlatform, change: Partial<Post>) {
    if (!shown?.id) return;
    keepPosts(shown.set.posts.map((p) => (p.platform === platform ? unapproved({ ...p, ...change }) : p)));
  }
  function keepPosts(posts: Post[]) {
    if (!shown?.id) return;
    const set = { ...shown.set, posts };
    setShownSet({ ...shown, set });
    newest.current.set(shown.id, set);
    saveLater(shown.id, posts);
  }
  async function approve(platforms: PostPlatform[]) {
    if (!shown?.id || approveBusy) return;
    setApproveBusy(true);
    try {
      if (!(await saveNow())) throw new Error("not saved");
      const done = await putPosts(shown.id, shown.set.posts, platforms);
      if (!done) throw new Error("not saved");
      newest.current.set(shown.id, done.set);
      setShownSet({ ...shown, set: done.set });
      addToast(done.reminders ? t("stage.willRing", { count: platforms.length }) : t("stage.noReminders"));
      router.refresh();
    } catch {
      addToast(t("stage.notSaved"), "error");
    } finally {
      setApproveBusy(false);
    }
  }
  function toggleApproval(platform: PostPlatform) {
    const post = shown?.set.posts.find((p) => p.platform === platform);
    if (!post) return;
    if (!post.approvedAt) return void approve([platform]);
    // Taken back: saved at once, so its reminder goes with it.
    void takeBack(platform);
  }
  async function takeBack(platform: PostPlatform) {
    if (!shown?.id || approveBusy) return;
    setApproveBusy(true);
    try {
      const res = (await saveNow()) && (await fetch(`/api/posts/${shown.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ posts: [], unapprove: [platform] }) }));
      const body = res ? await res.json().catch(() => null) : null;
      if (!res || !res.ok || !body?.ok) throw new Error("not saved");
      newest.current.set(shown.id, body.set as PostSet);
      setShownSet({ ...shown, set: body.set as PostSet });
    } catch {
      addToast(t("stage.notSaved"), "error");
    } finally {
      setApproveBusy(false);
    }
  }
  async function change(instruction: string, one: PostPlatform | null = picked): Promise<boolean> {
    if (running || !shown?.id) return false;
    setTurns((prev) => [...prev, { id: `u${prev.length}`, role: "user", text: instruction }]);
    const say = (text: string, made?: Shown) => setTurns((prev) => [...prev, { id: `t${prev.length}`, role: "tool", text, shown: made }]);
    setRunning(true);
    const controller = new WorkController();
    abortRef.current = controller;
    try {
      // The model is shown the stored post: what was typed goes there first.
      if (!(await saveNow())) { say(t("stage.notSaved")); return false; }
      const res = await fetch(`/api/posts/${shown.id}/edit`, {
        method: "POST",
        headers: controller.headers({ "Content-Type": "application/json" }),
        signal: controller.signal,
        body: JSON.stringify({ instruction, ...(one ? { platform: one } : {}) }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) { say(refusal(String(body?.code ?? ""))); return false; }
      const made: Shown = { ...shown, set: body.set as PostSet };
      newest.current.set(shown.id, made.set);
      setShownSet(timed(made));
      setRevision((v) => v + 1);
      say(one ? t("stage.oneChanged", { platform: PLATFORMS[one].label }) : t("stage.allChanged"), made);
      setOpen("posts");
      router.refresh();
      return true;
    } catch {
      say(controller.signal.aborted ? tSteps("stopped") : t("errors.failed"));
      return false;
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setRunning(false);
    }
  }
  function refusal(code: string): string {
    return code === "too_long"
      ? t("errors.tooLong", { limit: MAX_DESCRIPTION_CHARS })
      : code === "too_short"
        ? t("errors.tooShort")
        : code === "insufficient_credits" || code === "reserve_failed"
          ? t("errors.insufficient")
          : code === "rate_limited" || code === "bypass_ceiling"
            ? t("errors.rateLimited")
            : code === "ai_unavailable" || code === "not_configured"
              ? t("errors.unavailable")
              : code === "unusable"
                ? t("errors.unusable")
                : code === "not_saved"
                  ? t("stage.notSaved")
                  : t("errors.failed");
  }
  function calendar() {
    if (!shown?.id) return;
    const text = postsCalendar(shown.id, shown.set.posts, { title: (platform) => t("stage.calendarTitle", { platform }), link: `${window.location.origin}/dashboard/posts?record=${shown.id}`, now: new Date() });
    saveBlob(new Blob([text], { type: "text/calendar" }), "posts.ics");
  }
  const editing = stage && open === "posts" && Boolean(shown?.id);
  // THE MONTH (components/posts/month-plan.tsx): with it open the field plans a new one, or changes the one that is there.
  // On a phone the work is the whole screen, so with no plan yet there is no work to open: the field is what is needed.
  const [monthMode, setMonthMode] = useState(false), planning = monthly && monthMode && open !== "posts" && open !== "recent";
  const backToMonth = useRef(false);
  const month = useMonth({
    on: planning,
    platforms: platforms.length > 0 ? platforms : [...POST_PLATFORMS],
    onWritten: (w) => {
      newest.current.set(w.id, w.set);
      arrived({ kind: "posts", id: w.id }, w.set.posts[0]?.text ?? "");
      router.refresh();
    },
  });
  // A plan that is there, or has just been made, is on the screen.
  const planShown = planning && Boolean(month.plan), planKey = `${month.plan?.id ?? ""}${month.plan?.at ?? ""}`;
  useEffect(() => { if (planShown) setOpen("month"); }, [planShown, planKey]);
  async function plan(words: string) {
    if (running) return;
    setTurns((prev) => [...prev, { id: `u${prev.length}`, role: "user", text: words }]);
    setRunning(true);
    const controller = new WorkController(), had = Boolean(month.plan);
    abortRef.current = controller;
    const refused = await month.ask(words, controller).finally(() => { if (abortRef.current === controller) abortRef.current = null; setRunning(false); });
    if (!refused) setOpen("month");
    setTurns((prev) => [...prev, { id: `t${prev.length}`, role: "tool", text: !refused ? (had ? tMonth("changed") : tMonth("ready")) : controller.signal.aborted || refused === "stopped" ? tSteps("stopped") : refusal(refused === "invalid" ? "too_short" : refused) }]);
  }
  /** Posts that were written from the month: as they are on the account, for they may be older than the list. */
  async function openWritten(id: string) {
    const { data } = await supabase.from("generated_posts").select("id, platforms, posts").eq("id", id).maybeSingle();
    const set = parseStoredPostSet(data?.posts);
    if (!set) return addToast(tMonth("gone"), "error");
    newest.current.set(id, set);
    setShown({ id, set, platforms: set.posts.map((p) => p.platform) });
    backToMonth.current = true;
    setOpen("posts");
  }
  /** Two other versions of one post, or another of them put in its place (lib/posts/versions.ts). */
  async function versions(platform: PostPlatform, letter: string | null) {
    if (!shown?.id || running) return;
    setRunning(true);
    const controller = new WorkController();
    abortRef.current = controller;
    try {
      if (!(await saveNow())) throw new Error("not_saved");
      const res = letter
        ? await fetch(`/api/posts/${shown.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ posts: [{ platform, letter }] }) })
        : await fetch(`/api/posts/${shown.id}/versions`, { method: "POST", headers: controller.headers({ "Content-Type": "application/json" }), signal: controller.signal, body: JSON.stringify({ platform }) });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) throw new Error(String(body?.code ?? "failed"));
      newest.current.set(shown.id, body.set as PostSet);
      setShownSet({ ...shown, set: body.set as PostSet });
      setRevision((v) => v + 1);
    } catch (err) {
      if (!controller.signal.aborted) addToast(refusal(err instanceof Error ? err.message : ""), "error");
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setRunning(false);
    }
  }

  const estimate = useCostEstimate("postsGenerate", { inputChars: postsEstimateInputChars(length, platforms) });
  const touched = editing ? (shown?.set.posts.filter((p) => !picked || p.platform === picked) ?? []) : [];
  const editEstimate = useCostEstimate("postsGenerate", { inputChars: touched.length > 0 ? postsEstimateInputChars(length + touched.reduce((n, p) => n + postClipboardText(p).length, 0), touched.map((p) => p.platform)) : 0 });

  const monthEstimate = useCostEstimate("postsMonth", { inputChars: 2_600 + length + (month.plan ? month.plan.rows.length * 260 : 1_200) }), versionsEstimate = useCostEstimate("postVersions", { inputChars: 2_200 });

  const abortRef = useRef<AbortController | null>(null);

  // The preview's object URL is let go when the photo is.
  useEffect(() => () => {
    if (ownPhoto) URL.revokeObjectURL(ownPhoto.preview);
  }, [ownPhoto]);

  const pictureSources: PostImageSource[] = unsplashConfigured ? ["none", "own", "unsplash"] : ["none", "own"];
  const pictureNames: Record<PostImageSource, string> = {
    none: t("picture.none"),
    own: t("picture.own"),
    unsplash: t("picture.unsplash"),
  };

  function addOwnPhoto(files: File[]) {
    const file = files[0];
    if (!file) return;
    if (!(ACCEPTED_ATTACHMENT_IMAGE_TYPES as readonly string[]).includes(file.type) || file.size > MAX_ATTACHMENT_IMAGE_BYTES) {
      addToast(t("picture.rejected"), "error");
      return;
    }
    setOwnPhoto({ file, preview: URL.createObjectURL(file) });
  }

  /** The person's photo, put in their own folder; its path, or null. */
  async function uploadOwnPhoto(): Promise<string | null> {
    if (!ownPhoto) return null;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;
    const path = buildAttachmentImagePath(user.id, ownPhoto.file.name);
    const { error } = await supabase.storage.from(CREATE_ATTACHMENT_BUCKET).upload(path, ownPhoto.file, { contentType: ownPhoto.file.type });
    if (error) {
      addToast(t("picture.failed"), "error");
      return null;
    }
    return path;
  }

  function togglePlatform(p: PostPlatform) {
    setPlatforms((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : POST_PLATFORMS.filter((x) => x === p || prev.includes(x))));
  }

  async function write(description: string) {
    // Every platform when none is chosen, as on the old page.
    const chosen = platforms.length > 0 ? platforms : [...POST_PLATFORMS];
    if (running) return;
    const source: PostImageSource = pictures ? pictureSource : "none";
    if (source === "own" && !ownPhoto) {
      addToast(t("picture.needPhoto"), "error");
      return;
    }
    const text = description.slice(0, MAX_DESCRIPTION_CHARS);
    setTurns((prev) => [...prev, { id: `u${prev.length}`, role: "user", text }]);
    setRunning(true);
    const controller = new WorkController();
    abortRef.current = controller;
    // THE PHOTO IS UNDONE IF NO POSTS COME BACK TO HOLD IT, as in Slides:
    // every exit that is not a saved set removes what was put in
    // create-attachments for it.
    let uploaded: string | null = null;
    const discardUpload = async () => {
      if (!uploaded) return;
      const path = uploaded;
      uploaded = null;
      try {
        await supabase.storage.from(CREATE_ATTACHMENT_BUCKET).remove([path]);
      } catch {
        /* the run has already failed; a cleanup message would be noise */
      }
    };
    try {
      if (source === "own") {
        uploaded = await uploadOwnPhoto();
        if (!uploaded) {
          setTurns((prev) => [...prev, { id: `t${prev.length}`, role: "tool", text: t("picture.failed") }]);
          return;
        }
      }
      const response = await fetch("/api/posts/generate", {
        method: "POST",
        headers: controller.headers({ "Content-Type": "application/json" }),
        signal: controller.signal,
        body: JSON.stringify({
          description: text,
          platforms: chosen,
          locale,
          ...(source === "none" ? {} : { image: { source, ...(uploaded ? { path: uploaded } : {}) } }),
        }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        await discardUpload();
        const code = String(body?.error ?? "");
        const message = refusal(code);
        setTurns((prev) => [...prev, { id: `t${prev.length}`, role: "tool", text: message }]);
        return;
      }
      uploaded = null;
      const made: Shown = { id: (body?.id as string | null) ?? null, set: body.set as PostSet, platforms: chosen };
      if (made.id) arrived({ kind: "posts", id: made.id }, text);
      setTurns((prev) => [
        ...prev,
        { id: `t${prev.length}`, role: "tool", text: tShell("posts.done", { count: made.set.posts.length }), shown: made },
        ...(source === "unsplash" && !made.set.image ? [{ id: `n${prev.length}`, role: "tool" as const, text: t("picture.noneFound") }] : []),
      ]);
      // The photo went with these posts; the next ones start without it.
      if (source === "own") setOwnPhoto(null);
      setShown(made);
      setOpen("posts");
      router.refresh();
    } catch {
      await discardUpload();
      setTurns((prev) => [
        ...prev,
        { id: `t${prev.length}`, role: "tool", text: controller.signal.aborted ? tSteps("stopped") : t("errors.failed") },
      ]);
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setRunning(false);
    }
  }

  async function remove(id: string) {
    // The column of earlier work asks by itself; the list of before asks here.
    if (!stage && !window.confirm(t("history.deleteConfirm"))) return;
    const { error } = await supabase.from("generated_posts").delete().eq("id", id);
    if (error) {
      // The database's own message is English; the reader gets the screen's words.
      addToast(t("errors.failed"), "error");
      return;
    }
    // THE PERSON'S OWN PHOTO GOES WITH THE POSTS THAT HELD IT: nothing
    // else points at it (it was put there for this set), so leaving it
    // would keep a picture nobody can reach from the app.
    const image = history.find((row) => row.id === id)?.set?.image;
    if (image?.kind === "own") {
      try {
        await supabase.storage.from(CREATE_ATTACHMENT_BUCKET).remove([image.path]);
      } catch {
        /* the posts are gone; a stray photo is not worth an error */
      }
    }
    if (shown?.id === id) setShown(null);
    router.refresh();
  }

  const shellTurns: ShellTurn[] = turns.map((turn) =>
    turn.shown
      ? {
          id: turn.id,
          role: turn.role,
          text: turn.text,
          card: {
            title: t("result.title"),
            open: open === "posts" && (stage && turn.shown.id ? shown?.id === turn.shown.id : shown === turn.shown),
            onOpen: () => {
              if (!stage || shown?.id !== turn.shown!.id) setShown(turn.shown!);
              setOpen("posts");
            },
          },
        }
      : { id: turn.id, role: turn.role, text: turn.text }
  );

  const allText = shown
    ? shown.set.posts.map((p) => `${PLATFORMS[p.platform].label}\n${postClipboardText(p)}`).join("\n\n---\n\n")
    : "";
  const missing = shown ? shown.platforms.filter((p) => !shown.set.posts.some((post) => post.platform === p)) : [];

  const work =
    editing && shown?.id
      ? {
          title: history.find((r) => r.id === shown.id)?.description.slice(0, 34) || t("result.title"),
          status: t("stage.status", { count: shown.set.posts.length }),
          primary: { label: t("stage.approveAll"), icon: <CalendarCheck className="h-4 w-4" aria-hidden="true" />, onClick: () => setApproving(true) },
          actions: (
            <>
              {client && shown.id && <ClientLinkMenu kind="posts" id={shown.id} before={saveNow} credits={editEstimate.credits} disabled={running} onUse={(c) => change(c.body, shown.set.posts.find((p) => p.platform === c.part)?.platform ?? null)} />}
              <VersionsMenu
                tool="posts"
                id={shown.id}
                before={saveNow}
                disabled={running}
                onRestored={(content) => {
                  const set = parseStoredPostSet(content);
                  if (!set || !shown.id) return;
                  newest.current.set(shown.id, set);
                  setShownSet(timed({ ...shown, set }));
                  setRevision((v) => v + 1);
                }}
              />
              {!editor && (
                <button type="button" onClick={() => setApproving(true)} data-testid="posts-approve-all" className={OPTION}>
                  <CalendarCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("stage.approveAll")}
                </button>
              )}
              <CopyButton text={byTime(shown.set.posts).map((p) => `${PLATFORMS[p.platform].label}\n${postClipboardText(p)}`).join("\n\n---\n\n")} label={tShell("posts.copyAll")} />
            </>
          ),
          body: (
            <>
            {shown.id && <div className="px-4 pt-4"><PriceCheck tool="posts" id={shown.id} stamp={`${revision}-${saving === "saved"}`} back={`/dashboard/posts?record=${shown.id}`} /></div>}
            <PostsBoard
              posts={shown.set.posts}
              revision={revision}
              picked={picked}
              onPick={setPicked}
              onTyped={(platform, words) => handPost(platform, readTyped(platform, words))}
              onTime={(platform, at) => handPost(platform, { at })}
              onSwap={(a, b) => keepPosts(swapTimes(shown.set.posts, a, b))}
              onApprove={toggleApproval}
              picture={(platform) => (shown.id && shown.set.image ? <PostPicture id={shown.id} platform={platform} image={shown.set.image} label={PLATFORMS[platform].label} /> : null)}
              disabled={running}
              editor={editor}
              versions={monthly ? { onAsk: (p) => void versions(p, null), onChoose: (p, letter) => void versions(p, letter), credits: versionsEstimate.credits } : null}
              note={
                <p role="status" data-testid="posts-saved" data-state={saving ?? "none"} className={`min-h-4 text-center text-xs ${saving === "failed" ? "text-danger" : "text-muted"}`}>
                  {saving === "saving" ? t("stage.saving") : saving === "saved" ? t("stage.saved") : saving === "failed" ? t("stage.notSaved") : missing.length > 0 ? missing.map((p) => t("result.missing", { platform: PLATFORMS[p].label })).join(" ") : <>{t("stage.hint")} <span className="hidden lg:inline">{t("stage.hintDrag")}</span></>}
                </p>
              }
            />
            </>
          ),
        }
      : open === "posts" && shown
      ? {
          title: t("result.title"),
          actions: <CopyButton text={allText} label={tShell("posts.copyAll")} variant="icon" />,
          body: (
            <ol data-testid="posts-result" className="space-y-6">
              {shown.set.posts.map((post) => {
                const spec = PLATFORMS[post.platform];
                const clipboard = postClipboardText(post);
                return (
                  <li key={post.platform}>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-foreground">{spec.label}</h3>
                      <span className="text-[11px] text-muted">{t("result.chars", { count: clipboard.length, max: spec.maxChars })}</span>
                    </div>
                    {shown.id && shown.set.image && (
                      <PostPicture id={shown.id} platform={post.platform} image={shown.set.image} label={spec.label} />
                    )}
                    <p className="mt-2 whitespace-pre-wrap text-sm text-body">{post.text}</p>
                    {post.hashtags.length > 0 && <p className="mt-2 text-xs text-muted">{post.hashtags.join(" ")}</p>}
                    <CopyButton text={clipboard} label={tShell("posts.copyOne", { platform: spec.label })} variant="icon" />
                  </li>
                );
              })}
              {missing.map((p) => (
                <li key={p} className="text-xs text-muted">
                  {t("result.missing", { platform: PLATFORMS[p].label })}
                </li>
              ))}
            </ol>
          ),
        }
      : planning && open === "month" && month.plan
        ? {
            title: tMonth("title"),
            actions: <button type="button" disabled={running || month.writing !== null} data-testid="month-new" onClick={() => { month.setPlan(null); setOpen(null); composerRef.current?.focus(); }} className={OPTION}>{tMonth("new")}</button>,
            body: <MonthPlan month={month} busy={running} onOpen={(id) => void openWritten(id)} />,
          }
      : open === "recent"
        ? {
            title: t("history.title"),
            body:
              history.length === 0 ? (
                <p className="text-xs text-muted">{t("history.empty")}</p>
              ) : (
                <ul className="row-list">
                  {history.map((row) => (
                    <li key={row.id} className="flex items-center justify-between gap-3 py-2">
                      <button
                        type="button"
                        disabled={!row.set}
                        onClick={() => {
                          if (!row.set) return;
                          setShown({ id: row.id, set: row.set, platforms: row.platforms });
                          setOpen("posts");
                        }}
                        className="min-w-0 flex-1 text-start disabled:cursor-default"
                      >
                        <p className="break-words text-sm text-foreground">{row.description}</p>
                        <p className="text-[11px] text-muted">
                          {row.set ? row.platforms.map((p) => PLATFORMS[p].label).join(" · ") : t("history.failed")}
                          {" · "}
                          {new Date(row.createdAt).toLocaleDateString(locale)}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => remove(row.id)}
                        aria-label={t("history.delete")}
                        className="inline-flex h-11 w-11 items-center justify-center rounded-item text-muted hover:text-foreground"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              ),
          }
        : null;

  return (
    <>
    {approving && shown && (
      <ApprovePosts
        posts={shown.set.posts}
        busy={approveBusy}
        onApprove={(platforms) => void approve(platforms).then(() => setApproving(false))}
        onCalendar={calendar}
        onClose={() => setApproving(false)}
      />
    )}
    <ToolShell
      ref={composerRef}
      name={tNames("posts")}
      history={
        stage
          ? {
              open: listOpen,
              onToggle: () => setListOpen((v) => !v),
              onNew: () => {
                setMonthMode(false);
                setShown(null);
                setOpen(null);
                composerRef.current?.focus();
              },
              newLabel: t("stage.new"),
              column: (
                <ShellHistoryColumn
                  rows={history.filter((row) => row.set).map((row) => ({ id: row.id, title: row.description }))}
                  activeId={shown?.id ?? null}
                  onOpen={(id) => {
                    const row = history.find((r) => r.id === id);
                    if (!row?.set) return;
                    setMonthMode(false);
                    setShown({ id: row.id, set: row.set, platforms: row.platforms });
                    setOpen("posts");
                  }}
                  onDelete={remove}
                  onNavigate={() => {
                    if (window.innerWidth < 768) setListOpen(false);
                  }}
                />
              ),
            }
          : undefined
      }
      turns={shellTurns}
      empty={{
        heading: t("empty.heading"),
        why: t("empty.why"),
        examples: [
          // A day that is coming, in the words of somebody with a business (components/business/business-day.tsx).
          { key: day ? "day" : "event", label: day || t("empty.examples.event") },
          { key: "offer", label: t("empty.examples.offer") },
          { key: "hire", label: t("empty.examples.hire") },
        ],
      }}
      working={
        running ? (
          <span className="inline-flex items-center gap-2 text-xs text-muted">
            <ThinkingIndicator size="sm" />
            {planning ? tMonth("planning") : editing ? t("stage.changing") : t("form.generating")}
          </span>
        ) : null
      }
      placeholder={planning ? (month.plan ? tMonth("change") : tMonth("about")) : editing ? (picked ? (editor ? tShell("editor.changeThis") : tShell("box.placeholder", { name: PLATFORMS[picked].label })) : t("stage.changeAll")) : t("form.shortPlaceholder")}
      sending={running}
      onSend={(text) => void (planning ? plan(text.slice(0, month.plan ? MONTH_WORDS : MAX_DESCRIPTION_CHARS / 2)) : editing ? change(text) : write(text))}
      onStop={() => stopWork(abortRef.current)}
      initialText={initialDescription}
      onLengthChange={setLength}
      attach={
        pictures && !editing && !planning && pictureSource === "own"
          ? { accept: ACCEPTED_ATTACHMENT_IMAGE_TYPES.join(","), label: t("picture.attach"), onFiles: addOwnPhoto }
          : undefined
      }
      tray={
        pictures && !editing && !planning && pictureSource === "own" ? (
          ownPhoto ? (
            <p data-testid="posts-photo-chip" className="mb-2 flex min-h-[44px] max-w-full items-center gap-2 rounded-item bg-panel px-2 py-1 text-xs text-foreground">
              <Image src={ownPhoto.preview} alt="" width={36} height={36} unoptimized className="h-9 w-9 shrink-0 rounded-item object-cover" />
              <span className="min-w-0 flex-1">
                <span className="block max-w-[16rem] truncate">{ownPhoto.file.name}</span>
                <span className="block text-[11px] text-muted">{t("picture.ready")}</span>
              </span>
              <button
                type="button"
                onClick={() => setOwnPhoto(null)}
                aria-label={t("picture.none")}
                data-testid="posts-photo-remove"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-item text-muted hover:bg-panel-hover hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </p>
          ) : (
            <p className="mb-2 text-[11px] text-muted">{t("picture.needPhoto")}</p>
          )
        ) : undefined
      }
      // Which networks and which picture belong to new posts; over open ones the field is one row.
      options={editing && editor ? [] : [
        <span key="platforms" className="relative">
          <button
            type="button"
            onClick={() => setChoosing((v) => (v === "platforms" ? null : "platforms"))}
            aria-expanded={choosing === "platforms"}
            data-testid="posts-platforms"
            className={OPTION}
          >
            {tShell("posts.platforms", { count: platforms.length > 0 ? platforms.length : POST_PLATFORMS.length })}
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          {choosing === "platforms" && (
            <fieldset className="surface absolute bottom-full start-0 z-10 mb-2 w-64 space-y-1">
              <legend className="sr-only">{t("form.platforms")}</legend>
              {POST_PLATFORMS.map((p) => (
                <label key={p} className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-foreground">
                  <input type="checkbox" checked={platforms.includes(p)} onChange={() => togglePlatform(p)} />
                  <span className="flex-1">{PLATFORMS[p].label}</span>
                  <span className="text-[11px] text-muted">{t("form.upTo", { max: PLATFORMS[p].maxChars })}</span>
                </label>
              ))}
            </fieldset>
          )}
        </span>,
        ...(monthly
          ? [
              <button key="month" type="button" aria-pressed={planning} data-testid="posts-month" onClick={() => { setChoosing(null); setMonthMode(!planning); setOpen(!planning && month.plan ? "month" : null); }} className={OPTION}><CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />{tMonth("title")}</button>,
              // In the place of the picture: one of the two is there, never both.
              ...(planning && !month.plan ? [<MonthChoices key="picture" month={month} />] : []),
            ]
          : []),
        ...(pictures && !planning
          ? [
              <span key="picture" className="relative">
                <button
                  type="button"
                  onClick={() => setChoosing((v) => (v === "picture" ? null : "picture"))}
                  aria-expanded={choosing === "picture"}
                  data-testid="posts-picture"
                  className={OPTION}
                >
                  <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                  {pictureSource === "none" ? t("picture.option") : pictureNames[pictureSource]}
                </button>
                {choosing === "picture" && (
                  <fieldset className="surface absolute bottom-full start-0 z-10 mb-2 w-72 space-y-1">
                    <legend className="sr-only">{t("picture.option")}</legend>
                    {pictureSources.map((s) => (
                      <label key={s} className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-foreground">
                        <input
                          type="radio"
                          name="posts-picture-source"
                          checked={pictureSource === s}
                          onChange={() => setPictureSource(s)}
                          // A press on the choice already made closes the
                          // list too: no change event fires for it, and an
                          // open list sits over the send button.
                          onClick={() => setChoosing(null)}
                        />
                        {pictureNames[s]}
                      </label>
                    ))}
                  </fieldset>
                )}
              </span>,
            ]
          : []),
        ...(stage ? [] : [<button
          key="recent"
          type="button"
          onClick={() => setOpen((v) => (v === "recent" ? null : "recent"))}
          aria-pressed={open === "recent"}
          data-testid="posts-recent"
          className={OPTION}
        >
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          {t("history.title")}
        </button>]),
      ]}
      footer={
        <>
          {editing && picked && <ChosenBox label={PLATFORMS[picked].label} onClear={() => setPicked(null)} />}
          {!running && length > 0 && <CostEstimateHint credits={planning ? monthEstimate.credits : editing ? editEstimate.credits : estimate.credits} />}
          {planning && !month.plan && month.plans && <p data-testid="month-none" className="mt-1.5 text-[13px] text-muted">{tMonth("none")}</p>}
          {!editing && <p className="mt-1.5 text-[11px] text-muted">{t("limits.no_publish")}</p>}
        </>
      }
      work={work}
      onCloseWork={() => { setOpen(backToMonth.current && open === "posts" ? "month" : null); backToMonth.current = false; }}
    />
    </>
  );
}

/**
 * One post's picture at its platform's own size: drawn at that aspect ratio
 * (POST_IMAGE_SIZES), fetched cut from api/posts/[id]/image, with a button
 * that downloads exactly that file and, for an Unsplash photo, its credit.
 */
function PostPicture({
  id,
  platform,
  image,
  label,
}: {
  id: string;
  platform: PostPlatform;
  image: NonNullable<PostSet["image"]>;
  label: string;
}) {
  const t = useTranslations("posts");
  const { width, height } = POST_IMAGE_SIZES[platform];
  const src = `/api/posts/${id}/image?platform=${platform}`;
  return (
    <figure className="mt-2" data-testid="post-picture" data-platform={platform}>
      <Image
        src={src}
        alt=""
        width={width}
        height={height}
        unoptimized
        loading="lazy"
        className="h-auto w-full max-w-sm rounded-item bg-panel object-cover"
      />
      <figcaption className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
        <span>
          {width} × {height}
          {image.kind === "unsplash" && (
            <>
              {" · "}
              {t.rich("picture.credit", {
                name: image.photographerName,
                author: (chunks) => (
                  <a href={withUnsplashUtm(image.photographerUrl)} target="_blank" rel="noreferrer" className="underline">
                    {chunks}
                  </a>
                ),
                unsplash: (chunks) => (
                  <a href={UNSPLASH_HOME_URL} target="_blank" rel="noreferrer" className="underline">
                    {chunks}
                  </a>
                ),
              })}
            </>
          )}
        </span>
        <a
          href={`${src}&download=1`}
          download
          data-testid="post-picture-download"
          className="inline-flex min-h-[44px] items-center gap-1 text-foreground hover:underline"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          {t("picture.download", { platform: label })}
        </a>
      </figcaption>
    </figure>
  );
}
