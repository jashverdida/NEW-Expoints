-- ═══════════════════════════════════════════════════════════════════════════
--  004 — SECURITY HARDENING
--
--  The anon key ships in every browser, so anyone can talk to PostgREST
--  directly and skip the app's server actions entirely. Everything the app
--  checks in TypeScript must therefore ALSO hold in the database. A pen-test
--  against the live project with nothing but the anon key and a throwaway
--  account found these holes, all closed here:
--
--   1. Exposed SECURITY DEFINER functions. Every public function is callable
--      as an RPC by default, so `award_exp` let ANYONE (even signed out) mint
--      or wipe EXP for any user; `reindex_hot_scores` rewrote every post.
--   2. Forged counters. Posts and comments accepted client-supplied
--      star_count / hot_score / view_count / created_at, so one request put a
--      review at the top of "Hot" and "Top" forever.
--   3. Moderation bypass. An author could un-hide a post a moderator hid, and
--      move a comment onto someone else's review.
--   4. Catalogue vandalism. Anyone signed out could create games; signed-in
--      users could insert games with an arbitrary remote cover image.
--   5. Forged reports. A report could be filed already "dismissed".
--   6. Off-site images. avatar/banner/image URLs were only validated in the
--      app, so a REST call could point them at a tracker (viewer IP logging)
--      or at a host next/image rejects (crashing every page showing them).
--   7. No rate limits. 25 comments in a burst all landed; star/unstar loops
--      flooded a victim's notifications.
--   8. Ban reasons and the banning admin were readable by anyone.
--   9. Auth endpoints run server-side, so Supabase's per-IP limits saw only
--      Vercel's IP. Adds a throttle table the app uses per client IP/email.
--
--  Design: admins moderate through their normal signed-in session, so plain
--  column GRANTs (which apply to every `authenticated` user alike) would break
--  moderation. Instead, guard triggers decide per caller:
--    • trusted  — writes made by SECURITY DEFINER system code (counter
--                 triggers, award_exp, bump_view_count) and by the service
--                 role. Detected with current_user, which a client cannot fake.
--    • admin    — may change moderation fields, never counters.
--    • everyone else — only the fields the UI actually edits.
--
--  Safe to run on a live database. Idempotent. Runs in one transaction.
-- ═══════════════════════════════════════════════════════════════════════════

begin;

-- ── 0. Helpers ─────────────────────────────────────────────────────────────

/*
 * True when the current statement is NOT running as a client role.
 *
 * PostgREST runs requests as `anon` or `authenticated`. Inside a SECURITY
 * DEFINER function current_user becomes the function owner, so the counter
 * triggers' own writes read as trusted, and the service role reads as
 * trusted. A client can't change current_user.
 */
create or replace function is_trusted_writer()
returns boolean language sql stable set search_path = public as $$
  select current_user not in ('anon', 'authenticated');
$$;

/*
 * Public URL prefix of this project's Storage. Public information: the same
 * URL is in the browser bundle. CHANGE THIS if you point the app at a
 * different Supabase project.
 */
create or replace function app_storage_base()
returns text language sql immutable set search_path = public as $$
  select 'https://muqgipyrythkftzzgher.supabase.co/storage/v1/object/public/'::text;
$$;

/* True when `url` is null or lives in `owner`'s folder of our own bucket. */
create or replace function is_own_storage_url(url text, bucket text, owner uuid)
returns boolean language sql immutable set search_path = public as $$
  select url is null or (
    length(url) <= 500
    and starts_with(url, app_storage_base() || bucket || '/' || owner::text || '/')
    and position('..' in url) = 0
    and url !~ '[[:space:]"''<>\\]'
  );
$$;


-- ── 1. Lock down the RPC surface ───────────────────────────────────────────
-- Functions are EXECUTE-able by PUBLIC by default, and PostgREST exposes every
-- one of them as /rpc/<name>. Take everything away, then grant back only what
-- the app (or an RLS policy) calls. Trigger functions keep working: Postgres
-- checks EXECUTE when a trigger is created, not when it fires.

