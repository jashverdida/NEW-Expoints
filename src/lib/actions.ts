"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/queries";
import { checkAge, parseISODate } from "@/lib/age";
import { getSiteUrl } from "@/lib/utils";
import { escapeLike, isOwnStorageUrl, safeNextPath, toId } from "@/lib/validate";
import { allowAttempt, clientIp, TOO_MANY_ATTEMPTS } from "@/lib/security/throttle";
import { passwordProblem } from "@/lib/security/password";
import type { ActionResult, Profile } from "@/lib/types";

/* ───────────────────────────────────────────────────────────────────────────
   Limits — mirrored by CHECK constraints in supabase/schema.sql
   ─────────────────────────────────────────────────────────────────────────── */

const MAX_TITLE = 160;
const MAX_CONTENT = 20_000;
const MAX_COMMENT = 4_000;
const MAX_BIO = 500;
const MAX_REPORT_REASON = 1_000;
const SHOWCASE_LEVEL = 10;
const SHOWCASE_SLOTS = 3;

/* ───────────────────────────────────────────────────────────────────────────
   Guards
   ─────────────────────────────────────────────────────────────────────────── */

/**
 * Guard result. Discriminated on `ok` rather than key presence — the failure
 * shape is deliberately identical to `ActionResult`, so a failed guard can be
 * returned straight to the caller with `if (!guard.ok) return guard;`.
 */
type Guard = { ok: false; error: string } | { ok: true; profile: Profile };

/** Resolves the caller, refusing anonymous and banned accounts. */
async function requireActiveUser(): Promise<Guard> {
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false, error: "You need to be signed in to do that." };
  if (profile.is_banned) return { ok: false, error: "Your account is banned." };
  return { ok: true, profile };
}

async function requireAdmin(): Promise<Guard> {
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false, error: "You need to be signed in to do that." };
  if (profile.role !== "admin") return { ok: false, error: "Admins only." };
  return { ok: true, profile };
}

/**
 * Validates an attachment URL before it's stored.
 *
 * Only URLs inside the uploader's own folder of the post-images bucket are
 * accepted — see isOwnStorageUrl for why remote URLs are refused.
 *
 * Returns the URL, null when empty, or false when it should be rejected.
 */
function sanitiseImageUrl(raw: string, ownerId: string): string | null | false {
  const value = raw.trim();
  if (!value) return null;
  return isOwnStorageUrl(value, "post-images", ownerId) ? value : false;
}

/** A 1–10 integer score, null when blank, or false when invalid. */
function parseRating(raw: string): number | null | false {
  if (!raw.trim()) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 10 ? n : false;
}

/**
 * Messages raised on purpose by the database's guard triggers (migration 004).
 * They are written for people, so they're shown as-is.
 */
const GUARD_MESSAGES = [
  "Attachments must be uploaded through EXPoints.",
  "Avatars must be uploaded through EXPoints.",
  "Banners must be uploaded through EXPoints.",
  "The showcase holds three reviews.",
  "The showcase unlocks at Level 10.",
  "You can only feature your own reviews.",
  "That review is not available.",
  "That comment no longer exists.",
  "That review no longer exists.",
];

/**
 * Maps Postgres errors to something a person can act on. Raw database errors
 * are never returned: they can reveal table, column and constraint names.
 */
function friendlyDbError(message: string): string {
  if (/RATE_LIMITED/.test(message)) {
    return "You're going a bit fast. Take a breather and try again in a minute.";
  }
  const guard = GUARD_MESSAGES.find((m) => message.includes(m));
  if (guard) return guard;
  if (/row-level security|permission denied/i.test(message)) return "You don't have permission to do that.";
  if (/content_max_length/.test(message)) return `Reviews are capped at ${MAX_CONTENT.toLocaleString()} characters.`;
  if (/body_max_length/.test(message)) return `Comments are capped at ${MAX_COMMENT.toLocaleString()} characters.`;
  if (/duplicate key/i.test(message)) return "That already exists.";
  return "Something went wrong. Please try again.";
}

/* ───────────────────────────────────────────────────────────────────────────
   Auth
   ─────────────────────────────────────────────────────────────────────────── */

/**
 * Where a freshly signed-in user should land.
 *
 * Admins get the moderation panel — reports and image uploads are what they
 * open the app to deal with. They can still reach the feed from the nav; this
 * only decides the default.
 *
 * Exported so the landing page's "Enter forum" button agrees with it rather
 * than hardcoding /feed in a second place.
 */
