-- Puff · profiles, private crews, crew membership + Row Level Security.
--
-- Access model
--   • Every table has RLS on. Nothing is readable by signed-out (anon) users.
--   • You can read your own profile and the profiles of people who share a crew with you.
--   • You can only read crews (and their rosters) you are a member of.
--   • Crews and memberships are never written directly from the client. Creating,
--     joining, leaving and role changes go through the functions at the bottom of
--     this file, which validate the caller and keep the "at least one admin" rule.

-- ─────────────────────────────────────────────────────────────────────────────
-- Schema for internal helpers (not exposed through the Data API)
-- ─────────────────────────────────────────────────────────────────────────────
create schema if not exists private;
grant usage on schema private to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- Tables
-- ─────────────────────────────────────────────────────────────────────────────
create type public.crew_role as enum ('admin', 'member');

create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  username     text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 40),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table public.crews (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 2 and 40),
  invite_code text not null unique check (invite_code ~ '^[A-Z2-9]{8}$'),
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);

create table public.crew_members (
  crew_id   uuid not null references public.crews (id) on delete cascade,
  user_id   uuid not null references public.profiles (id) on delete cascade,
  role      public.crew_role not null default 'member',
  joined_at timestamptz not null default now(),
  primary key (crew_id, user_id)
);

create index crew_members_user_id_idx on public.crew_members (user_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- Helper functions used by RLS policies.
-- SECURITY DEFINER so policies on crew_members can check membership without
-- recursively triggering crew_members' own policies.
-- ─────────────────────────────────────────────────────────────────────────────
create function private.is_crew_member(target_crew uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.crew_members
    where crew_id = target_crew and user_id = (select auth.uid())
  );
$$;

create function private.is_crew_admin(target_crew uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.crew_members
    where crew_id = target_crew and user_id = (select auth.uid()) and role = 'admin'
  );
$$;

create function private.shares_crew_with(other_user uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.crew_members mine
    join public.crew_members theirs on theirs.crew_id = mine.crew_id
    where mine.user_id = (select auth.uid()) and theirs.user_id = other_user
  );
$$;

-- 8-character invite code from an unambiguous alphabet (no I, O, 0, 1).
-- Randomness comes from gen_random_uuid(), which uses a cryptographic RNG.
create function private.generate_invite_code()
returns text
language plpgsql volatile set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  bytes bytea;
  code  text;
begin
  loop
    bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    code := '';
    -- Skip bytes 6–9, which carry the UUID version/variant bits.
    for i in 0..7 loop
      code := code || substr(alphabet, (get_byte(bytes, case when i < 6 then i else i + 4 end) % 32) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.crews where invite_code = code);
  end loop;
  return code;
end;
$$;

revoke all on all functions in schema private from public;
grant execute on function private.is_crew_member(uuid)   to authenticated;
grant execute on function private.is_crew_admin(uuid)    to authenticated;
grant execute on function private.shares_crew_with(uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- Triggers
-- ─────────────────────────────────────────────────────────────────────────────
create function private.set_updated_at()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

-- Creates the profile row when someone signs up. Username and display name come
-- from the metadata the app passes to supabase.auth.signUp(); users created some
-- other way (e.g. the dashboard) get a generated fallback they can edit later.
create function private.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  meta  jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  uname text  := lower(btrim(coalesce(meta ->> 'username', '')));
  dname text  := btrim(coalesce(meta ->> 'display_name', ''));
begin
  if uname !~ '^[a-z0-9_]{3,20}$' then
    uname := 'skater_' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;
  if dname = '' then
    dname := coalesce(nullif(split_part(coalesce(new.email, ''), '@', 1), ''), uname);
  end if;

  insert into public.profiles (id, username, display_name)
  values (new.id, uname, left(dname, 40));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- ─────────────────────────────────────────────────────────────────────────────
-- Privileges. Supabase grants everything on new public tables to anon and
-- authenticated by default; reset that and grant only what the app needs.
-- ─────────────────────────────────────────────────────────────────────────────
revoke all on public.profiles, public.crews, public.crew_members from anon, authenticated;

grant select on public.profiles, public.crews, public.crew_members to authenticated;
grant update (username, display_name) on public.profiles to authenticated;
grant update (name) on public.crews to authenticated;
grant delete on public.crews to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- Row Level Security
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.profiles     enable row level security;
alter table public.crews        enable row level security;
alter table public.crew_members enable row level security;

create policy "Read own profile and crewmates"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or private.shares_crew_with(id));

create policy "Update own profile"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy "Members read their crews"
  on public.crews for select to authenticated
  using (private.is_crew_member(id));

create policy "Admins rename their crews"
  on public.crews for update to authenticated
  using (private.is_crew_admin(id))
  with check (private.is_crew_admin(id));

create policy "Admins delete their crews"
  on public.crews for delete to authenticated
  using (private.is_crew_admin(id));

create policy "Members read their crew rosters"
  on public.crew_members for select to authenticated
  using (private.is_crew_member(crew_id));

-- No insert/update/delete policies on crew_members: membership changes only
-- happen through the functions below.

-- ─────────────────────────────────────────────────────────────────────────────
-- App functions (callable via supabase.rpc)
-- ─────────────────────────────────────────────────────────────────────────────

-- Used by the sign-up form before creating the account.
create function public.username_available(candidate text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select not exists (select 1 from public.profiles where username = lower(btrim(candidate)));
$$;

create function public.create_crew(crew_name text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  uid    uuid := auth.uid();
  new_id uuid;
begin
  if uid is null then
    raise exception 'You need to be signed in.';
  end if;

  insert into public.crews (name, invite_code, created_by)
  values (btrim(crew_name), private.generate_invite_code(), uid)
  returning id into new_id;

  insert into public.crew_members (crew_id, user_id, role)
  values (new_id, uid, 'admin');

  return new_id;
end;
$$;

create function public.join_crew(code text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  uid    uuid := auth.uid();
  target uuid;
begin
  if uid is null then
    raise exception 'You need to be signed in.';
  end if;

  select id into target
  from public.crews
  where invite_code = upper(regexp_replace(coalesce(code, ''), '[^A-Za-z0-9]', '', 'g'));

  if target is null then
    raise exception 'That invite code doesn''t match any crew.';
  end if;

  insert into public.crew_members (crew_id, user_id)
  values (target, uid)
  on conflict do nothing;

  return target;
end;
$$;

create function public.regenerate_invite_code(target_crew uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  new_code text;
begin
  if not private.is_crew_admin(target_crew) then
    raise exception 'Only crew admins can do that.';
  end if;

  update public.crews
  set invite_code = private.generate_invite_code()
  where id = target_crew
  returning invite_code into new_code;

  return new_code;
end;
$$;

create function public.set_member_role(target_crew uuid, target_user uuid, new_role public.crew_role)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  current_role_value public.crew_role;
begin
  if not private.is_crew_admin(target_crew) then
    raise exception 'Only crew admins can do that.';
  end if;

  -- Serialize role changes per crew so two admins can't demote each other at once.
  perform 1 from public.crews where id = target_crew for update;

  select role into current_role_value
  from public.crew_members
  where crew_id = target_crew and user_id = target_user;

  if current_role_value is null then
    raise exception 'That skater isn''t in this crew.';
  end if;

  if current_role_value = 'admin' and new_role = 'member' and (
    select count(*) from public.crew_members where crew_id = target_crew and role = 'admin'
  ) = 1 then
    raise exception 'A crew needs at least one admin.';
  end if;

  update public.crew_members
  set role = new_role
  where crew_id = target_crew and user_id = target_user;
end;
$$;

create function public.remove_member(target_crew uuid, target_user uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_crew_admin(target_crew) then
    raise exception 'Only crew admins can do that.';
  end if;
  if target_user = auth.uid() then
    raise exception 'Use "Leave crew" to remove yourself.';
  end if;

  perform 1 from public.crews where id = target_crew for update;

  delete from public.crew_members
  where crew_id = target_crew and user_id = target_user;
end;
$$;

create function public.leave_crew(target_crew uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  uid     uuid := auth.uid();
  my_role public.crew_role;
begin
  if uid is null then
    raise exception 'You need to be signed in.';
  end if;

  perform 1 from public.crews where id = target_crew for update;

  select role into my_role
  from public.crew_members
  where crew_id = target_crew and user_id = uid;

  if my_role is null then
    raise exception 'You''re not in that crew.';
  end if;

  if my_role = 'admin'
    and (select count(*) from public.crew_members where crew_id = target_crew and role = 'admin') = 1
    and (select count(*) from public.crew_members where crew_id = target_crew) > 1 then
    raise exception 'Make someone else an admin before you leave.';
  end if;

  delete from public.crew_members where crew_id = target_crew and user_id = uid;

  -- Last one out: remove the empty crew.
  delete from public.crews c
  where c.id = target_crew
    and not exists (select 1 from public.crew_members m where m.crew_id = target_crew);
end;
$$;

revoke execute on function
  public.username_available(text),
  public.create_crew(text),
  public.join_crew(text),
  public.regenerate_invite_code(uuid),
  public.set_member_role(uuid, uuid, public.crew_role),
  public.remove_member(uuid, uuid),
  public.leave_crew(uuid)
from public, anon, authenticated;

grant execute on function public.username_available(text) to anon, authenticated;
grant execute on function
  public.create_crew(text),
  public.join_crew(text),
  public.regenerate_invite_code(uuid),
  public.set_member_role(uuid, uuid, public.crew_role),
  public.remove_member(uuid, uuid),
  public.leave_crew(uuid)
to authenticated;
