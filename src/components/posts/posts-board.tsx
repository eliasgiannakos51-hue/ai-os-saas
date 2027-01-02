"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CalendarPlus, Check, Clock, ExternalLink } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { CopyButton } from "@/components/ui/copy-button";
import { PLATFORMS, postClipboardText, type Post, type PostPlatform } from "@/lib/posts/platforms";
import { byTime, pictureShape, writeAddress } from "@/lib/posts/plan";

/** An hour as the approved picture writes it: «Παρ 18:00», «Fri 18:00»; past this week, with its date. */
function useHour() {
  const locale = useLocale();
  return (iso: string | null | undefined) => {
    if (!iso) return "";
    const d = new Date(iso);
    const week = d.getTime() - Date.now() < 6 * 86_400_000 && d.getTime() > Date.now() - 86_400_000;
    return d.toLocaleString(locale, { weekday: "short", ...(week ? {} : { day: "numeric" as const, month: "short" as const }), hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  };
}

/** `datetime-local` speaks the person's own clock, with no zone in it. */
const local = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

/**
 * THE POSTS SCREEN THE OWNER APPROVED (docs/design/approved/13-Posts.png, «5.
 * POSTS: ΝΕΑ ΟΘΟΝΗ»), behind the switch "posts-stage": a column for each post
 * in the order they go out, its day and hour over it. A press picks one and the
 * field then changes that one alone; its words are typed over where they stand;
 * its hour is pressed, or the post dragged onto another to swap hours.
 */
export function PostsBoard({
  posts,
  revision,
  picked,
  onPick,
  onTyped,
  onTime,
  onSwap,
  onApprove,
  picture,
  disabled,
  editor,
  note,
  versions = null,
}: {
  posts: readonly Post[];
  /** Changes when the words are not the ones typed here: an answer, an older version, other posts. */
  revision: number;
  picked: PostPlatform | null;
  onPick: (platform: PostPlatform | null) => void;
  onTyped: (platform: PostPlatform, words: string) => void;
  onTime: (platform: PostPlatform, iso: string) => void;
  onSwap: (a: PostPlatform, b: PostPlatform) => void;
  onApprove: (platform: PostPlatform) => void;
  picture: (platform: PostPlatform) => ReactNode;
  disabled: boolean;
  /** The editor layout has room for a column each; the old pane shows two. */
  editor: boolean;
  note: ReactNode;
  /** Other versions of a post (lib/posts/versions.ts): asked for, and one of them put in its place. */
  versions?: { onAsk: (platform: PostPlatform) => void; onChoose: (platform: PostPlatform, letter: string) => void; credits: number } | null;
}) {
  const t = useTranslations("posts.stage");
  const hour = useHour();
  const [dragged, setDragged] = useState<PostPlatform | null>(null);
  const [over, setOver] = useState<PostPlatform | null>(null);
  const now = Date.now();

  return (
    <div className="flex flex-col gap-4" data-testid="posts-stage">
      {note}
      <ol className={`mx-auto grid w-full items-start gap-4 ${editor ? "sm:grid-cols-2 lg:grid-cols-[repeat(auto-fit,minmax(200px,1fr))]" : "sm:grid-cols-2"}`} style={editor ? { maxWidth: posts.length * 280 } : undefined}>
        {byTime(posts).map((post) => {
          const spec = PLATFORMS[post.platform];
          const on = picked === post.platform;
          const late = Boolean(post.at) && Date.parse(post.at!) <= now;
          return (
            <li
              key={post.platform}
              data-testid="post-column"
              data-platform={post.platform}
              data-approved={post.approvedAt ? "true" : "false"}
              className={`flex min-w-0 flex-col gap-2 ${dragged === post.platform ? "opacity-40" : ""}`}
              onDragOver={(e) => {
                if (!dragged || dragged === post.platform) return;
                e.preventDefault();
                setOver(post.platform);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragged && dragged !== post.platform) onSwap(dragged, post.platform);
                setDragged(null);
                setOver(null);
              }}
            >
              <label className={`relative inline-flex min-h-[44px] items-center gap-2 self-start rounded-item px-1.5 text-sm hover:text-foreground lg:min-h-8 ${late ? "text-danger" : "text-muted"}`}>
                <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span data-testid="post-hour" className="tabular-nums">{hour(post.at)}</span>
                <input
                  type="datetime-local"
                  value={post.at ? local(post.at) : ""}
                  disabled={disabled}
                  aria-label={t("hourOf", { platform: spec.label })}
                  data-testid="post-time"
                  onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* the field itself is still there to type in */ } }}
                  onChange={(e) => {
                    const d = new Date(e.target.value);
                    if (Number.isFinite(d.getTime())) onTime(post.platform, d.toISOString());
                  }}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0 focus-visible:opacity-100"
                />
              </label>
              <article
                data-testid="post-card"
                className={`flex flex-col gap-3 rounded-card border bg-panel p-3 ${on ? "border-foreground ring-1 ring-foreground" : over === post.platform ? "border-muted" : "border-border"}`}
                onClick={() => !on && onPick(post.platform)}
              >
                <button
                  type="button"
                  draggable={!disabled}
                  onDragStart={(e) => {
                    setDragged(post.platform);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", post.platform);
                  }}
                  onDragEnd={() => { setDragged(null); setOver(null); }}
                  aria-pressed={on}
                  data-testid="post-pick"
                  onClick={(e) => { e.stopPropagation(); onPick(on ? null : post.platform); }}
                  className="flex min-h-[44px] items-center justify-between gap-2 text-start lg:min-h-8"
                >
                  <span className="text-sm font-semibold text-foreground">{spec.label}</span>
                  <span className="editor-tag shrink-0">{pictureShape(post.platform)}</span>
                </button>
                {picture(post.platform)}
                <Words post={post} revision={revision} disabled={disabled} label={t("wordsOf", { platform: spec.label })} onTyped={(words) => onTyped(post.platform, words)} />
                {versions && <Versions post={post} disabled={disabled} {...versions} />}
                <p className="text-[11px] tabular-nums text-muted" data-testid="post-chars">
                  {postClipboardText(post).length} / {spec.maxChars}
                </p>
                <div className="flex items-center gap-1">
                  <CopyButton text={postClipboardText(post)} label={t("copyOne", { platform: spec.label })} variant="icon" />
                  <a href={writeAddress(post.platform, postClipboardText(post))} target="_blank" rel="noreferrer" aria-label={t("openOn", { platform: spec.label })} title={t("openOn", { platform: spec.label })} data-testid="post-open" className="inline-flex h-11 w-11 items-center justify-center rounded-item text-muted hover:bg-panel-hover hover:text-foreground">
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  </a>
                  <button
                    type="button"
                    disabled={disabled || (!post.approvedAt && late)}
                    aria-pressed={Boolean(post.approvedAt)}
                    onClick={(e) => { e.stopPropagation(); onApprove(post.platform); }}
                    data-testid="post-approve"
                    title={late && !post.approvedAt ? t("late") : undefined}
                    className={`ms-auto inline-flex min-h-[44px] items-center gap-1.5 rounded-item border px-2.5 text-xs disabled:opacity-40 lg:min-h-9 ${post.approvedAt ? "border-success text-success" : "border-border text-foreground hover:border-foreground/40"}`}
                  >
                    {post.approvedAt && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                    {post.approvedAt ? t("approved") : t("approve")}
                  </button>
                </div>
              </article>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** The letters of a post's versions with the one that is there pressed; or the press that asks for two more, with its price. */
function Versions({ post, disabled, onAsk, onChoose, credits }: { post: Post; disabled: boolean; onAsk: (platform: PostPlatform) => void; onChoose: (platform: PostPlatform, letter: string) => void; credits: number }) {
  const tMonth = useTranslations("postsMonth");
  if (!post.versions?.length)
    return <button type="button" disabled={disabled} data-testid="post-versions" onClick={(e) => { e.stopPropagation(); onAsk(post.platform); }} className="btn-quiet self-start">{tMonth("versions", { credits })}</button>;
  return (
    <div role="group" aria-label={tMonth("versionsOf", { platform: PLATFORMS[post.platform].label })} className="flex gap-1">
      {[{ letter: post.letter ?? "A" }, ...post.versions].map((v) => v.letter).sort().map((letter) => (
        <button key={letter} type="button" disabled={disabled} aria-pressed={letter === (post.letter ?? "A")} aria-label={tMonth("version", { letter })} data-testid="post-version" onClick={(e) => { e.stopPropagation(); if (letter !== (post.letter ?? "A")) onChoose(post.platform, letter); }} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-item text-sm text-muted hover:text-foreground aria-pressed:bg-panel-hover aria-pressed:text-foreground lg:min-h-9 lg:min-w-9">{letter}</button>
      ))}
    </div>
  );
}

/** A post's words with their hashtags, as they are pasted, in one box as tall as they are. */
function Words({ post, revision, disabled, label, onTyped }: { post: Post; revision: number; disabled: boolean; label: string; onTyped: (words: string) => void }) {
  const [words, setWords] = useState(() => postClipboardText(post));
  const box = useRef<HTMLTextAreaElement>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- what is typed here stays as typed; only words from elsewhere replace it
  useEffect(() => setWords(postClipboardText(post)), [revision, post.platform]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [words]);
  return (
    <textarea
      ref={box}
      value={words}
      disabled={disabled}
      rows={2}
      maxLength={PLATFORMS[post.platform].maxChars}
      aria-label={label}
      data-testid="post-words"
      onChange={(e) => {
        setWords(e.target.value);
        onTyped(e.target.value);
      }}
      onBlur={() => setWords(postClipboardText(post))}
      className="w-full resize-none overflow-hidden rounded-item bg-transparent text-sm leading-relaxed text-body outline-none focus-visible:ring-2 focus-visible:ring-foreground/40"
    />
  );
}

/**
 * «APPROVE AND SCHEDULE»: every post with its hour and its first words, and a
 * tick for each. NOTHING IS TICKED FOR THE PERSON: an approval is theirs, one
 * post at a time, and the box says what will and will not happen at that hour.
 */
export function ApprovePosts({ posts, busy, onApprove, onCalendar, onClose }: { posts: readonly Post[]; busy: boolean; onApprove: (platforms: PostPlatform[]) => void; onCalendar: () => void; onClose: () => void }) {
  const t = useTranslations("posts.stage");
  const hour = useHour();
  const [ticked, setTicked] = useState<PostPlatform[]>([]);
  const panel = useRef<HTMLDivElement>(null);
  const waiting = byTime(posts).filter((p) => !p.approvedAt);
  const approved = posts.filter((p) => p.approvedAt);
  useEffect(() => {
    panel.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-background/70 p-4 sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="approve-title" data-testid="approve-posts" className="flex max-h-[85vh] w-full max-w-lg flex-col gap-4 overflow-y-auto rounded-card border border-border bg-panel p-5 outline-none">
        <h2 id="approve-title" className="text-base font-semibold text-foreground">{t("approveTitle")}</h2>
        <p className="text-sm leading-relaxed text-muted">{t("approveWhat")}</p>
        <ul className="flex flex-col gap-1">
          {waiting.map((p) => {
            const late = !p.at || Date.parse(p.at) <= Date.now();
            return (
              <li key={p.platform}>
                <label className={`flex min-h-[44px] items-start gap-3 rounded-item p-2 text-sm hover:bg-panel-hover ${late ? "opacity-60" : "cursor-pointer"}`}>
                  <input type="checkbox" disabled={late} checked={ticked.includes(p.platform)} data-testid="approve-tick" data-platform={p.platform} onChange={() => setTicked((v) => (v.includes(p.platform) ? v.filter((x) => x !== p.platform) : [...v, p.platform]))} className="mt-1" />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap justify-between gap-x-3 text-foreground">
                      {PLATFORMS[p.platform].label}
                      <span className={late ? "text-danger" : "tabular-nums text-muted"}>{late ? t("late") : hour(p.at)}</span>
                    </span>
                    <span className="line-clamp-2 text-xs text-muted">{p.text}</span>
                  </span>
                </label>
              </li>
            );
          })}
          {waiting.length === 0 && <li className="p-2 text-sm text-foreground">{t("allApproved")}</li>}
        </ul>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {approved.length > 0 && (
            <button type="button" onClick={onCalendar} data-testid="posts-calendar" className="btn-quiet me-auto">
              <CalendarPlus className="h-4 w-4" aria-hidden="true" />
              {t("calendar")}
            </button>
          )}
          <button type="button" onClick={onClose} className="btn-quiet">{t("close")}</button>
          {waiting.length > 0 && (
            <button type="button" disabled={ticked.length === 0 || busy} onClick={() => onApprove(ticked)} data-testid="approve-confirm" className="btn-quiet">
              <Check className="h-4 w-4" aria-hidden="true" />
              {t("approveCount", { count: ticked.length })}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