revoke execute on function award_exp(uuid, text, integer)  from public, anon, authenticated;
revoke execute on function refresh_post_hot(bigint)         from public, anon, authenticated;
revoke execute on function reindex_hot_scores()             from public, anon, authenticated;
revoke execute on function handle_new_auth_user()           from public, anon, authenticated;
revoke execute on function on_post_change()                 from public, anon, authenticated;
revoke execute on function on_post_star_change()            from public, anon, authenticated;
revoke execute on function on_comment_change()              from public, anon, authenticated;
revoke execute on function on_comment_star_change()         from public, anon, authenticated;
revoke execute on function refresh_game_rating()            from public, anon, authenticated;
revoke execute on function guard_profile_columns()          from public, anon, authenticated;
revoke execute on function notify_admins_of_post_image()    from public, anon, authenticated;
revoke execute on function notify_admins_of_report()        from public, anon, authenticated;
revoke execute on function validate_comment_parent()        from public, anon, authenticated;
revoke execute on function touch_updated_at()               from public, anon, authenticated;

-- Called by the app.
revoke execute on function bump_view_count(bigint) from public;
grant  execute on function bump_view_count(bigint) to anon, authenticated;
revoke execute on function upsert_game(text)       from public, anon;
grant  execute on function upsert_game(text)       to authenticated;

-- Called from RLS policies and guard triggers, which run as the client role.
grant execute on function is_admin(uuid)                      to anon, authenticated;
grant execute on function is_active(uuid)                     to anon, authenticated;
grant execute on function is_trusted_writer()                 to anon, authenticated;
grant execute on function app_storage_base()                  to anon, authenticated;
grant execute on function is_own_storage_url(text, text, uuid) to anon, authenticated;


-- ── 2. award_exp: restore the caller's system-write flag ───────────────────
-- It used to switch the flag OFF on exit, even when called from a trigger
-- that had switched it on and still had writes to make.
create or replace function award_exp(target uuid, action text, multiplier integer default 1)
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  delta      integer := exp_reward(action) * multiplier;
  old_level  integer;
  new_level  integer;
  new_exp    integer;
  prev_flag  text := coalesce(current_setting('app.system_write', true), 'off');
begin
  if target is null or delta = 0 then
    return;
  end if;

  select level into old_level from profiles where id = target;
  if not found then return; end if;

  perform set_config('app.system_write', 'on', true);

  update profiles
     set exp   = greatest(0, exp + delta),
         level = exp_to_level(greatest(0, exp + delta))
   where id = target
   returning exp, level into new_exp, new_level;

  perform set_config('app.system_write', prev_flag, true);

  if new_level > old_level then
    insert into notifications (user_id, type, title, body, link)
    values (
      target,
      'level_up',
      'LEVEL UP — you hit Level ' || new_level || '!',
      'You are now Level ' || new_level || ' with ' || new_exp || ' EXP. Keep posting.',
      '/me'
    );
  end if;
end $$;
revoke execute on function award_exp(uuid, text, integer) from public, anon, authenticated;


