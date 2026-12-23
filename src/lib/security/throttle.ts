import "server-only";
import { createHmac } from "node:crypto";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Brute-force and abuse limits for the auth forms.
 *
 * Sign-in, sign-up and password reset call Supabase Auth from the server, so
 * Supabase's own per-IP limits see one IP (Vercel's) for every visitor. They
 * can't tell an attacker from the crowd. These limits key on the visitor's
 * real IP and on the target e-mail instead, recorded through the
 * service-role-only `auth_throttle_hit` function (migration 004).
 *
 * Keys are HMAC-SHA256 hashed with a server secret before they're stored, so
 * the table holds no e-mail addresses or IPs.
 */

export type ThrottleRule = { bucket: string; key: string; max: number; windowSeconds: number };

export const TOO_MANY_ATTEMPTS = "Too many attempts. Wait a few minutes and try again.";

/** The visitor's IP. On Vercel these headers are set by the edge, not the client. */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return (
    h.get("x-real-ip")?.trim() ||
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

function hashKey(value: string): string {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "expoints";
  return createHmac("sha256", secret).update(value.trim().toLowerCase()).digest("hex");
}

let warned = false;

/**
 * Records one attempt against every rule. Returns false when any of them is
 * over its limit.
 *
 * Fails OPEN when the throttle itself is unavailable (no service key in local
 * dev, or migration 004 not applied yet): a broken limiter must not lock every
 * user out. Supabase's own project-wide auth limits still apply then.
 */
export async function allowAttempt(rules: ThrottleRule[]): Promise<boolean> {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return true;

  try {
    const admin = createAdminClient();
    const results = await Promise.all(
      rules.map((r) =>
        admin.rpc("auth_throttle_hit", {
          p_bucket: r.bucket,
          p_key_hash: hashKey(r.key),
          p_max: r.max,
          p_window_seconds: r.windowSeconds,
        }),
      ),
    );

    for (const { data, error } of results) {
      if (error) throw error;
      if (data === false) return false;
    }
    return true;
  } catch (error) {
    if (!warned) {
      warned = true;
      console.error("[throttle] auth throttle unavailable, failing open:", (error as Error).message);
    }
    return true;
  }
}
