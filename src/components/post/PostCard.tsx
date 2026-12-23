"use client";

import Image from "next/image";
import Link from "next/link";
import { EyeOff, Gamepad2, MessageSquare } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { ProfileHoverCard } from "@/components/profile/ProfileHoverCard";
import { AdminBadge, LevelBadge } from "@/components/ui/LevelBadge";
import { StarButton } from "@/components/post/StarButton";
import { BookmarkButton } from "@/components/post/BookmarkButton";
import { RatingBadge } from "@/components/post/RatingBadge";
import { PostMenu } from "@/components/post/PostMenu";
import { usePostRemoved } from "@/components/post/interaction-store";
import type { FeedPostWithViewer, Profile } from "@/lib/types";
import { cn, compactNumber, excerpt, readingTime, timeAgo } from "@/lib/utils";

/**
 * A review in the feed.
 *
 * The whole card is a link to the post. The link is an absolutely positioned
 * layer underneath everything; the header, body and footer sit above it but
 * are `pointer-events-none`, so a click anywhere on the text falls through to
 * the link. Only real controls (author, game chip, star, bookmark, menu) opt
 * back in with `pointer-events-auto`.
 *
 * Before this, the text layers were z-10 *and* hit-testable, so they swallowed
 * clicks: tapping a title or excerpt did nothing, and only the card's padding
 * opened the post. A wrapping <a> isn't an option — the buttons inside would
 * be illegal nested interactive content.
 */
export function PostCard({
  post,
  viewer,
  compact = false,
}: {
  post: FeedPostWithViewer;
  viewer: Profile | null;
  compact?: boolean;
}) {
  const removed = usePostRemoved(post.id);
  if (removed) return null;

  const canInteract = Boolean(viewer);

  return (
    <article
      className={cn(
        "glass card-interactive group relative rounded-3xl",
        compact ? "p-4" : "p-5 sm:p-6",
        post.is_hidden && "opacity-60 ring-1 ring-danger/30",
      )}
    >
      {/* Whole-card click target, sitting beneath the content. */}
      <Link
        href={`/post/${post.id}`}
        className="absolute inset-0 z-0 rounded-3xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400"
        aria-label={`Read: ${post.title}`}
      />

      {post.is_hidden && (
        <p className="pointer-events-none relative z-10 mb-3 inline-flex items-center gap-1.5 rounded-pill border border-danger/40 bg-danger/12 px-2.5 py-1 text-[0.68rem] font-bold uppercase tracking-widest text-danger">
          <EyeOff className="h-3 w-3" />
          Hidden by a moderator
        </p>
      )}

      {/* ── Header ── */}
      {/* z-30, above the body (z-10) and footer (z-20): the "…" menu and the
          author hover card drop down out of the header and must paint over the
          rest of the card, not under the score badge. */}
      <header className="pointer-events-none relative z-30 flex items-start gap-3">
        <ProfileHoverCard username={post.author_username}>
          <Link href={`/u/${post.author_username}`} className="shrink-0" tabIndex={-1}>
            <Avatar
              username={post.author_username}
              avatarUrl={post.author_avatar_url}
              level={post.author_level}
              size={compact ? "sm" : "md"}
            />
          </Link>
        </ProfileHoverCard>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Link
              href={`/u/${post.author_username}`}
              className="pointer-events-auto truncate font-display text-sm font-bold transition-colors hover:text-brand-300"
            >
              {post.author_display_name || post.author_username}
            </Link>
            <LevelBadge level={post.author_level} size="xs" />
            {post.author_role === "admin" && <AdminBadge />}
          </div>

          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-ink-faint">
            <span className="truncate">@{post.author_username}</span>
            <span aria-hidden="true">·</span>
            {/*
              suppressHydrationWarning is the right tool here, not a silencer:
              `toLocaleString()` formats in the runtime's own locale and
              `timeAgo` is relative to now, so both legitimately differ between
              server render and hydration. React's own guidance for timestamps
              is to let the client value win.
            */}
            <time
              dateTime={post.created_at}
              title={new Date(post.created_at).toLocaleString()}
              suppressHydrationWarning
            >
              {timeAgo(post.created_at)}
            </time>
            {!compact && (
              <>
                <span aria-hidden="true">·</span>
                <span>{readingTime(post.content)}</span>
              </>
            )}
          </div>
        </div>

        <div className="pointer-events-auto relative z-20">
          <PostMenu post={post} viewer={viewer} />
        </div>
      </header>

      {/* ── Body ── */}
      <div className="pointer-events-none relative z-10 mt-4 flex gap-4">
        <div className="min-w-0 flex-1">
          {post.game_name && (
            <Link
              href={`/games/${post.game_slug}`}
              className="pointer-events-auto relative mb-2 inline-flex max-w-full items-center gap-1.5 rounded-pill border border-brand-400/25 bg-brand-500/12 px-2.5 py-1 text-[0.68rem] font-bold uppercase tracking-wide text-brand-200 transition-colors hover:border-brand-400/50 hover:bg-brand-500/20"
            >
              <Gamepad2 className="h-3 w-3 shrink-0" />
              <span className="truncate">{post.game_name}</span>
            </Link>
          )}

          <h2
            className={cn(
              "break-words font-display font-extrabold leading-snug tracking-tight text-ink transition-colors group-hover:text-brand-100",
              compact ? "text-base" : "text-lg sm:text-xl",
            )}
          >
            {post.title}
          </h2>

          <p
            className={cn(
              "mt-1.5 whitespace-pre-line break-words text-sm leading-relaxed text-ink-muted",
              compact ? "line-clamp-2" : "line-clamp-5",
            )}
          >
            {excerpt(post.content, compact ? 140 : 260)}
          </p>
        </div>

        {post.rating !== null && !compact && (
          <RatingBadge rating={post.rating} size="md" className="shrink-0" />
        )}
      </div>

      {/*
        ── Attachment ──
        A capped 16:9 frame with object-cover keeps every card in the feed on
        the same rhythm however varied the uploads are. The full image is on
        the post page.
      */}
      {post.image_url && (
        <div
          className={cn(
            "pointer-events-none relative z-10 mt-3.5 overflow-hidden rounded-2xl border border-white/10 bg-abyss/40",
            compact ? "aspect-[16/7]" : "aspect-[16/9]",
          )}
        >
          <Image
            src={post.image_url}
            alt=""
            fill
            sizes="(max-width: 768px) 100vw, 42rem"
            className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
          />
          <span
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-void/70 to-transparent"
          />
        </div>
      )}

      {/* ── Actions ── */}
      <footer className="pointer-events-none relative z-20 mt-4 flex items-center gap-2">
        <span className="pointer-events-auto">
          <StarButton
            targetId={post.id}
            starred={post.viewer_starred}
            count={post.star_count}
            canInteract={canInteract}
          />
        </span>

        <Link
          href={`/post/${post.id}#comments`}
          aria-label={`${post.comment_count} comments`}
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-pill border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-ink-muted transition-all hover:border-brand-400/40 hover:text-brand-300"
        >
          <MessageSquare className="h-4 w-4" />
          <span className="stat text-xs font-bold">{compactNumber(post.comment_count)}</span>
        </Link>

        <span className="ml-auto flex items-center gap-2">
          {post.rating !== null && compact && <RatingBadge rating={post.rating} size="sm" />}
          <span className="pointer-events-auto">
            <BookmarkButton
              postId={post.id}
              bookmarked={post.viewer_bookmarked}
              canInteract={canInteract}
            />
          </span>
        </span>
      </footer>
    </article>
  );
}