export async function defaultLandingPath(): Promise<"/admin" | "/feed"> {
  const profile = await getCurrentProfile();
  return profile?.role === "admin" ? "/admin" : "/feed";
}

export async function signIn(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const next = safeNextPath(String(formData.get("next") ?? ""), "/feed");

  if (!email || !password) return { ok: false, error: "Email and password are required." };
  if (email.length > 254 || password.length > 256) {
    return { ok: false, error: "Wrong email or password. Try again." };
  }

  // Per IP stops password spraying; per e-mail stops guessing one account
  // from many IPs.
  const ip = await clientIp();
  const allowed = await allowAttempt([
    { bucket: "signin_ip", key: ip, max: 30, windowSeconds: 600 },
    { bucket: "signin_email", key: email, max: 8, windowSeconds: 600 },
  ]);
  if (!allowed) return { ok: false, error: TOO_MANY_ATTEMPTS };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    if (/email not confirmed/i.test(error.message)) {
      return {
        ok: false,
        error: "Confirm your email first — check your inbox for the activation link.",
      };
    }
    // Same message for unknown email and wrong password, so this can't be used
    // to discover which addresses are registered.
    return { ok: false, error: "Wrong email or password. Try again." };
  }

  revalidatePath("/", "layout");

  /*
   * Admins land on the admin panel, everyone else on the feed.
   *
   * An explicit `next` still wins: if middleware bounced someone off
   * /bookmarks to sign in, they should end up back at /bookmarks rather than
   * being dumped on a dashboard they didn't ask for. Only the *default*
   * destination changes by role.
   */
  const explicitTarget = next !== "/feed" ? next : null;
  const target = explicitTarget ?? (await defaultLandingPath());

  /*
   * `welcome=1` is what triggers the welcome-back modal in the app shell.
   *
   * A query flag rather than a client-side "first page of the session" check:
   * it can only be set by a sign-in that actually succeeded, so the modal never
   * appears on a refresh or in a second tab. <WelcomeBack> strips it from the
   * URL the moment it reads it.
   */
  redirect(`${target}${target.includes("?") ? "&" : "?"}welcome=1`);
}

export async function signUp(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  const username = String(formData.get("username") ?? "").trim();
  const displayName = String(formData.get("display_name") ?? "").trim().slice(0, 60);

  // Each failure names the offending input so the form can clear and focus
  // just that one, instead of the user losing everything they typed.
  if (!email || !password || !username) {
    return {
      ok: false,
      error: "Username, email and password are required.",
      field: !username ? "username" : !email ? "email" : "password",
    };
  }
  if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) {
    return {
      ok: false,
      error: "Usernames are 3–24 characters: letters, numbers and underscores only.",
      field: "username",
    };
  }

  /*
   * The age gate. The birthdate picker blocks under-age visitors in the
   * browser, but anything can POST to a server action, so the verdict is
   * re-derived here with the same checkAge() the picker uses. The date is
   * checked and then dropped — it is never stored.
   */
  const birth = parseISODate(String(formData.get("birthdate") ?? ""));
  const age = birth ? checkAge(birth) : null;
  if (!age || age.status !== "ok") {
    return {
      ok: false,
      error:
        age?.status === "underage"
          ? "You must be 18 or older to join EXPoints."
          : "Enter your date of birth to continue.",
    };
  }

  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "Enter a valid email address.", field: "email" };
  }

  const weak = passwordProblem(password, { email, username });
  if (weak) return { ok: false, error: weak, field: "password" };
  if (password !== confirm) {
    return { ok: false, error: "Those passwords don't match.", field: "confirm" };
  }

  /*
   * A disabled submit button is a hint, not a control — anything can POST to a
   * server action. Acceptance is re-checked here because it is the only place
   * that actually gates account creation.
   *
   * No `field`: the consent state lives in a checkbox, not a named text input,
   * so the form's clear-and-focus recovery has nothing to act on.
   */
  if (String(formData.get("terms_accepted") ?? "") !== "yes") {
    return {
      ok: false,
      error: "Please read and accept the Terms of Service to create an account.",
    };
  }

  // Account creation sends e-mail and creates rows, so it's the scarcest
  // resource an attacker can burn.
  const allowed = await allowAttempt([
    { bucket: "signup_ip", key: await clientIp(), max: 5, windowSeconds: 3600 },
  ]);
  if (!allowed) return { ok: false, error: TOO_MANY_ATTEMPTS };

  const supabase = await createClient();

  // Check the username before creating the auth user, so people get a clear
  // error instead of silently receiving `Name1` from the collision handler.
  // Escaped: `_` is a LIKE wildcard, and usernames are full of them.
  const { data: taken } = await supabase
    .from("profiles")
    .select("id")
    .ilike("username", escapeLike(username))
    .limit(1);

  if (taken && taken.length > 0) {
    return { ok: false, error: `@${username} is already taken.`, field: "username" };
  }

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: `${getSiteUrl()}/auth/callback`,
      data: { username, display_name: displayName || username },
    },
  });

  if (error) {
    // Deliberately vague about whether the e-mail exists, so the form can't be
    // used to check who has an account.
    if (/already registered|already exists/i.test(error.message)) {
      return {
        ok: false,
        error: "We couldn't create that account. If you already have one, sign in or reset your password.",
        field: "email",
      };
    }
    if (/password/i.test(error.message)) {
      return { ok: false, error: "Pick a stronger password.", field: "password" };
    }
    if (/rate limit|too many/i.test(error.message)) {
      return { ok: false, error: TOO_MANY_ATTEMPTS };
    }
    console.error("[signUp]", error.message);
    return { ok: false, error: "We couldn't create your account. Please try again." };
  }

  /*
   * Whether a session exists here depends on a Supabase project setting.
   * With "Confirm email" ON (the default for new projects) signUp returns a
   * user but NO session — redirecting to /feed would bounce straight back to
   * /login and look broken. Report the confirmation step instead, and only
   * jump into the app when we actually hold a session.
   */
  if (!data.session) {
    return {
      ok: true,
      message: `Almost there — we sent a confirmation link to ${email}. Click it to activate your account.`,
    };
  }

  revalidatePath("/", "layout");
  // `new` rather than `1`: same modal, first-run copy.
  redirect("/feed?welcome=new");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/");
}