-- ── 3. New accounts can't smuggle in an avatar URL ─────────────────────────
-- Signup metadata is client-controlled (auth.signUp's `data`), so an
-- avatar_url there bypassed every app-side check.
create or replace function handle_new_auth_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  desired  text;
  final    text;
  attempt  integer := 0;
begin
  desired := coalesce(
    nullif(regexp_replace(new.raw_user_meta_data->>'username', '[^A-Za-z0-9_]', '', 'g'), ''),
    'Player' || substr(replace(new.id::text, '-', ''), 1, 8)
  );
  desired := left(desired, 20);
  if length(desired) < 3 then
    desired := 'Player' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;

  final := desired;
  while exists (select 1 from profiles p where lower(p.username) = lower(final)) loop
    attempt := attempt + 1;
    final := left(desired, 20) || attempt::text;
    exit when attempt > 999;
  end loop;

  insert into profiles (id, username, display_name)
  values (
    new.id,
    final,
    nullif(left(btrim(regexp_replace(
      coalesce(new.raw_user_meta_data->>'display_name', ''), '[[:cntrl:]]', '', 'g')), 60), '')
  )
  on conflict (id) do nothing;

  return new;
end $$;
revoke execute on function handle_new_auth_user() from public, anon, authenticated;


-- ── 4. Posts: counters and moderation fields are server-owned ──────────────
create or replace function guard_post_write()
returns trigger language plpgsql set search_path = public as $$
declare
  admin boolean;
begin
  if is_trusted_writer() then
    return new;
  end if;

  admin := is_admin();

  if tg_op = 'INSERT' then
    new.star_count    := 0;
    new.comment_count := 0;
    new.view_count    := 0;
    new.hot_score     := 0;     -- on_post_change computes the real one
    new.created_at    := now();
    new.updated_at    := now();
    new.is_hidden     := false;
    new.hidden_reason := null;
    new.hidden_at     := null;
    new.hidden_by     := null;
  else
    new.id            := old.id;
    new.author_id     := old.author_id;
    new.star_count    := old.star_count;
    new.comment_count := old.comment_count;
    new.view_count    := old.view_count;
    new.hot_score     := old.hot_score;
    new.created_at    := old.created_at;
    if not admin then
      new.is_hidden     := old.is_hidden;
      new.hidden_reason := old.hidden_reason;
      new.hidden_at     := old.hidden_at;
      new.hidden_by     := old.hidden_by;
    end if;
  end if;

  if new.image_url is distinct from old.image_url
     and not is_own_storage_url(new.image_url, 'post-images', new.author_id) then
    raise exception 'Attachments must be uploaded through EXPoints.' using errcode = '22023';
  end if;

  return new;
end $$;
revoke execute on function guard_post_write() from public, anon, authenticated;

drop trigger if exists trg_guard_post on posts;
create trigger trg_guard_post before insert or update on posts
  for each row execute function guard_post_write();


-- ── 5. Comments: same, and they can't be moved ─────────────────────────────
create or replace function guard_comment_write()
returns trigger language plpgsql set search_path = public as $$
declare
  admin boolean;
begin
  if is_trusted_writer() then
    return new;
  end if;

  admin := is_admin();

  if tg_op = 'INSERT' then
    new.star_count  := 0;
    new.reply_count := 0;
    new.created_at  := now();
    new.updated_at  := now();
    if not admin then
      new.is_hidden := false;
      -- Runs as the caller, so RLS hides moderated reviews here: nobody but
      -- the author can comment on a hidden post.
      if not exists (select 1 from posts where id = new.post_id) then
        raise exception 'That review is not available.' using errcode = '23503';
      end if;
    end if;
  else
    new.id          := old.id;
    new.post_id     := old.post_id;
    new.parent_id   := old.parent_id;
    new.author_id   := old.author_id;
    new.star_count  := old.star_count;
    new.reply_count := old.reply_count;
    new.created_at  := old.created_at;
    if not admin then
      new.is_hidden := old.is_hidden;
    end if;
  end if;

  return new;
end $$;
revoke execute on function guard_comment_write() from public, anon, authenticated;

drop trigger if exists trg_guard_comment on comments;
create trigger trg_guard_comment before insert or update on comments
  for each row execute function guard_comment_write();


-- ── 6. Reports: filed as pending, about the real author ────────────────────
create or replace function guard_report_write()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  c_post   bigint;
  c_author uuid;
  p_author uuid;
begin
  -- Service role / SQL editor (no JWT) and admins are trusted here.
  if auth.uid() is null or is_admin(auth.uid()) then
    return new;
  end if;

  new.reporter_id := auth.uid();
  new.status      := 'pending';
  new.resolved_by := null;
  new.resolved_at := null;
  new.resolution  := null;
  new.created_at  := now();

  if new.comment_id is not null then
    select post_id, author_id into c_post, c_author from comments where id = new.comment_id;
    if not found then
      raise exception 'That comment no longer exists.' using errcode = '23503';
    end if;
    new.post_id     := c_post;
    new.target_user := c_author;
  elsif new.post_id is not null then
    select author_id into p_author from posts where id = new.post_id;
    if not found then
      raise exception 'That review no longer exists.' using errcode = '23503';
    end if;
    new.target_user := p_author;
  end if;

  return new;
end $$;
revoke execute on function guard_report_write() from public, anon, authenticated;

drop trigger if exists trg_guard_report on reports;
create trigger trg_guard_report before insert on reports
  for each row execute function guard_report_write();


-- ── 7. Profiles: URLs, showcase and text limits ────────────────────────────
create or replace function guard_profile_columns()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  /*
   * System writes: award_exp and the counter triggers set app.system_write,
   * and any write made from inside another trigger has depth > 1. Neither can
   * be produced by a client's own REST update.
   */
  if coalesce(current_setting('app.system_write', true), 'off') = 'on'
     or pg_trigger_depth() > 1 then
    return new;
  end if;

  -- Service role / SQL editor. Anonymous requests can't reach this: they have
  -- no UPDATE grant and the policy needs auth.uid() = id.
  if auth.uid() is null then
    return new;
  end if;

  if not is_admin(auth.uid()) then
    new.id             := old.id;
    new.role           := old.role;
    new.exp            := old.exp;
    new.level          := old.level;
    new.is_banned      := old.is_banned;
    new.ban_reason     := old.ban_reason;
    new.banned_at      := old.banned_at;
    new.banned_by      := old.banned_by;
    new.post_count     := old.post_count;
    new.comment_count  := old.comment_count;
    new.stars_received := old.stars_received;
    new.created_at     := old.created_at;

    if new.pinned_post_ids is distinct from old.pinned_post_ids then
      if cardinality(new.pinned_post_ids) > 3 then
        raise exception 'The showcase holds three reviews.' using errcode = '22023';
      end if;
      if cardinality(new.pinned_post_ids) > 0 and old.level < 10 then
        raise exception 'The showcase unlocks at Level 10.' using errcode = '42501';
      end if;
      if exists (
        select 1 from unnest(new.pinned_post_ids) as pin(id)
        where not exists (select 1 from posts p where p.id = pin.id and p.author_id = new.id)
      ) then
        raise exception 'You can only feature your own reviews.' using errcode = '42501';
      end if;
    end if;
  end if;

  if new.avatar_url is distinct from old.avatar_url
     and not is_own_storage_url(new.avatar_url, 'avatars', new.id) then
    raise exception 'Avatars must be uploaded through EXPoints.' using errcode = '22023';
  end if;
  if new.banner_url is distinct from old.banner_url
     and not is_own_storage_url(new.banner_url, 'avatars', new.id) then
    raise exception 'Banners must be uploaded through EXPoints.' using errcode = '22023';
  end if;

  return new;
end $$;
revoke execute on function guard_profile_columns() from public, anon, authenticated;

do $$ begin
  alter table profiles add constraint favorite_game_max_length check (length(favorite_game) <= 120) not valid;
exception when duplicate_object then null; end $$;
do $$ begin
  alter table profiles add constraint favorite_genre_max_length check (length(favorite_genre) <= 60) not valid;
exception when duplicate_object then null; end $$;


-- ── 8. Games: created only through upsert_game ─────────────────────────────
alter table games add column if not exists created_by uuid references profiles(id) on delete set null;
create index if not exists idx_games_created_by on games (created_by, created_at desc);

drop policy if exists games_write on games;

create or replace function upsert_game(p_name text)
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  uid    uuid := auth.uid();
  p_slug text;
  gid    bigint;
  recent integer;
begin
  -- anon has no EXECUTE grant, so a null uid here is the service role or the
  -- SQL editor. A signed-in caller must not be banned.
  if uid is not null and not is_active(uid) then
    raise exception 'Your account can''t add games.' using errcode = '42501';
  end if;

  p_name := btrim(regexp_replace(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', '', 'g'), '\s+', ' ', 'g'));
  if p_name = '' then return null; end if;
  p_name := left(p_name, 160);

  p_slug := left(regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g'), 110);
  p_slug := btrim(p_slug, '-');
  if p_slug = '' then p_slug := 'game-' || md5(p_name); end if;

  select id into gid from games where slug = p_slug;
  if gid is not null then return gid; end if;

  -- New titles are capped per user per day, so the catalogue can't be flooded.
  if uid is not null and not is_admin(uid) then
    perform pg_advisory_xact_lock(hashtext('games:' || uid::text));
    select count(*) into recent
      from games where created_by = uid and created_at > now() - interval '1 day';
    if recent >= 15 then
      raise exception 'RATE_LIMITED: too many new games today' using errcode = 'P0001';
    end if;
  end if;

  -- DO NOTHING, not DO UPDATE: an existing game's name is never rewritten.
  insert into games (slug, name, created_by) values (p_slug, p_name, uid)
  on conflict (slug) do nothing
  returning id into gid;

  if gid is null then
    select id into gid from games where slug = p_slug;
  end if;
  return gid;
end $$;
revoke execute on function upsert_game(text) from public, anon;
grant  execute on function upsert_game(text) to authenticated;


-- ── 9. Rate limits ─────────────────────────────────────────────────────────
-- Usage: enforce_rate_limit(<user column>, <max rows>, <window seconds>)
create or replace function enforce_rate_limit()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  uid    uuid := auth.uid();
  col    text := tg_argv[0];
  max_n  integer := tg_argv[1]::integer;
  win    interval := make_interval(secs => tg_argv[2]::integer);
  recent integer;
begin
  -- Service role, SQL editor and admins are exempt.
  if uid is null or is_admin(uid) then
    return new;
  end if;

  -- Serialises one user's concurrent inserts so a parallel burst can't slip
  -- past the count.
  perform pg_advisory_xact_lock(hashtext(tg_table_name || ':' || uid::text));

  execute format(
    'select count(*) from %I where %I = $1 and created_at > now() - $2',
    tg_table_name, col
  ) into recent using uid, win;

  if recent >= max_n then
    raise exception 'RATE_LIMITED: % per % on %', max_n, win, tg_table_name
      using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke execute on function enforce_rate_limit() from public, anon, authenticated;

create index if not exists idx_comment_stars_user on comment_stars (user_id, created_at desc);
create index if not exists idx_reports_reporter   on reports (reporter_id, created_at desc);

drop trigger if exists trg_rate_posts_burst on posts;
create trigger trg_rate_posts_burst before insert on posts
  for each row execute function enforce_rate_limit('author_id', '5', '600');
drop trigger if exists trg_rate_posts_daily on posts;
create trigger trg_rate_posts_daily before insert on posts
  for each row execute function enforce_rate_limit('author_id', '30', '86400');

drop trigger if exists trg_rate_comments_burst on comments;
create trigger trg_rate_comments_burst before insert on comments
  for each row execute function enforce_rate_limit('author_id', '8', '60');
drop trigger if exists trg_rate_comments_daily on comments;
create trigger trg_rate_comments_daily before insert on comments
  for each row execute function enforce_rate_limit('author_id', '300', '86400');

drop trigger if exists trg_rate_post_stars on post_stars;
create trigger trg_rate_post_stars before insert on post_stars
  for each row execute function enforce_rate_limit('user_id', '60', '60');

drop trigger if exists trg_rate_comment_stars on comment_stars;
create trigger trg_rate_comment_stars before insert on comment_stars
  for each row execute function enforce_rate_limit('user_id', '60', '60');

drop trigger if exists trg_rate_bookmarks on bookmarks;
create trigger trg_rate_bookmarks before insert on bookmarks
  for each row execute function enforce_rate_limit('user_id', '60', '60');

drop trigger if exists trg_rate_reports on reports;
create trigger trg_rate_reports before insert on reports
  for each row execute function enforce_rate_limit('reporter_id', '10', '3600');


-- ── 10. Star notifications are de-duplicated ───────────────────────────────
-- Star → unstar → star used to send a fresh notification every time.
create or replace function on_post_star_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  author       uuid;
  actor_name   text;
  post_title   text;
begin
  perform set_config('app.system_write', 'on', true);

  if tg_op = 'INSERT' then
    update posts set star_count = star_count + 1
      where id = new.post_id
      returning author_id, title into author, post_title;

    perform refresh_post_hot(new.post_id);

    if author is distinct from new.user_id then
      update profiles set stars_received = stars_received + 1 where id = author;
      perform award_exp(author, 'post_star_received');

      if not exists (
        select 1 from notifications n
        where n.user_id = author
          and n.actor_id = new.user_id
          and n.type = 'star'
          and n.link = '/post/' || new.post_id
          and n.created_at > now() - interval '1 day'
      ) then
        select username into actor_name from profiles where id = new.user_id;
        insert into notifications (user_id, actor_id, type, title, body, link)
        values (
          author, new.user_id, 'star',
          '@' || coalesce(actor_name, 'Someone') || ' starred your review',
          post_title,
          '/post/' || new.post_id
        );
      end if;
    end if;

  elsif tg_op = 'DELETE' then
    update posts set star_count = greatest(0, star_count - 1)
      where id = old.post_id
      returning author_id into author;

    perform refresh_post_hot(old.post_id);

    if author is distinct from old.user_id then
      update profiles set stars_received = greatest(0, stars_received - 1) where id = author;
      perform award_exp(author, 'post_star_received', -1);
    end if;
  end if;

  perform set_config('app.system_write', 'off', true);
  return coalesce(new, old);
end $$;
revoke execute on function on_post_star_change() from public, anon, authenticated;


-- ── 11. Table privileges ───────────────────────────────────────────────────
-- Signed-out visitors only ever read. RLS already refused their writes; now
-- the grants do too, so a future policy mistake can't open a hole.
revoke insert, update, delete on all tables in schema public from anon;
-- TRUNCATE ignores RLS entirely. Nothing in the app needs these.
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;

-- Games are created only by upsert_game (SECURITY DEFINER).
revoke insert, update, delete on games from authenticated;

-- Notifications are written by the system; users may only mark them read.
revoke insert, update on notifications from authenticated;
grant  update (is_read) on notifications to authenticated;

-- The moderation log is written by admins through RLS; nobody else touches it.
revoke all on moderation_log from anon;

-- Profiles: only the fields the settings page edits are writable…
revoke insert, update, delete on profiles from authenticated;
grant  update (username, display_name, bio, avatar_url, banner_url,
               favorite_game, favorite_genre, pinned_post_ids)
  on profiles to authenticated;

-- …and ban details are private. Banned users read their own through
-- my_ban_details(); the admin panel reads them with the service role.
revoke select on profiles from anon, authenticated;
grant  select (id, username, display_name, bio, avatar_url, banner_url,
               favorite_game, favorite_genre, exp, level, role, is_banned,
               post_count, comment_count, stars_received, pinned_post_ids,
               created_at, updated_at)
  on profiles to anon, authenticated;

create or replace function my_ban_details()
returns table (ban_reason text, banned_at timestamptz, banned_by_username text)
language sql stable security definer set search_path = public as $$
  select p.ban_reason, p.banned_at, b.username
    from profiles p
    left join profiles b on b.id = p.banned_by
   where p.id = auth.uid() and p.is_banned;
$$;
revoke execute on function my_ban_details() from public, anon;
grant  execute on function my_ban_details() to authenticated;


-- ── 12. Storage: public files, private listings ────────────────────────────
-- Public buckets serve files by URL without consulting RLS. The old
-- "public read" SELECT policies only added the ability to LIST every user's
-- uploads through the API. Owners keep SELECT on their own folder, which the
-- avatar upload's upsert needs.
drop policy if exists "avatars public read" on storage.objects;
drop policy if exists "avatars owner read"  on storage.objects;
create policy "avatars owner read" on storage.objects
  for select using (
    bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "post images public read" on storage.objects;
drop policy if exists "post images owner read"  on storage.objects;
create policy "post images owner read" on storage.objects
  for select using (
    bucket_id = 'post-images'
    and ((storage.foldername(name))[1] = auth.uid()::text or is_admin())
  );


-- ── 13. Auth throttle (used by the app's sign-in / sign-up / reset) ────────
-- The app calls Supabase Auth from the server, so Supabase sees Vercel's IP,
-- not the attacker's. The app records attempts here per client IP and per
-- e-mail (both SHA-256 hashed — no raw PII is stored).
create table if not exists auth_throttle (
  id         bigserial primary key,
  bucket     text not null,
  key_hash   text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_auth_throttle_lookup on auth_throttle (bucket, key_hash, created_at desc);
alter table auth_throttle enable row level security;   -- no policies: service role only
revoke all on auth_throttle from anon, authenticated;
revoke all on sequence auth_throttle_id_seq from anon, authenticated;

/* Records one attempt and returns true, or returns false when over the limit. */
create or replace function auth_throttle_hit(
  p_bucket text, p_key_hash text, p_max integer, p_window_seconds integer
) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  recent integer;
begin
  if p_bucket is null or p_key_hash is null
     or length(p_bucket) > 40 or length(p_key_hash) > 128
     or p_max < 1 or p_window_seconds < 1 then
    return false;
  end if;

  perform pg_advisory_xact_lock(hashtext('auth:' || p_bucket || ':' || p_key_hash));

  select count(*) into recent
    from auth_throttle
   where bucket = p_bucket and key_hash = p_key_hash
     and created_at > now() - make_interval(secs => p_window_seconds);

  if recent >= p_max then
    return false;
  end if;

  insert into auth_throttle (bucket, key_hash) values (p_bucket, p_key_hash);

  -- Occasional sweep keeps the table small without a cron job.
  if random() < 0.02 then
    delete from auth_throttle where created_at < now() - interval '2 days';
  end if;
  return true;
end $$;
revoke execute on function auth_throttle_hit(text, text, integer, integer) from public, anon, authenticated;
grant  execute on function auth_throttle_hit(text, text, integer, integer) to service_role;


-- ── 14. RULE FOR EVERY FUNCTION ADDED LATER ────────────────────────────────
-- Postgres grants EXECUTE to PUBLIC on every new function, and PostgREST turns
-- each one into a public /rpc endpoint. (A per-schema ALTER DEFAULT
-- PRIVILEGES can't undo the global PUBLIC grant, so it isn't relied on here.)
-- Follow every CREATE FUNCTION in public with:
--     revoke execute on function <name>(<args>) from public, anon, authenticated;
-- and grant back only to the roles that genuinely call it.

commit;

do $$ begin
  raise notice '004 security hardening applied.';
end $$;
