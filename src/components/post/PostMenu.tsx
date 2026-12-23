"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { EyeOff, Flag, Link2, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { markPostRemoved } from "@/components/post/interaction-store";
import { deletePost, setPostHidden } from "@/lib/actions";
import type { FeedPost, Profile } from "@/lib/types";
import { cn } from "@/lib/utils";

const ITEM =
  "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors";

/**
 * The "…" menu on a review: copy link, edit, report, hide, delete.
 *
 * Shared by the feed card and the post page, which previously had no menu at
 * all — once you opened a review you had to go back to the feed to edit or
 * delete it.
 *
 * `onPage` changes what happens after a delete: on the post page there is
 * nothing left to look at, so it navigates away instead of removing a card.
 */
export function PostMenu({
  post,
  viewer,
  onPage = false,
}: {
  post: Pick<FeedPost, "id" | "title" | "author_id" | "is_hidden">;
  viewer: Profile | null;
  onPage?: boolean;
}) {
  const router = useRouter();
  const { push } = useToast();
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const [, startTransition] = useTransition();
  const wrapRef = useRef<HTMLDivElement>(null);

  const isOwner = viewer?.id === post.author_id;
  const isAdmin = viewer?.role === "admin";

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const copyLink = async () => {
    setOpen(false);
    const url = `${window.location.origin}/post/${post.id}`;
    try {
      // Native share sheet on phones, clipboard everywhere else.
      if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
        await navigator.share({ title: post.title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      push("Link copied.", "success");
    } catch (error) {
      // Dismissing the share sheet throws AbortError; that's not a failure.
      if (error instanceof DOMException && error.name === "AbortError") return;
      push("Couldn't copy the link.", "error");
    }
  };

  const remove = async () => {
    setOpen(false);
    const ok = await confirm({
      variant: "danger",
      title: "Delete this review?",
      body: `"${post.title}" and all of its comments go permanently, along with the EXP it earned. This can't be undone.`,
      confirmLabel: "Delete permanently",
    });
    if (!ok) return;

    startTransition(async () => {
      const outcome = await deletePost(post.id);
      if (!outcome.ok) {
        push(outcome.error, "error");
        return;
      }
      push("Review deleted.", "success");
      markPostRemoved(post.id);
      if (onPage) router.replace("/feed");
      else router.refresh();
    });
  };

  const toggleHidden = async () => {
    setOpen(false);
    const hiding = !post.is_hidden;

    const result = await confirm({
      variant: hiding ? "warning" : "success",
      title: hiding ? "Hide this review?" : "Restore this review?",
      body: hiding
        ? "It disappears from the feed and search for everyone except the author and admins. The author is notified. Nothing is deleted."
        : "It returns to the feed and becomes visible to everyone again.",
      confirmLabel: hiding ? "Hide it" : "Restore it",
      reason: hiding
        ? {
            label: "Reason",
            placeholder: "Why is this being hidden?",
            hint: "Shown to the author and recorded in the moderation log.",
          }
        : undefined,
    });
    if (!result) return;

    startTransition(async () => {
      const outcome = await setPostHidden(post.id, hiding, result.reason || undefined);
      if (!outcome.ok) {
        push(outcome.error, "error");
        return;
      }
      push(outcome.message ?? "Done.", "success");
      // A hidden post leaves public lists; the post page itself stays and
      // re-renders with its "hidden" banner.
      if (hiding && !onPage) markPostRemoved(post.id);
      router.refresh();
    });
  };

  return (
    <div ref={wrapRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="More options"
        aria-haspopup="menu"
        aria-expanded={open}
        className="grid h-8 w-8 place-items-center rounded-lg text-ink-faint transition-colors hover:bg-white/6 hover:text-ink"
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>

      {open && (
        <div
          role="menu"
          className="popover absolute right-0 z-30 mt-1 w-48 origin-top-right animate-rise overflow-hidden rounded-xl p-1"
        >
          <button
            type="button"
            role="menuitem"
            onClick={copyLink}
            className={cn(ITEM, "text-ink-muted hover:bg-white/6 hover:text-ink")}
          >
            <Link2 className="h-3.5 w-3.5" />
            Share link
          </button>

          {isOwner && (
            <Link
              role="menuitem"
              href={`/post/${post.id}/edit`}
              onClick={() => setOpen(false)}
              className={cn(ITEM, "text-ink-muted hover:bg-white/6 hover:text-ink")}
            >
              <Pencil className="h-3.5 w-3.5" />
              Edit review
            </Link>
          )}

          {viewer && !isOwner && (
            <Link
              role="menuitem"
              href={`/report?post=${post.id}`}
              onClick={() => setOpen(false)}
              className={cn(ITEM, "text-ink-muted hover:bg-white/6 hover:text-ink")}
            >
              <Flag className="h-3.5 w-3.5" />
              Report
            </Link>
          )}

          {isAdmin && (
            <button
              type="button"
              role="menuitem"
              onClick={toggleHidden}
              className={cn(ITEM, "text-exp hover:bg-exp/10")}
            >
              <EyeOff className="h-3.5 w-3.5" />
              {post.is_hidden ? "Unhide post" : "Hide post"}
            </button>
          )}

          {(isOwner || isAdmin) && (
            <button
              type="button"
              role="menuitem"
              onClick={remove}
              className={cn(ITEM, "text-danger hover:bg-danger/10")}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
          )}
        </div>
      )}
    </div>
  );
}