export async function requestPasswordReset(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const email = String(formData.get("email") ?? "").trim();
  if (!email) return { ok: false, error: "Enter your email address." };

  const done = { ok: true as const, message: "If that email is registered, a reset link is on its way." };
  if (email.length > 254) return done;

  // Stops the form being used to flood someone's inbox or burn the project's
  // e-mail quota. Over the limit still reports success, so it can't be probed.
  const allowed = await allowAttempt([
    { bucket: "reset_ip", key: await clientIp(), max: 10, windowSeconds: 3600 },
    { bucket: "reset_email", key: email, max: 3, windowSeconds: 3600 },
  ]);
  if (!allowed) return done;

  const supabase = await createClient();
  // The link signs the user in and lands them on the page that actually lets
  // them choose a new password. It used to land on /settings, which had no
  // password field — a dead end for anyone who had forgotten theirs.
  await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${getSiteUrl()}/auth/callback?next=/reset-password`,
  });

  // Always report success: otherwise this endpoint enumerates accounts.
  return done;
}

/** Sets a new password for the signed-in user (reached from the reset email). */
export async function updatePassword(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");

  if (password !== confirm) {
    return { ok: false, error: "Those passwords don't match.", field: "confirm" };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false, error: "Your reset link has expired. Request a new one." };
  }

  const weak = passwordProblem(password, { email: user.email ?? undefined });
  if (weak) return { ok: false, error: weak, field: "password" };

  const allowed = await allowAttempt([
    { bucket: "password_update", key: user.id, max: 5, windowSeconds: 3600 },
  ]);
  if (!allowed) return { ok: false, error: TOO_MANY_ATTEMPTS };

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    return {
      ok: false,
      error: /different from the old/i.test(error.message)
        ? "Pick a password you haven't used before."
        : "Couldn't update your password. Request a new reset link and try again.",
      field: "password",
    };
  }

  return { ok: true, message: "Password updated. You're all set." };
}

/* ───────────────────────────────────────────────────────────────────────────
   Posts
   ─────────────────────────────────────────────────────────────────────────── */

export async function createPost(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const guard = await requireActiveUser();
  if (!guard.ok) return guard;

  const title = String(formData.get("title") ?? "").trim();
  const content = String(formData.get("content") ?? "").trim();
  const gameName = String(formData.get("game") ?? "").trim();

  if (!gameName) return { ok: false, error: "Pick the game you're reviewing.", field: "game" };
  if (title.length < 3) {
    return { ok: false, error: "Give your review a title (3+ characters).", field: "title" };
  }
  if (content.length < 10) {
    return { ok: false, error: "Reviews need at least 10 characters.", field: "content" };
  }
  if (content.length > MAX_CONTENT) {
    return {
      ok: false,
      error: `Reviews are capped at ${MAX_CONTENT.toLocaleString()} characters.`,
      field: "content",
    };
  }

  const rating = parseRating(String(formData.get("rating") ?? ""));
  if (rating === false) return { ok: false, error: "Score must be a whole number from 1 to 10." };

  const imageUrl = sanitiseImageUrl(String(formData.get("image_url") ?? ""), guard.profile.id);
  if (imageUrl === false) {
    return { ok: false, error: "That image couldn't be attached. Try uploading it again." };
  }

  const supabase = await createClient();

  // Find-or-create the game so users aren't limited to a fixed dropdown.
  const { data: gameId, error: gameError } = await supabase.rpc("upsert_game", {
    p_name: gameName.slice(0, 160),
  });
  if (gameError) {
    return {
      ok: false,
      error: /RATE_LIMITED/.test(gameError.message)
        ? "You've added a lot of new games today. Pick one from the list, or try again tomorrow."
        : "Couldn't save that game. Try again.",
      field: "game",
    };
  }

  const { data, error } = await supabase
    .from("posts")
    .insert({
      author_id: guard.profile.id,
      game_id: gameId,
      title: title.slice(0, MAX_TITLE),
      content,
      rating,
      image_url: imageUrl,
    })
    .select("id")
    .single();

  if (error) return { ok: false, error: friendlyDbError(error.message) };

  revalidatePath("/feed");
  revalidatePath("/me");
  redirect(`/post/${data.id}`);
}

export async function updatePost(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const guard = await requireActiveUser();
  if (!guard.ok) return guard;

  const id = toId(formData.get("post_id"));
  const title = String(formData.get("title") ?? "").trim();
  const content = String(formData.get("content") ?? "").trim();

  if (!id) return { ok: false, error: "Missing post." };
  if (title.length < 3) return { ok: false, error: "Title is too short.", field: "title" };
  if (content.length < 10) return { ok: false, error: "Review is too short.", field: "content" };
  if (content.length > MAX_CONTENT) {
    return {
      ok: false,
      error: `Reviews are capped at ${MAX_CONTENT.toLocaleString()} characters.`,
      field: "content",
    };
  }

  const rating = parseRating(String(formData.get("rating") ?? ""));
  if (rating === false) return { ok: false, error: "Score must be a whole number from 1 to 10." };

  const imageUrl = sanitiseImageUrl(String(formData.get("image_url") ?? ""), guard.profile.id);
  if (imageUrl === false) {
    return { ok: false, error: "That image couldn't be attached. Try uploading it again." };
  }

  const supabase = await createClient();
  // RLS restricts this to the author; the extra eq() makes the intent explicit.
  // Swapping or adding an image here re-triggers admin review — see
  // notify_admins_of_post_image().
  const { data, error } = await supabase
    .from("posts")
    .update({
      title: title.slice(0, MAX_TITLE),
      content,
      rating,
      image_url: imageUrl,
    })
    .eq("id", id)
    .eq("author_id", guard.profile.id)
    .select("id");

  if (error) return { ok: false, error: friendlyDbError(error.message) };
  if (!data || data.length === 0) return { ok: false, error: "That review no longer exists." };

  revalidatePath(`/post/${id}`);
  revalidatePath("/feed");
  return { ok: true, message: "Review updated." };
}

export async function deletePost(postId: number): Promise<ActionResult> {
  const guard = await requireActiveUser();
  if (!guard.ok) return guard;
  if (!Number.isInteger(postId) || postId <= 0) return { ok: false, error: "Missing post." };

  const isAdmin = guard.profile.role === "admin";
  const supabase = await createClient();

  // Admins may delete anything; everyone else only their own.
  let query = supabase.from("posts").delete().eq("id", postId);
  if (!isAdmin) query = query.eq("author_id", guard.profile.id);

  // .select() returns the deleted rows, so "nothing matched" is detectable —
  // RLS refusals are silent otherwise and the UI would claim success.
  const { data, error } = await query.select("id, author_id, title");
  if (error) return { ok: false, error: friendlyDbError(error.message) };
  if (!data || data.length === 0) {
    return { ok: false, error: "That review is already gone, or isn't yours to delete." };
  }

  if (isAdmin && data[0].author_id !== guard.profile.id) {
    await supabase.from("moderation_log").insert({
      moderator_id: guard.profile.id,
      action: "delete_post",
      target_user: data[0].author_id,
      reason: `Deleted "${String(data[0].title).slice(0, 120)}"`,
    });
  }

  revalidatePath("/feed");
  revalidatePath("/me");
  return { ok: true, message: "Review deleted." };
}

/* ───────────────────────────────────────────────────────────────────────────
   Stars & bookmarks

   No revalidatePath here, on purpose. A revalidation inside a server action
   makes Next re-render the CURRENT page on the server and ship it back with
   the response — so every star click re-ran the whole feed query just to
   return data the interaction store already shows. Every route is dynamic, so
   the next navigation fetches fresh data anyway.
   ─────────────────────────────────────────────────────────────────────────── */

/**
 * Toggle a star. The client updates optimistically and calls this in the
 * background, so the UI never waits on the network.
 */
export async function togglePostStar(
  postId: number,
  starred: boolean,
): Promise<ActionResult<{ starred: boolean }>> {
  const guard = await requireActiveUser();
  if (!guard.ok) return guard;

  const supabase = await createClient();

  if (starred) {
    // The PK on (post_id, user_id) makes double-starring a no-op rather than
    // a duplicate EXP award.
    const { error } = await supabase
      .from("post_stars")
      .upsert({ post_id: postId, user_id: guard.profile.id }, { ignoreDuplicates: true });
    if (error) return { ok: false, error: friendlyDbError(error.message) };
  } else {
    const { error } = await supabase
      .from("post_stars")
      .delete()
      .eq("post_id", postId)
      .eq("user_id", guard.profile.id);
    if (error) return { ok: false, error: friendlyDbError(error.message) };
  }

  return { ok: true, data: { starred } };
}

export async function toggleCommentStar(
  commentId: number,
  starred: boolean,
): Promise<ActionResult<{ starred: boolean }>> {
  const guard = await requireActiveUser();
  if (!guard.ok) return guard;

  const supabase = await createClient();

  if (starred) {
    const { error } = await supabase
      .from("comment_stars")
      .upsert({ comment_id: commentId, user_id: guard.profile.id }, { ignoreDuplicates: true });
    if (error) return { ok: false, error: friendlyDbError(error.message) };
  } else {
    const { error } = await supabase
      .from("comment_stars")
      .delete()
      .eq("comment_id", commentId)
      .eq("user_id", guard.profile.id);
    if (error) return { ok: false, error: friendlyDbError(error.message) };
  }

  return { ok: true, data: { starred } };
}

export async function toggleBookmark(
  postId: number,
  bookmarked: boolean,
): Promise<ActionResult<{ bookmarked: boolean }>> {
  const guard = await requireActiveUser();
  if (!guard.ok) return guard;

  const supabase = await createClient();

  if (bookmarked) {
    const { error } = await supabase
      .from("bookmarks")
      .upsert({ post_id: postId, user_id: guard.profile.id }, { ignoreDuplicates: true });
    if (error) return { ok: false, error: friendlyDbError(error.message) };
  } else {
    const { error } = await supabase
      .from("bookmarks")
      .delete()
      .eq("post_id", postId)
      .eq("user_id", guard.profile.id);
    if (error) return { ok: false, error: friendlyDbError(error.message) };
  }

  return { ok: true, data: { bookmarked } };
}

/* ───────────────────────────────────────────────────────────────────────────
   Comments
   ─────────────────────────────────────────────────────────────────────────── */

export async function addComment(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const guard = await requireActiveUser();
  if (!guard.ok) return guard;

  const postId = toId(formData.get("post_id"));
  const parentId = toId(formData.get("parent_id"));
  const body = String(formData.get("body") ?? "").trim();

  if (!postId) return { ok: false, error: "Missing post." };
  if (!body) return { ok: false, error: "Write something first.", field: "body" };
  if (body.length > MAX_COMMENT) {
    return {
      ok: false,
      error: `Comments are capped at ${MAX_COMMENT.toLocaleString()} characters.`,
      field: "body",
    };
  }

  const supabase = await createClient();

  // A reply must target a comment on this same post. The database enforces
  // this too (validate_comment_parent); checking here gives a clear message.
  if (parentId) {
    const { data: parent } = await supabase
      .from("comments")
      .select("post_id")
      .eq("id", parentId)
      .maybeSingle();
    if (!parent || parent.post_id !== postId) {
      return { ok: false, error: "That comment was deleted, so you can't reply to it." };
    }
  }

  const { error } = await supabase.from("comments").insert({
    post_id: postId,
    author_id: guard.profile.id,
    parent_id: parentId,
    body,
  });

  if (error) {
    // The FK fails when the post was deleted mid-typing.
    if (/foreign key/i.test(error.message) || error.code === "23503") {
      return { ok: false, error: "That review was deleted, so it can't take comments." };
    }
    return { ok: false, error: friendlyDbError(error.message) };
  }

  revalidatePath(`/post/${postId}`);
  return { ok: true, message: parentId ? "Reply posted." : "Comment posted." };
}

export async function deleteComment(commentId: number, postId: number): Promise<ActionResult> {
  const guard = await requireActiveUser();
  if (!guard.ok) return guard;

  const isAdmin = guard.profile.role === "admin";
  const supabase = await createClient();

  let query = supabase.from("comments").delete().eq("id", commentId);
  if (!isAdmin) query = query.eq("author_id", guard.profile.id);

  const { data, error } = await query.select("id, author_id");
  if (error) return { ok: false, error: friendlyDbError(error.message) };
  if (!data || data.length === 0) {
    return { ok: false, error: "That comment is already gone, or isn't yours to delete." };
  }

  if (isAdmin && data[0].author_id !== guard.profile.id) {
    await supabase.from("moderation_log").insert({
      moderator_id: guard.profile.id,
      action: "delete_comment",
      target_user: data[0].author_id,
      post_id: postId,
    });
  }

  revalidatePath(`/post/${postId}`);
  return { ok: true, message: "Comment deleted." };
}

/* ───────────────────────────────────────────────────────────────────────────
   Profile
   ─────────────────────────────────────────────────────────────────────────── */

export async function updateProfile(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const guard = await requireActiveUser();
  if (!guard.ok) return guard;
  const me = guard.profile;

  const displayName = String(formData.get("display_name") ?? "").trim();
  const bio = String(formData.get("bio") ?? "").trim();
  const favoriteGame = String(formData.get("favorite_game") ?? "").trim();
  const favoriteGenre = String(formData.get("favorite_genre") ?? "").trim();
  const avatarUrl = String(formData.get("avatar_url") ?? "").trim();
  const bannerUrl = String(formData.get("banner_url") ?? "").trim();
  const username = String(formData.get("username") ?? "").trim();

  if (bio.length > MAX_BIO) {
    return { ok: false, error: `Keep your bio under ${MAX_BIO} characters.`, field: "bio" };
  }
  if (displayName.length > 60) {
    return { ok: false, error: "Display names are capped at 60 characters.", field: "display_name" };
  }

  /*
   * Avatar and banner must be files this user uploaded to our bucket. An
   * arbitrary URL here would be rendered by next/image on every page the user
   * appears on — and next/image throws for hosts it hasn't been told about.
   * An unchanged value is always allowed, so legacy URLs don't block saving.
   */
  for (const [label, value, current] of [
    ["avatar", avatarUrl, me.avatar_url],
    ["banner", bannerUrl, me.banner_url],
  ] as const) {
    if (value && value !== current && !isOwnStorageUrl(value, "avatars", me.id)) {
      return { ok: false, error: `That ${label} couldn't be saved. Upload it again.` };
    }
  }

  const supabase = await createClient();
  const patch: Record<string, unknown> = {
    display_name: displayName || null,
    bio,
    favorite_game: favoriteGame.slice(0, 120) || null,
    favorite_genre: favoriteGenre.slice(0, 60) || null,
    // Empty means the user removed it.
    avatar_url: avatarUrl || null,
    banner_url: bannerUrl || null,
  };

  // Username changes need a uniqueness check first for a decent error message.
  if (username && username !== me.username) {
    if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) {
      return {
        ok: false,
        error: "Usernames are 3–24 characters: letters, numbers, underscores.",
        field: "username",
      };
    }
    if (username.toLowerCase() !== me.username.toLowerCase()) {
      const { data: taken } = await supabase
        .from("profiles")
        .select("id")
        .ilike("username", escapeLike(username))
        .neq("id", me.id)
        .limit(1);
      if (taken && taken.length > 0) {
        return { ok: false, error: `@${username} is already taken.`, field: "username" };
      }
    }
    patch.username = username;
  }

  const { error } = await supabase.from("profiles").update(patch).eq("id", me.id);
  if (error) {
    if (/duplicate key|uq_profiles_username/i.test(error.message)) {
      return { ok: false, error: `@${username} is already taken.`, field: "username" };
    }
    return { ok: false, error: friendlyDbError(error.message) };
  }

  revalidatePath("/", "layout");
  return { ok: true, message: "Profile saved." };
}

