"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import { useT } from "@/components/shell/PrefsProvider";
import { cn } from "@/lib/utils";

const FIELDS = [
  { value: "title", label: "Title" },
  { value: "content", label: "Body text" },
  { value: "author", label: "Author" },
] as const;

type Field = (typeof FIELDS)[number]["value"];

/**
 * Feed search with a field selector, carrying over the title/author/content
 * filter from the original dashboard.
 *
 * Submits by navigating — results are rendered on the server, so there's no
 * client-side result list to keep in sync and deep links are shareable.
 */
export function SearchBar({ className }: { className?: string }) {
  const router = useRouter();
  const params = useSearchParams();

  const [query, setQuery] = useState(params.get("q") ?? "");
  const [field, setField] = useState<Field>((params.get("field") as Field) ?? "title");
  const [menuOpen, setMenuOpen] = useState(false);
  const t = useT();
  const menuRef = useRef<HTMLDivElement>(null);

  // Keep the input in sync when the URL changes from elsewhere (e.g. back).
  useEffect(() => setQuery(params.get("q") ?? ""), [params]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [menuOpen]);

  /*
   * Navigate, then make sure we actually arrived.
   *
   * The feed's sort tabs write the URL with history.pushState so switching
   * sort doesn't cost a server round trip. Next 15.5 occasionally discards a
   * router.push that lands right after one of those: the server answers, the
   * page never changes, and the search looks dead. Rare, but a dead search box
   * is the worst kind of bug. So the push runs in a transition, and once it
   * settles (or after a 2.5s backstop, since a stalled push never settles) we
   * compare the address bar with where we were going. If they differ, fall
   * back to an ordinary page load.
   */
  const [pending, startTransition] = useTransition();
  const target = useRef<string | null>(null);

  const arrived = (href: string) => {
    const want = new URL(href, window.location.origin);
    const here = new URL(window.location.href);
    return (
      want.pathname === here.pathname &&
      (want.searchParams.get("q") ?? "") === (here.searchParams.get("q") ?? "") &&
      (want.searchParams.get("field") ?? "") === (here.searchParams.get("field") ?? "")
    );
  };

  const navigate = (href: string) => {
    target.current = href;
    startTransition(() => router.push(href));
    window.setTimeout(() => {
      if (target.current === href && !arrived(href)) window.location.assign(href);
    }, 2500);
  };

  useEffect(() => {
    if (pending || !target.current) return;
    const href = target.current;
    // Give the router a frame to write the address bar after committing.
    const raf = requestAnimationFrame(() => {
      if (target.current !== href) return;
      target.current = null;
      if (!arrived(href)) window.location.assign(href);
    });
    return () => cancelAnimationFrame(raf);
  }, [pending]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    navigate(trimmed ? `/feed?q=${encodeURIComponent(trimmed)}&field=${field}` : "/feed");
  };

  const clear = () => {
    setQuery("");
    navigate("/feed");
  };

  return (
    // action/method/name make it a working GET form even before hydration.
    <form
      action="/feed"
      method="get"
      role="search"
      onSubmit={submit}
      className={cn("relative flex-1", className)}
    >
      <input type="hidden" name="field" value={field} />
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />

      <input
        type="search"
        name="q"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t("header.searchPlaceholder")}
        aria-label={t("header.searchLabel")}
        className="field h-11 !pl-10 pr-[7.5rem] text-sm [&::-webkit-search-cancel-button]:hidden"
      />

      <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-1">
        {query && (
          <button
            type="button"
            onClick={clear}
            aria-label="Clear search"
            className="rounded-lg p-1.5 text-ink-faint transition-colors hover:text-ink"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}

        <div ref={menuRef} className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-haspopup="listbox"
            aria-expanded={menuOpen}
            className="flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[0.7rem] font-semibold text-ink-muted transition-colors hover:text-ink"
          >
            {FIELDS.find((f) => f.value === field)?.label}
            <ChevronDown className={cn("h-3 w-3 transition-transform", menuOpen && "rotate-180")} />
          </button>

          {menuOpen && (
            <div
              role="listbox"
              className="popover absolute right-0 top-full z-50 mt-2 w-36 overflow-hidden rounded-xl p-1"
            >
              {FIELDS.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  role="option"
                  aria-selected={field === f.value}
                  onClick={() => {
                    setField(f.value);
                    setMenuOpen(false);
                  }}
                  className={cn(
                    "block w-full rounded-lg px-3 py-2 text-left text-sm transition-colors",
                    field === f.value
                      ? "bg-brand-500/20 font-semibold text-brand-200"
                      : "text-ink-muted hover:bg-white/5 hover:text-ink",
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </form>
  );
}
