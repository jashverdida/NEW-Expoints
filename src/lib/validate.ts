/**
 * Small input guards shared by server actions, queries and route handlers.
 * No server-only imports, so it is safe to use anywhere.
 */

/**
 * Escapes LIKE/ILIKE wildcards so user input matches literally.
 *
 * Without this, `_` and `%` are wildcards: an exact-username lookup for
 * "a_b" also matched "axb", and a search for "%" matched everything. That broke
 * "username taken" checks and could open the wrong profile.
 */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/**
 * A redirect target that can only stay on this site.
 *
 * `startsWith("/")` alone is not enough: "//evil.com" and "/\evil.com" are
 * protocol-relative URLs that browsers resolve to another host.
 */
export function safeNextPath(raw: string | null | undefined, fallback = "/feed"): string {
  const value = (raw ?? "").trim();
  if (!value.startsWith("/")) return fallback;
  if (value.startsWith("//") || value.startsWith("/\\")) return fallback;
  return value;
}

export type Bucket = "avatars" | "post-images";

/**
 * True when `raw` is a public URL inside one of our own Storage buckets, and
 * (when `ownerId` is given) inside that user's folder.
 *
 * Image URLs arrive from hidden inputs, so a crafted request could put any
 * string there. Remote hosts are refused because next/image throws on hosts
 * missing from next.config — one bad avatar URL would crash every page that
 * shows that user — and because remote images can track readers.
 */
export function isOwnStorageUrl(raw: string, bucket: Bucket, ownerId?: string): boolean {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base) return false;

  try {
    const url = new URL(raw);
    const expected = new URL(base);
    if (url.protocol !== "https:" && expected.protocol === "https:") return false;
    if (url.host !== expected.host) return false;

    const prefix = `/storage/v1/object/public/${bucket}/`;
    if (!url.pathname.startsWith(prefix)) return false;
    if (ownerId && !url.pathname.startsWith(`${prefix}${ownerId}/`)) return false;
    return true;
  } catch {
    return false;
  }
}

/** A positive integer id from form data, or null. */
export function toId(raw: FormDataEntryValue | null | undefined): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}