/** Sets the up-to-three "Best Posts" shown on a profile. */
export async function setPinnedPosts(postIds: number[]): Promise<ActionResult> {
  const guard = await requireActiveUser();
  if (!guard.ok) return guard;

  if (guard.profile.level < SHOWCASE_LEVEL) {
    return { ok: false, error: `The showcase unlocks at Level ${SHOWCASE_LEVEL}.` };
  }

  const ids = [...new Set(postIds.filter((id) => Number.isInteger(id) && id > 0))].slice(
    0,
    SHOWCASE_SLOTS,
  );

  const supabase = await createClient();

  // Only your own reviews can be featured on your profile.
  if (ids.length > 0) {
    const { data: owned } = await supabase
      .from("posts")
      .select("id")
      .eq("author_id", guard.profile.id)
      .in("id", ids);
    const ownedIds = new Set((owned ?? []).map((p) => p.id as number));
    if (ids.some((id) => !ownedIds.has(id))) {
      return { ok: false, error: "You can only feature your own reviews." };
    }
  }

  const { error } = await supabase
    .from("profiles")
    .update({ pinned_post_ids: ids })
    .eq("id", guard.profile.id);

  if (error) return { ok: false, error: friendlyDbError(error.message) };

  revalidatePath("/me");
  return { ok: true, message: "Showcase updated." };
}

