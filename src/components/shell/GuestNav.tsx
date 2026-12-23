"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Compass, Gamepad2, Trophy } from "lucide-react";
import { Logo } from "@/components/ui/Logo";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/discover", label: "Discover", icon: Compass },
  { href: "/games", label: "Games", icon: Gamepad2 },
  { href: "/leaderboard", label: "Leaderboard", icon: Trophy },
] as const;

/**
 * Nav shown to logged-out visitors on the publicly readable pages — individual
 * reviews, profiles, game hubs and the leaderboard.
 *
 * Those pages stay open on purpose: they're the ones search engines index, and
 * a review forum that hides its reviews behind a login can't compete. Anything
 * that writes is still gated in middleware.
 *
 * On phones the links drop to their own row. They used to be `hidden` below
 * `sm` with nothing in their place, so a guest on a phone could only sign up —
 * no way to browse, and no way to log in.
 */
export function GuestNav() {
  const pathname = usePathname();
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <header className="app-header sticky top-0 z-40">
      <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3.5 sm:px-6">
        <Link href="/" aria-label="EXPoints home" className="shrink-0">
          <Logo className="text-lg sm:text-xl" />
        </Link>

        <nav aria-label="Browse" className="ml-4 hidden items-center gap-1 sm:flex">
          {LINKS.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              aria-current={isActive(href) ? "page" : undefined}
              className={cn(
                "flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold transition-colors",
                isActive(href)
                  ? "bg-white/8 text-ink"
                  : "text-ink-muted hover:bg-white/5 hover:text-ink",
              )}
            >
              <Icon className="h-4 w-4" />
              {label}
            </Link>
          ))}
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
          <Link
            href={`/login?next=${encodeURIComponent(pathname)}`}
            className="inline-flex h-10 items-center rounded-xl px-3 text-sm font-semibold text-ink-muted transition-colors hover:text-ink"
          >
            Log in
          </Link>
          <Link
            href="/register"
            className="btn-primary inline-flex h-10 items-center rounded-xl px-4 text-sm"
          >
            Sign up
          </Link>
        </div>
      </div>

      <nav aria-label="Browse" className="flex gap-1.5 px-4 pb-3 sm:hidden">
        {LINKS.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={isActive(href) ? "page" : undefined}
            className={cn(
              "flex flex-1 items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-semibold transition-colors",
              isActive(href)
                ? "border-brand-400/40 bg-brand-500/15 text-ink"
                : "border-white/8 bg-white/[0.03] text-ink-muted",
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
