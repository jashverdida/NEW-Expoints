/**
 * Content-Security-Policy, built per request with a fresh nonce.
 *
 * Scripts: only ones carrying this request's nonce run ('strict-dynamic' lets
 * those load Next's own chunks). An injected <script> or inline handler has no
 * nonce, so even a markup-injection bug can't run code or steal the session.
 * Next.js reads the nonce from this header and stamps it on its own scripts.
 *
 * Styles allow inline: React style props and framer-motion depend on it, and
 * CSS can't run code.
 */
export function buildCsp(nonce: string): string {
  const dev = process.env.NODE_ENV !== "production";
  let supabase = "";
  try {
    const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
    supabase = `${url.origin} wss://${url.host}`;
  } catch {
    // Unconfigured: Supabase calls fail anyway.
  }

  const directives: Record<string, string> = {
    "default-src": "'self'",
    "script-src": `'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src": "'self' 'unsafe-inline'",
    "img-src": `'self' data: blob: ${supabase.split(" ")[0] ?? ""} https://images.igdb.com https://media.rawg.io`,
    "font-src": "'self' data:",
    "connect-src": `'self' ${supabase}${dev ? " ws:" : ""}`,
    "media-src": "'self'",
    "worker-src": "'self' blob:",
    "manifest-src": "'self'",
    "frame-src": "'none'",
    "frame-ancestors": "'none'",
    "object-src": "'none'",
    "base-uri": "'self'",
    "form-action": "'self'",
  };

  return Object.entries(directives)
    .map(([k, v]) => `${k} ${v.replace(/\s+/g, " ").trim()}`)
    .join("; ");
}