/* ───────────────────────────────────────────────────────────────────────────
   Notifications
   ─────────────────────────────────────────────────────────────────────────── */

export async function markNotificationsRead(ids?: number[]): Promise<ActionResult> {
  // Not requireActiveUser: clearing your own inbox is harmless, and RLS scopes
  // it to the caller regardless.
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false, error: "You need to be signed in to do that." };

  const supabase = await createClient();
  let query = supabase
    .from("notifications")
    .update({ is_read: true })
    .eq("user_id", profile.id)
    .eq("is_read", false);

  if (ids?.length) query = query.in("id", ids);

  const { error } = await query;
  if (error) return { ok: false, error: friendlyDbError(error.message) };

  revalidatePath("/notifications");
  return { ok: true };
}

/* ───────────────────────────────────────────────────────────────────────────
   Reporting
   ─────────────────────────────────────────────────────────────────────────── */

export async function reportContent(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const guard = await requireActiveUser();
  if (!guard.ok) return guard;

  let postId = toId(formData.get("post_id"));
  const commentId = toId(formData.get("comment_id"));
  const reason = String(formData.get("reason") ?? "").trim();
  const details = String(formData.get("details") ?? "").trim();

  if (!reason) return { ok: false, error: "Tell us what's wrong with it." };
  if (!postId && !commentId) return { ok: false, error: "Nothing to report." };

  const fullReason = (details ? `${reason} — ${details}` : reason).slice(0, MAX_REPORT_REASON);

  const supabase = await createClient();

  // Comment reports carry their post too, so admins get a working link.
  let targetUser: string | null = null;
  if (commentId) {
    const { data: comment } = await supabase
      .from("comments")
      .select("post_id, author_id")
      .eq("id", commentId)
      .maybeSingle();
    if (!comment) return { ok: false, error: "That comment no longer exists." };
    postId = comment.post_id as number;
    targetUser = comment.author_id as string;
  } else if (postId) {
    const { data: post } = await supabase
      .from("posts")
      .select("author_id")
      .eq("id", postId)
      .maybeSingle();
    if (!post) return { ok: false, error: "That review no longer exists." };
    targetUser = post.author_id as string;
  }

  if (targetUser === guard.profile.id) {
    return { ok: false, error: "You can't report your own content — edit or delete it instead." };
  }

  // One open report per person per target is enough.
  let existing = supabase
    .from("reports")
    .select("id")
    .eq("reporter_id", guard.profile.id)
    .eq("status", "pending")
    .limit(1);
  existing = commentId ? existing.eq("comment_id", commentId) : existing.eq("post_id", postId!).is("comment_id", null);
  const { data: dupe } = await existing;
  if (dupe && dupe.length > 0) {
    return { ok: true, message: "You've already reported this — admins have it in the queue." };
  }

  const { error } = await supabase.from("reports").insert({
    reporter_id: guard.profile.id,
    post_id: postId,
    comment_id: commentId,
    target_user: targetUser,
    reason: fullReason,
  });

  if (error) return { ok: false, error: friendlyDbError(error.message) };
  return { ok: true, message: "Admins will take a look." };
}

