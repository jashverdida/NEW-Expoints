import "server-only";
import { createServerClient } from "@supabase/ssr";

/**
 * Service-role client. Bypasses RLS entirely: use it only for admin actions
 * that have already verified the caller is an admin, and for the auth
 * throttle.
 *
 * `server-only` makes the build fail if anything in a Client Component's
 * import graph reaches this file, so the key can't end up in a browser bundle.
 */
export function createAdminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set. Admin actions require it.");
  }

  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    cookies: { getAll: () => [], setAll: () => {} },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
