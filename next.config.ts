import type { NextConfig } from "next";

const supabaseHost = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://placeholder.supabase.co")
      .hostname;
  } catch {
    return "placeholder.supabase.co";
  }
})();

/**
 * Security headers for every response. The Content-Security-Policy is not
 * here: it carries a per-request nonce, so middleware.ts sets it.
 */
const securityHeaders = [
  // Browsers refuse plain HTTP for this site for two years once they've seen it.
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Nobody may frame the site (clickjacking). CSP frame-ancestors says the
  // same for modern browsers; this covers old ones.
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
  },
  // Isolates the window from pages it opens or that open it.
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Don't advertise the framework and version to scanners.
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  images: {
    remotePatterns: [
      // Supabase Storage buckets (avatars, post art).
      { protocol: "https", hostname: supabaseHost, pathname: "/storage/v1/object/public/**" },
      // Cover art pulled from the public IGDB/RAWG-style CDNs used by the game picker.
      { protocol: "https", hostname: "images.igdb.com" },
      { protocol: "https", hostname: "media.rawg.io" },
    ],
  },
  experimental: {
    // Server actions only carry text (uploads go straight to Storage), and the
    // longest field is a 20,000-character review.
    serverActions: { bodySizeLimit: "1mb" },
  },
};

export default nextConfig;