/* ───────────────────────────────────────────────────────────────────────────
   Admin
   ─────────────────────────────────────────────────────────────────────────── */

export async function setPostHidden(
  postId: number,
  hidden: boolean,
  reason?: string,
): Promise<ActionResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("posts")
    .update({
      is_hidden: hidden,
      hidden_reason: hidden ? (reason?.slice(0, 500) ?? null) : null,
      hidden_at: hidden ? new Date().toISOString() : null,
      hidden_by: hidden ? guard.profile.id : null,
    })
    .eq("id", postId)
    .select("author_id, title");

  if (error) return { ok: false, error: friendlyDbError(error.message) };
  if (!data || data.length === 0) return { ok: false, error: "That review no longer exists." };

  await supabase.from("moderation_log").insert({
    moderator_id: guard.profile.id,
    action: hidden ? "hide_post" : "unhide_post",
    target_user: data[0].author_id,
    post_id: postId,
    reason: reason ?? null,
  });

  // Let the author know why their review vanished from the feed.
  if (hidden && data[0].author_id !== guard.profile.id) {
    await createAdminClient().from("notifications").insert({
      user_id: data[0].author_id,
      type: "moderation",
      title: "A moderator hid one of your reviews",
      body: `"${String(data[0].title).slice(0, 80)}"${reason ? ` — ${reason.slice(0, 120)}` : ""}`,
      link: `/post/${postId}`,
    });
  }

  revalidatePath("/admin");
  revalidatePath("/feed");
  revalidatePath(`/post/${postId}`);
  return { ok: true, message: hidden ? "Post hidden." : "Post restored." };
}

