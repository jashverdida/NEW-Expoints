-- ═══════════════════════════════════════════════════════════════════════════
--  INTEGRITY + MODERATION HARDENING
--
--  1. EXP farming: posting (or commenting) and then deleting kept the EXP, so
--     post → delete → post was an infinite EXP loop. Deleting now takes back
--     exactly what creating gave.
--  2. Replies could point at a comment on a DIFFERENT post (the API accepted
--     any parent_id). Replies are now validated against their post, and kept
--     two levels deep, which is what the UI renders.
--  3. Usernames were unique case-sensitively only, so "Bob" and "bob" could
--     both exist and /u/bob was ambiguous. Now unique case-insensitively.
--  4. Upload buckets had no server-side size or type limits — the checks lived
--     only in the browser. Limits are now enforced by Storage itself.
--  5. Text columns had no upper bound at the database level.
--  6. Admins are now notified when a report is filed, so the queue doesn't
--     depend on someone remembering to check it.
--
--  Safe to run on a live database. Idempotent.
-- ═══════════════════════════════════════════════════════════════════════════


-- ── 1. Deleting content reverses the EXP it earned ─────────────────────────
create or replace function on_post_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform set_config('app.system_write', 'on', true);

  if tg_op = 'INSERT' then
    update profiles set post_count = post_count + 1 where id = new.author_id;
    if new.game_id is not null then
      update games set post_count = post_count + 1 where id = new.game_id;
    end if;
    perform award_exp(new.author_id, 'post_created');
    perform refresh_post_hot(new.id);

  elsif tg_op = 'DELETE' then
    update profiles set post_count = greatest(0, post_count - 1) where id = old.author_id;
    if old.game_id is not null then
      update games set post_count = greatest(0, post_count - 1) where id = old.game_id;
    end if;
    -- Mirrors the INSERT award, so post → delete → repost can't farm EXP.
    perform award_exp(old.author_id, 'post_created', -1);
  end if;

  perform set_config('app.system_write', 'off', true);
  return coalesce(new, old);
end $$;

create or replace function on_comment_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  post_author   uuid;
  post_title    text;
  parent_author uuid;
  actor_name    text;
begin
  perform set_config('app.system_write', 'on', true);

  if tg_op = 'INSERT' then
    update posts set comment_count = comment_count + 1
      where id = new.post_id
      returning author_id, title into post_author, post_title;

    update profiles set comment_count = comment_count + 1 where id = new.author_id;
    perform award_exp(new.author_id, 'comment_created');
    perform refresh_post_hot(new.post_id);

    select username into actor_name from profiles where id = new.author_id;

    if new.parent_id is not null then
      update comments set reply_count = reply_count + 1
        where id = new.parent_id
        returning author_id into parent_author;

      if parent_author is distinct from new.author_id then
        insert into notifications (user_id, actor_id, type, title, body, link)
        values (
          parent_author, new.author_id, 'reply',
          '@' || coalesce(actor_name, 'Someone') || ' replied to you',
          left(new.body, 140),
          '/post/' || new.post_id || '#comment-' || new.id
        );
      end if;

    elsif post_author is distinct from new.author_id then
      insert into notifications (user_id, actor_id, type, title, body, link)
      values (
        post_author, new.author_id, 'comment',
        '@' || coalesce(actor_name, 'Someone') || ' commented on your review',
        left(new.body, 140),
        '/post/' || new.post_id || '#comment-' || new.id
      );
    end if;

  elsif tg_op = 'DELETE' then
    update posts set comment_count = greatest(0, comment_count - 1) where id = old.post_id;
    update profiles set comment_count = greatest(0, comment_count - 1) where id = old.author_id;
    if old.parent_id is not null then
      update comments set reply_count = greatest(0, reply_count - 1) where id = old.parent_id;
    end if;
    -- Mirrors the INSERT award, so comment → delete can't farm EXP.
    perform award_exp(old.author_id, 'comment_created', -1);
    perform refresh_post_hot(old.post_id);
  end if;

  perform set_config('app.system_write', 'off', true);
  return coalesce(new, old);
end $$;


-- ── 2. Replies must belong to the same post, and stay two levels deep ──────
create or replace function validate_comment_parent()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  parent_post   bigint;
  parent_parent bigint;
begin
  if new.parent_id is null then
    return new;
  end if;

  select post_id, parent_id into parent_post, parent_parent
    from comments where id = new.parent_id;

  if not found or parent_post <> new.post_id then
    raise exception 'That comment is not on this review.' using errcode = '23514';
  end if;

  -- A reply to a reply joins the root thread instead of nesting a third level.
  if parent_parent is not null then
    new.parent_id := parent_parent;
  end if;

  return new;
end $$;

drop trigger if exists trg_comment_parent on comments;
create trigger trg_comment_parent before insert on comments
  for each row execute function validate_comment_parent();


-- ── 3. Case-insensitive unique usernames ───────────────────────────────────
do $$ begin
  create unique index if not exists uq_profiles_username_ci on profiles (lower(username));
exception when unique_violation then
  raise notice 'uq_profiles_username_ci NOT created: two usernames differ only by case. '
               'Rename one (select lower(username), count(*) from profiles group by 1 having count(*) > 1) and re-run.';
end $$;


-- ── 4. Storage limits enforced server-side ─────────────────────────────────
update storage.buckets
   set file_size_limit = 4 * 1024 * 1024,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']
 where id = 'avatars';

update storage.buckets
   set file_size_limit = 5 * 1024 * 1024,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']
 where id = 'post-images';


-- ── 5. Upper bounds on free text ───────────────────────────────────────────
-- NOT VALID: enforced for every new write without failing on old rows.
do $$ begin
  alter table posts add constraint content_max_length check (length(content) <= 20000) not valid;
exception when duplicate_object then null; end $$;

do $$ begin
  alter table comments add constraint body_max_length check (length(body) <= 4000) not valid;
exception when duplicate_object then null; end $$;

do $$ begin
  alter table profiles add constraint bio_max_length check (length(bio) <= 500) not valid;
exception when duplicate_object then null; end $$;

do $$ begin
  alter table reports add constraint reason_max_length check (length(reason) <= 1000) not valid;
exception when duplicate_object then null; end $$;


-- ── 6. Tell admins when a report comes in ──────────────────────────────────
create or replace function notify_admins_of_report()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into notifications (user_id, actor_id, type, title, body, link)
  select
    a.id,
    new.reporter_id,
    'moderation',
    'New report in the queue',
    left(new.reason, 140),
    '/admin?tab=reports'
  from profiles a
  where a.role = 'admin'
    and a.id is distinct from new.reporter_id;
  return new;
end $$;

drop trigger if exists trg_report_notify on reports;
create trigger trg_report_notify after insert on reports
  for each row execute function notify_admins_of_report();