export async function setUserBanned(
  userId: string,
  banned: boolean,
  reason?: string,
): Promise<ActionResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;
  if (userId === guard.profile.id) return { ok: false, error: "You can't ban yourself." };

  // Service role: the guard trigger blocks non-admin writes to ban columns, and
  // this keeps the operation working regardless of policy evaluation order.
  const admin = createAdminClient();

  const { data: target } = await admin
    .from("profiles")
    .select("role, username")
    .eq("id", userId)
    .maybeSingle();

  if (!target) return { ok: false, error: "That account no longer exists." };
  if (target.role === "admin") {
    return { ok: false, error: "Admins can't be banned. Demote them first." };
  }

  const { error } = await admin
    .from("profiles")
    .update({
      is_banned: banned,
      ban_reason: banned ? (reason?.slice(0, 500) || "Violated community guidelines.") : null,
      banned_at: banned ? new Date().toISOString() : null,
      banned_by: banned ? guard.profile.id : null,
    })
    .eq("id", userId);

  if (error) return { ok: false, error: friendlyDbError(error.message) };

  await admin.from("moderation_log").insert({
    moderator_id: guard.profile.id,
    action: banned ? "ban" : "unban",
    target_user: userId,
    reason: reason ?? null,
  });

  if (!banned) {
    await admin.from("notifications").insert({
      user_id: userId,
      type: "moderation",
      title: "Your ban has been lifted",
      body: "Welcome back. Please keep it civil.",
      link: "/feed",
    });
  }

  revalidatePath("/admin");
  revalidatePath("/feed");
  return {
    ok: true,
    message: banned ? `@${target.username} banned.` : `@${target.username} unbanned.`,
  };
}

export async function setUserRole(userId: string, role: "user" | "admin"): Promise<ActionResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;
  if (userId === guard.profile.id) return { ok: false, error: "You can't change your own role." };
  if (role !== "user" && role !== "admin") return { ok: false, error: "Unknown role." };

  const admin = createAdminClient();
  const { data, error } = await admin.from("profiles").update({ role }).eq("id", userId).select("id");
  if (error) return { ok: false, error: friendlyDbError(error.message) };
  if (!data || data.length === 0) return { ok: false, error: "That account no longer exists." };

  await admin.from("moderation_log").insert({
    moderator_id: guard.profile.id,
    action: role === "admin" ? "promote" : "demote",
    target_user: userId,
  });

  await admin.from("notifications").insert({
    user_id: userId,
    type: "system",
    title: role === "admin" ? "You're now an admin" : "Your admin access was removed",
    body:
      role === "admin"
        ? "You can now moderate posts and manage accounts."
        : "You're back to a standard account.",
    link: "/feed",
  });

  revalidatePath("/admin");
  return { ok: true, message: `Role set to ${role}.` };
}

export async function resolveReport(
  reportId: number,
  status: "resolved" | "dismissed",
  resolution?: string,
): Promise<ActionResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;
  if (status !== "resolved" && status !== "dismissed") return { ok: false, error: "Unknown status." };

  const supabase = await createClient();
  const { error } = await supabase
    .from("reports")
    .update({
      status,
      resolved_by: guard.profile.id,
      resolved_at: new Date().toISOString(),
      resolution: resolution ?? null,
    })
    .eq("id", reportId);

  if (error) return { ok: false, error: friendlyDbError(error.message) };

  revalidatePath("/admin");
  return { ok: true, message: `Report ${status}.` };
}
