-- Phase 2: private family spaces, family constellations and Threads of Life.
--
-- Privacy by construction: everything here lives in its own tables. Nothing in this file
-- touches public.profiles, the public search/get functions or their policies, so a living
-- or private person can never appear on a public page.
--
-- Every function checks a database-side feature flag. The anon key is public, so hiding a
-- page in the interface would not be enough to keep an unapproved feature closed.
-- Platform moderators get no access to family content: only members of a space do.
--
-- Rollback: supabase/rollback/0007_family_down.sql

-- ---------------------------------------------------------------------------
-- Feature flags
-- ---------------------------------------------------------------------------
create table public.feature_flags (
  key text primary key check (key ~ '^[a-z0-9_]{3,40}$'),
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

insert into public.feature_flags (key) values
  ('family_spaces'),       -- private family spaces, persons, relations, constellation
  ('threads_of_life'),     -- stories, letters, timeline, media, memory calendar
  ('universe_3d'),         -- optional 3D navigation of the public universe
  ('time_capsule')         -- not built: needs retention / inheritance policies first
on conflict (key) do nothing;

alter table public.feature_flags enable row level security;
create policy "flags are readable" on public.feature_flags for select to anon, authenticated using (true);
grant select on public.feature_flags to anon, authenticated;

create function public.feature_enabled(p_key text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select enabled from public.feature_flags where key = p_key), false);
$$;

create function public.require_feature(p_key text)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.feature_enabled(p_key) then
    raise exception 'feature_disabled';
  end if;
end;
$$;

create function public.set_feature_flag(p_key text, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'not_authorized';
  end if;
  update public.feature_flags set enabled = p_enabled, updated_at = now(), updated_by = auth.uid() where key = p_key;
  if not found then
    raise exception 'not_found';
  end if;
  perform public.write_audit('feature_flag_set', 'feature_flag', null, jsonb_build_object('key', p_key, 'enabled', p_enabled));
end;
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.family_spaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.family_members (
  space_id uuid not null references public.family_spaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'editor', 'viewer')),
  -- The name a member chooses to show to the others in this space (never their email).
  display_name text check (char_length(display_name) <= 80),
  -- Memory-calendar reminders are opt-in. Nothing is sent by this codebase.
  notify_opt_in boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (space_id, user_id)
);
create index family_members_user on public.family_members (user_id);

create table public.family_invitations (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.family_spaces (id) on delete cascade,
  role text not null check (role in ('editor', 'viewer')),
  -- Only the SHA-256 of the token is stored; the token itself is shown once to the owner.
  token_hash text not null unique,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  accepted_by uuid references auth.users (id) on delete set null,
  accepted_at timestamptz,
  revoked_at timestamptz
);
create index family_invitations_space on public.family_invitations (space_id);

create table public.family_persons (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.family_spaces (id) on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 1 and 200),
  is_living boolean not null,
  birth_year integer check (birth_year between 1 and 2200),
  birth_month integer check (birth_month between 1 and 12),
  birth_day integer check (birth_day between 1 and 31),
  death_year integer check (death_year between 1 and 2200),
  death_month integer check (death_month between 1 and 12),
  death_day integer check (death_day between 1 and 31),
  note text check (char_length(note) <= 4000),
  -- A living person may be recorded only with their consent, and the record says who confirmed it.
  consent_status text not null default 'not_required' check (consent_status in ('not_required', 'given')),
  consent_note text check (char_length(consent_note) <= 1000),
  consent_recorded_by uuid references auth.users (id) on delete set null,
  consent_at timestamptz,
  -- Optional pointer to a published public page. The link is one-way and private.
  linked_profile_id uuid references public.profiles (id) on delete set null,
  star_x double precision not null,
  star_y double precision not null,
  star_z double precision not null,
  -- Where the family placed this star in their own constellation (null = automatic layout).
  layout_x real check (layout_x between 0 and 1),
  layout_y real check (layout_y between 0 and 1),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, space_id),
  check (birth_month is null or birth_year is not null),
  check (birth_day is null or birth_month is not null),
  check (death_month is null or death_year is not null),
  check (death_day is null or death_month is not null),
  check (not is_living or (death_year is null and consent_status = 'given' and char_length(btrim(coalesce(consent_note, ''))) > 0)),
  check (not is_living or linked_profile_id is null)
);
create index family_persons_space on public.family_persons (space_id);

-- A factual statement entered by a family member. Never inferred from names or dates.
create table public.family_relations (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null,
  from_person uuid not null,
  to_person uuid not null,
  -- parent: from_person is a parent of to_person.
  type text not null check (type in ('parent', 'partner', 'sibling', 'other')),
  note text check (char_length(note) <= 500),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  check (from_person <> to_person),
  foreign key (from_person, space_id) references public.family_persons (id, space_id) on delete cascade,
  foreign key (to_person, space_id) references public.family_persons (id, space_id) on delete cascade
);
create unique index family_relations_pair
  on public.family_relations (space_id, least(from_person, to_person), greatest(from_person, to_person), type);

-- Threads of Life: shared narratives. Deliberately separate from family_relations, so a
-- story about two people never becomes a genealogical claim.
create table public.family_stories (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.family_spaces (id) on delete cascade,
  kind text not null check (kind in ('story', 'letter', 'event')),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  body text check (char_length(body) <= 20000),
  event_year integer check (event_year between 1 and 2200),
  event_month integer check (event_month between 1 and 12),
  event_day integer check (event_day between 1 and 31),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, space_id),
  check (event_month is null or event_year is not null),
  check (event_day is null or event_month is not null)
);
create index family_stories_space on public.family_stories (space_id);

create table public.family_story_persons (
  story_id uuid not null,
  person_id uuid not null,
  space_id uuid not null,
  primary key (story_id, person_id),
  foreign key (story_id, space_id) references public.family_stories (id, space_id) on delete cascade,
  foreign key (person_id, space_id) references public.family_persons (id, space_id) on delete cascade
);

-- Files live in the private `family-media` bucket under "<space id>/...".
create table public.family_media (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.family_spaces (id) on delete cascade,
  person_id uuid,
  story_id uuid,
  storage_key text not null unique,
  kind text not null check (kind in ('image', 'audio')),
  caption text check (char_length(caption) <= 500),
  -- The uploader declares the file is an original recording or photograph.
  -- Synthetic voices and generated likenesses are not accepted.
  declared_original boolean not null check (declared_original),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (person_id, space_id) references public.family_persons (id, space_id) on delete cascade,
  foreign key (story_id, space_id) references public.family_stories (id, space_id) on delete cascade
);
create index family_media_space on public.family_media (space_id);

-- Who did what in a space. Holds ids and actions only, never names or story text, and
-- has no foreign key to the space so the record of a deletion survives the deletion.
create table public.family_audit (
  id bigint generated always as identity primary key,
  space_id uuid not null,
  actor_id uuid,
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index family_audit_space on public.family_audit (space_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Star identity: one immutable star per family person, same rule as public profiles.
-- ---------------------------------------------------------------------------
create function public.family_persons_assign_star()
returns trigger
language plpgsql
as $$
declare
  c double precision[] := public.star_coordinates(new.id, 0);
begin
  new.star_x := c[1];
  new.star_y := c[2];
  new.star_z := c[3];
  return new;
end;
$$;

create trigger family_persons_assign_star
  before insert on public.family_persons
  for each row execute function public.family_persons_assign_star();

create function public.family_persons_guard_identity()
returns trigger
language plpgsql
as $$
begin
  if new.id is distinct from old.id
     or new.space_id is distinct from old.space_id
     or new.star_x is distinct from old.star_x
     or new.star_y is distinct from old.star_y
     or new.star_z is distinct from old.star_z then
    raise exception 'person_identity_is_immutable';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger family_persons_guard_identity
  before update on public.family_persons
  for each row execute function public.family_persons_guard_identity();

-- ---------------------------------------------------------------------------
-- Membership helpers. Security definer, so policies on family_members do not recurse.
-- ---------------------------------------------------------------------------
create function public.family_role(p_space uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select m.role from public.family_members m
  where m.space_id = p_space and m.user_id = auth.uid() and public.feature_enabled('family_spaces');
$$;

create function public.is_family_member(p_space uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.family_role(p_space) is not null;
$$;

create function public.family_can_edit(p_space uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.family_role(p_space) in ('owner', 'editor'), false);
$$;

-- Raises unless the caller holds one of the roles in THIS space. Returns the caller's id.
create function public.require_family_role(p_space uuid, p_roles text[])
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_user();
  r text;
begin
  perform public.require_feature('family_spaces');
  r := public.family_role(p_space);
  if r is null then
    raise exception 'not_found'; -- do not reveal that the space exists
  end if;
  if not (r = any (p_roles)) then
    raise exception 'not_authorized';
  end if;
  return uid;
end;
$$;

create function public.family_log(p_space uuid, p_action text, p_detail jsonb default '{}'::jsonb)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.family_audit (space_id, actor_id, action, detail) values (p_space, auth.uid(), p_action, coalesce(p_detail, '{}'::jsonb));
$$;

-- A space must never be left without an owner. Normal removal is blocked by `last_owner`;
-- this covers the one path that bypasses it: the owner's account being deleted. The
-- longest-standing editor (failing that, member) becomes the owner. If nobody is left, the
-- space's records are removed: no one could reach them again.
create function public.family_members_keep_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  heir uuid;
begin
  if old.role <> 'owner'
     or not exists (select 1 from public.family_spaces where id = old.space_id)
     or exists (select 1 from public.family_members where space_id = old.space_id and role = 'owner') then
    return null;
  end if;
  select user_id into heir from public.family_members where space_id = old.space_id
    order by (role = 'editor') desc, joined_at, user_id limit 1;
  if heir is null then
    insert into public.family_audit (space_id, action, detail)
      values (old.space_id, 'space_removed_no_members',
        jsonb_build_object('files', (select count(*) from public.family_media where space_id = old.space_id)));
    delete from public.family_spaces where id = old.space_id;
  else
    update public.family_members set role = 'owner' where space_id = old.space_id and user_id = heir;
    insert into public.family_audit (space_id, action, detail)
      values (old.space_id, 'ownership_inherited', jsonb_build_object('user', heir));
  end if;
  return null;
end;
$$;
revoke all on function public.family_members_keep_owner() from public, anon, authenticated;
create trigger family_members_keep_owner after delete on public.family_members
  for each row execute function public.family_members_keep_owner();

-- ---------------------------------------------------------------------------
-- Row level security: members read their own space; nobody writes tables directly.
-- ---------------------------------------------------------------------------
alter table public.family_spaces enable row level security;
alter table public.family_members enable row level security;
alter table public.family_invitations enable row level security;
alter table public.family_persons enable row level security;
alter table public.family_relations enable row level security;
alter table public.family_stories enable row level security;
alter table public.family_story_persons enable row level security;
alter table public.family_media enable row level security;
alter table public.family_audit enable row level security;

create policy "members read their space" on public.family_spaces
  for select to authenticated using (public.is_family_member(id));
create policy "members read membership" on public.family_members
  for select to authenticated using (public.is_family_member(space_id));
create policy "owners read invitations" on public.family_invitations
  for select to authenticated using (public.family_role(space_id) = 'owner');
create policy "members read persons" on public.family_persons
  for select to authenticated using (public.is_family_member(space_id));
create policy "members read relations" on public.family_relations
  for select to authenticated using (public.is_family_member(space_id));
create policy "members read stories" on public.family_stories
  for select to authenticated
  using (public.is_family_member(space_id) and public.feature_enabled('threads_of_life'));
create policy "members read story links" on public.family_story_persons
  for select to authenticated
  using (public.is_family_member(space_id) and public.feature_enabled('threads_of_life'));
create policy "members read media" on public.family_media
  for select to authenticated
  using (public.is_family_member(space_id) and public.feature_enabled('threads_of_life'));
create policy "owners read the log" on public.family_audit
  for select to authenticated using (public.family_role(space_id) = 'owner');

revoke all on
  public.family_spaces, public.family_members, public.family_invitations, public.family_persons,
  public.family_relations, public.family_stories, public.family_story_persons, public.family_media,
  public.family_audit
from anon, authenticated;
grant select on
  public.family_spaces, public.family_members, public.family_persons, public.family_relations,
  public.family_stories, public.family_story_persons, public.family_media, public.family_audit
to authenticated;
-- The token hash is never readable, even by the owner.
grant select (id, space_id, role, created_by, created_at, expires_at, accepted_by, accepted_at, revoked_at)
  on public.family_invitations to authenticated;

-- ---------------------------------------------------------------------------
-- Spaces and membership
-- ---------------------------------------------------------------------------
create function public.create_family_space(p_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_user();
  new_id uuid;
begin
  perform public.require_feature('family_spaces');
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 120 then
    raise exception 'name_required';
  end if;
  if (select count(*) from public.family_members where user_id = uid and role = 'owner') >= 10 then
    raise exception 'too_many_spaces';
  end if;
  insert into public.family_spaces (name, created_by) values (btrim(p_name), uid) returning id into new_id;
  insert into public.family_members (space_id, user_id, role) values (new_id, uid, 'owner');
  perform public.family_log(new_id, 'space_created');
  return new_id;
end;
$$;

create function public.rename_family_space(p_space uuid, p_name text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_family_role(p_space, array['owner']);
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 120 then
    raise exception 'name_required';
  end if;
  update public.family_spaces set name = btrim(p_name) where id = p_space;
  perform public.family_log(p_space, 'space_renamed');
end;
$$;

-- Deletes the space and everything in it. Returns the storage keys the caller must remove.
create function public.delete_family_space(p_space uuid)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  keys text[];
begin
  perform public.require_family_role(p_space, array['owner']);
  select coalesce(array_agg(storage_key), '{}') into keys from public.family_media where space_id = p_space;
  delete from public.family_spaces where id = p_space;
  perform public.family_log(p_space, 'space_deleted', jsonb_build_object('files', coalesce(array_length(keys, 1), 0)));
  return keys;
end;
$$;

-- Returns the invitation id and the token. The token is shown once and cannot be recovered.
create function public.create_family_invitation(p_space uuid, p_role text, p_days integer default 7)
returns table (invitation_id uuid, token text)
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_family_role(p_space, array['owner']);
  t text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  new_id uuid;
begin
  if p_role is null or p_role not in ('editor', 'viewer') then
    raise exception 'invalid_role';
  end if;
  if p_days is null or p_days not between 1 and 30 then
    raise exception 'invalid_payload';
  end if;
  if (select count(*) from public.family_invitations i
      where i.space_id = p_space and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()) >= 20 then
    raise exception 'too_many_invitations';
  end if;
  insert into public.family_invitations (space_id, role, token_hash, created_by, expires_at)
  values (p_space, p_role, encode(sha256(convert_to(t, 'UTF8')), 'hex'), uid, now() + make_interval(days => p_days))
  returning id into new_id;
  perform public.family_log(p_space, 'invitation_created', jsonb_build_object('invitation', new_id, 'role', p_role));
  return query select new_id, t;
end;
$$;

create function public.revoke_family_invitation(p_invitation uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  s uuid;
begin
  select space_id into s from public.family_invitations where id = p_invitation;
  if s is null then
    perform public.require_user();
    raise exception 'not_found';
  end if;
  perform public.require_family_role(s, array['owner']);
  update public.family_invitations set revoked_at = now()
  where id = p_invitation and accepted_at is null and revoked_at is null;
  if not found then
    raise exception 'invalid_state';
  end if;
  perform public.family_log(s, 'invitation_revoked', jsonb_build_object('invitation', p_invitation));
end;
$$;

create function public.accept_family_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_user();
  inv public.family_invitations;
begin
  perform public.require_feature('family_spaces');
  perform public.touch_rate_limit('family_invite_accept', 20, 3600);
  select * into inv from public.family_invitations
  where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
  for update;
  -- One answer for unknown, used, revoked and expired tokens.
  if inv.id is null or inv.accepted_at is not null or inv.revoked_at is not null or inv.expires_at <= now() then
    raise exception 'invitation_invalid';
  end if;
  if exists (select 1 from public.family_members where space_id = inv.space_id and user_id = uid) then
    raise exception 'already_member';
  end if;
  insert into public.family_members (space_id, user_id, role) values (inv.space_id, uid, inv.role);
  update public.family_invitations set accepted_by = uid, accepted_at = now() where id = inv.id;
  perform public.family_log(inv.space_id, 'invitation_accepted', jsonb_build_object('invitation', inv.id, 'role', inv.role));
  return inv.space_id;
end;
$$;

create function public.set_family_member_role(p_space uuid, p_user uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  current_role_ text;
begin
  perform public.require_family_role(p_space, array['owner']);
  if p_role is null or p_role not in ('owner', 'editor', 'viewer') then
    raise exception 'invalid_role';
  end if;
  select role into current_role_ from public.family_members where space_id = p_space and user_id = p_user for update;
  if current_role_ is null then
    raise exception 'not_found';
  end if;
  if current_role_ = 'owner' and p_role <> 'owner'
     and (select count(*) from public.family_members where space_id = p_space and role = 'owner') <= 1 then
    raise exception 'last_owner';
  end if;
  update public.family_members set role = p_role where space_id = p_space and user_id = p_user;
  perform public.family_log(p_space, 'member_role_set', jsonb_build_object('member', p_user, 'role', p_role));
end;
$$;

-- An owner removes a member, or any member leaves.
create function public.remove_family_member(p_space uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_family_role(p_space, array['owner', 'editor', 'viewer']);
  target_role text;
begin
  if p_user <> uid and public.family_role(p_space) <> 'owner' then
    raise exception 'not_authorized';
  end if;
  select role into target_role from public.family_members where space_id = p_space and user_id = p_user for update;
  if target_role is null then
    raise exception 'not_found';
  end if;
  if target_role = 'owner'
     and (select count(*) from public.family_members where space_id = p_space and role = 'owner') <= 1 then
    raise exception 'last_owner';
  end if;
  delete from public.family_members where space_id = p_space and user_id = p_user;
  perform public.family_log(p_space, case when p_user = uid then 'member_left' else 'member_removed' end,
    jsonb_build_object('member', p_user));
end;
$$;

create function public.set_family_notify(p_space uuid, p_opt_in boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_family_role(p_space, array['owner', 'editor', 'viewer']);
begin
  update public.family_members set notify_opt_in = coalesce(p_opt_in, false) where space_id = p_space and user_id = uid;
end;
$$;

create function public.set_family_display_name(p_space uuid, p_name text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_family_role(p_space, array['owner', 'editor', 'viewer']);
begin
  update public.family_members set display_name = nullif(left(btrim(coalesce(p_name, '')), 80), '')
  where space_id = p_space and user_id = uid;
end;
$$;

-- ---------------------------------------------------------------------------
-- Persons, consent and relations
-- ---------------------------------------------------------------------------
create function public.save_family_person(p_space uuid, p_id uuid, p jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_family_role(p_space, array['owner', 'editor']);
  living boolean := coalesce((p ->> 'is_living')::boolean, false);
  consent text := nullif(btrim(coalesce(p ->> 'consent_note', '')), '');
  linked uuid;
  result uuid;
begin
  if jsonb_typeof(p) is distinct from 'object' or char_length(btrim(coalesce(p ->> 'full_name', ''))) not between 1 and 200 then
    raise exception 'name_required';
  end if;
  if living and (consent is null or coalesce((p ->> 'consent_given')::boolean, false) is not true) then
    raise exception 'consent_required';
  end if;
  if nullif(p ->> 'linked_slug', '') is not null then
    if living then
      raise exception 'invalid_payload';
    end if;
    select id into linked from public.profiles where slug = p ->> 'linked_slug' and status = 'published';
    if linked is null then
      raise exception 'target_not_found';
    end if;
  end if;

  if p_id is null then
    if (select count(*) from public.family_persons where space_id = p_space) >= 500 then
      raise exception 'too_many_persons';
    end if;
    insert into public.family_persons (space_id, full_name, is_living, created_by, star_x, star_y, star_z)
    values (p_space, btrim(p ->> 'full_name'), false, uid, 0, 0, 0)
    returning id into result;
  else
    select id into result from public.family_persons where id = p_id and space_id = p_space for update;
    if result is null then
      raise exception 'not_found';
    end if;
  end if;

  update public.family_persons set
    full_name = btrim(p ->> 'full_name'),
    birth_year = public.json_int(p, 'birth_year'),
    birth_month = public.json_int(p, 'birth_month'),
    birth_day = public.json_int(p, 'birth_day'),
    death_year = case when living then null else public.json_int(p, 'death_year') end,
    death_month = case when living then null else public.json_int(p, 'death_month') end,
    death_day = case when living then null else public.json_int(p, 'death_day') end,
    note = nullif(btrim(coalesce(p ->> 'note', '')), ''),
    is_living = living,
    consent_status = case when living then 'given' else 'not_required' end,
    consent_note = case when living then consent else null end,
    consent_recorded_by = case when living then coalesce(consent_recorded_by, uid) else null end,
    consent_at = case when living then coalesce(consent_at, now()) else null end,
    linked_profile_id = linked
  where id = result;

  perform public.family_log(p_space, case when p_id is null then 'person_added' else 'person_updated' end,
    jsonb_build_object('person', result, 'living', living));
  return result;
exception
  when check_violation then
    raise exception 'invalid_date';
  when invalid_text_representation then
    raise exception 'invalid_payload';
end;
$$;

-- Removes a person and everything attached to them. Returns storage keys to delete.
create function public.delete_family_person(p_person uuid, p_reason text default 'deleted')
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  s uuid;
  keys text[];
begin
  select space_id into s from public.family_persons where id = p_person;
  if s is null then
    perform public.require_user();
    raise exception 'not_found';
  end if;
  perform public.require_family_role(s, array['owner', 'editor']);
  select coalesce(array_agg(storage_key), '{}') into keys from public.family_media where person_id = p_person;
  delete from public.family_persons where id = p_person;
  perform public.family_log(s,
    case when p_reason = 'consent_withdrawn' then 'consent_withdrawn_person_removed' else 'person_deleted' end,
    jsonb_build_object('person', p_person, 'files', coalesce(array_length(keys, 1), 0)));
  return keys;
end;
$$;

-- Withdrawal of consent removes the living person's record completely.
create function public.withdraw_family_consent(p_person uuid)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.family_persons where id = p_person and is_living) then
    perform public.require_user();
    perform public.require_feature('family_spaces');
    raise exception 'not_found';
  end if;
  return public.delete_family_person(p_person, 'consent_withdrawn');
end;
$$;

create function public.save_family_relation(p_space uuid, p_from uuid, p_to uuid, p_type text, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_family_role(p_space, array['owner', 'editor']);
  new_id uuid;
begin
  if p_type is null or p_type not in ('parent', 'partner', 'sibling', 'other') or p_from is null or p_to is null or p_from = p_to then
    raise exception 'invalid_payload';
  end if;
  -- Both people must belong to this space: no links across families.
  if (select count(*) from public.family_persons where space_id = p_space and id in (p_from, p_to)) <> 2 then
    raise exception 'target_not_found';
  end if;
  if p_type = 'parent' and exists (
    select 1 from public.family_relations
    where space_id = p_space and type = 'parent' and from_person = p_to and to_person = p_from
  ) then
    raise exception 'relationship_exists';
  end if;
  insert into public.family_relations (space_id, from_person, to_person, type, note, created_by)
  values (p_space, p_from, p_to, p_type, nullif(btrim(coalesce(p_note, '')), ''), uid)
  returning id into new_id;
  perform public.family_log(p_space, 'relation_added', jsonb_build_object('relation', new_id, 'type', p_type));
  return new_id;
exception
  when unique_violation then
    raise exception 'relationship_exists';
end;
$$;

create function public.delete_family_relation(p_relation uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  s uuid;
begin
  select space_id into s from public.family_relations where id = p_relation;
  if s is null then
    perform public.require_user();
    raise exception 'not_found';
  end if;
  perform public.require_family_role(s, array['owner', 'editor']);
  delete from public.family_relations where id = p_relation;
  perform public.family_log(s, 'relation_deleted', jsonb_build_object('relation', p_relation));
end;
$$;

-- The family's own arrangement of its constellation: [{"id": uuid, "x": 0..1, "y": 0..1}, ...].
-- An empty array resets everyone to the automatic layout.
create function public.set_family_layout(p_space uuid, p_layout jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  item jsonb;
begin
  perform public.require_family_role(p_space, array['owner', 'editor']);
  if jsonb_typeof(p_layout) is distinct from 'array' or jsonb_array_length(p_layout) > 500 then
    raise exception 'invalid_payload';
  end if;
  if jsonb_array_length(p_layout) = 0 then
    update public.family_persons set layout_x = null, layout_y = null where space_id = p_space;
  end if;
  for item in select * from jsonb_array_elements(p_layout) loop
    update public.family_persons
    set layout_x = least(1, greatest(0, (item ->> 'x')::real)), layout_y = least(1, greatest(0, (item ->> 'y')::real))
    where id = (item ->> 'id')::uuid and space_id = p_space;
  end loop;
  perform public.family_log(p_space, 'layout_saved', jsonb_build_object('count', jsonb_array_length(p_layout)));
exception
  when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'invalid_payload';
end;
$$;

-- ---------------------------------------------------------------------------
-- Threads of Life: stories, letters, timeline events and media
-- ---------------------------------------------------------------------------
create function public.save_family_story(p_space uuid, p_id uuid, p jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_family_role(p_space, array['owner', 'editor']);
  result uuid;
  pid uuid;
begin
  perform public.require_feature('threads_of_life');
  if jsonb_typeof(p) is distinct from 'object'
     or coalesce(p ->> 'kind', '') not in ('story', 'letter', 'event')
     or char_length(btrim(coalesce(p ->> 'title', ''))) not between 1 and 200 then
    raise exception 'invalid_payload';
  end if;
  if char_length(coalesce(p ->> 'body', '')) > 20000 then
    raise exception 'payload_too_large';
  end if;
  if p_id is null then
    if (select count(*) from public.family_stories where space_id = p_space) >= 2000 then
      raise exception 'too_many_stories';
    end if;
    insert into public.family_stories (space_id, kind, title, created_by)
    values (p_space, p ->> 'kind', btrim(p ->> 'title'), uid) returning id into result;
  else
    select id into result from public.family_stories where id = p_id and space_id = p_space for update;
    if result is null then
      raise exception 'not_found';
    end if;
  end if;
  update public.family_stories set
    kind = p ->> 'kind',
    title = btrim(p ->> 'title'),
    body = nullif(btrim(coalesce(p ->> 'body', '')), ''),
    event_year = public.json_int(p, 'event_year'),
    event_month = public.json_int(p, 'event_month'),
    event_day = public.json_int(p, 'event_day'),
    updated_at = now()
  where id = result;

  delete from public.family_story_persons where story_id = result;
  if jsonb_typeof(p -> 'person_ids') = 'array' then
    for pid in select (value #>> '{}')::uuid from jsonb_array_elements(p -> 'person_ids') loop
      -- Only people of this space can be linked.
      insert into public.family_story_persons (story_id, person_id, space_id)
      select result, fp.id, p_space from public.family_persons fp where fp.id = pid and fp.space_id = p_space
      on conflict do nothing;
    end loop;
  end if;
  perform public.family_log(p_space, case when p_id is null then 'story_added' else 'story_updated' end,
    jsonb_build_object('story', result, 'kind', p ->> 'kind'));
  return result;
exception
  when check_violation then
    raise exception 'invalid_date';
  when invalid_text_representation then
    raise exception 'invalid_payload';
end;
$$;

create function public.delete_family_story(p_story uuid)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  s uuid;
  keys text[];
begin
  select space_id into s from public.family_stories where id = p_story;
  if s is null then
    perform public.require_user();
    raise exception 'not_found';
  end if;
  perform public.require_family_role(s, array['owner', 'editor']);
  select coalesce(array_agg(storage_key), '{}') into keys from public.family_media where story_id = p_story;
  delete from public.family_stories where id = p_story;
  perform public.family_log(s, 'story_deleted', jsonb_build_object('story', p_story));
  return keys;
end;
$$;

create function public.add_family_media(
  p_space uuid, p_key text, p_kind text, p_caption text, p_person uuid, p_story uuid, p_original boolean
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_family_role(p_space, array['owner', 'editor']);
  new_id uuid;
begin
  perform public.require_feature('threads_of_life');
  if p_original is not true then
    raise exception 'original_required';
  end if;
  if p_kind is null or p_kind not in ('image', 'audio')
     or coalesce(p_key, '') !~ ('^' || p_space::text || '/[0-9a-f-]{36}\.(webp|mp3|m4a|ogg|wav|webm)$') then
    raise exception 'invalid_payload';
  end if;
  if p_person is null and p_story is null then
    raise exception 'invalid_payload';
  end if;
  if p_person is not null and not exists (select 1 from public.family_persons where id = p_person and space_id = p_space) then
    raise exception 'target_not_found';
  end if;
  if p_story is not null and not exists (select 1 from public.family_stories where id = p_story and space_id = p_space) then
    raise exception 'target_not_found';
  end if;
  if (select count(*) from public.family_media where space_id = p_space) >= 2000 then
    raise exception 'too_many_files';
  end if;
  insert into public.family_media (space_id, person_id, story_id, storage_key, kind, caption, declared_original, created_by)
  values (p_space, p_person, p_story, p_key, p_kind, nullif(btrim(coalesce(p_caption, '')), ''), true, uid)
  returning id into new_id;
  perform public.family_log(p_space, 'media_added', jsonb_build_object('media', new_id, 'kind', p_kind));
  return new_id;
end;
$$;

create function public.delete_family_media(p_media uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  s uuid;
  k text;
begin
  select space_id, storage_key into s, k from public.family_media where id = p_media;
  if s is null then
    perform public.require_user();
    raise exception 'not_found';
  end if;
  perform public.require_family_role(s, array['owner', 'editor']);
  delete from public.family_media where id = p_media;
  perform public.family_log(s, 'media_deleted', jsonb_build_object('media', p_media));
  return k;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants: revoke the defaults, then hand back exactly what each role needs.
-- ---------------------------------------------------------------------------
revoke all on function
  public.feature_enabled(text), public.require_feature(text), public.set_feature_flag(text, boolean),
  public.family_persons_assign_star(), public.family_persons_guard_identity(),
  public.family_role(uuid), public.is_family_member(uuid), public.family_can_edit(uuid),
  public.require_family_role(uuid, text[]), public.family_log(uuid, text, jsonb),
  public.create_family_space(text), public.rename_family_space(uuid, text), public.delete_family_space(uuid),
  public.create_family_invitation(uuid, text, integer), public.revoke_family_invitation(uuid),
  public.accept_family_invitation(text), public.set_family_member_role(uuid, uuid, text),
  public.remove_family_member(uuid, uuid), public.set_family_notify(uuid, boolean),
  public.set_family_display_name(uuid, text),
  public.save_family_person(uuid, uuid, jsonb), public.delete_family_person(uuid, text),
  public.withdraw_family_consent(uuid), public.save_family_relation(uuid, uuid, uuid, text, text),
  public.delete_family_relation(uuid), public.set_family_layout(uuid, jsonb),
  public.save_family_story(uuid, uuid, jsonb), public.delete_family_story(uuid),
  public.add_family_media(uuid, text, text, text, uuid, uuid, boolean), public.delete_family_media(uuid)
from public, anon, authenticated;

grant execute on function public.feature_enabled(text) to anon, authenticated;

grant execute on function
  public.set_feature_flag(text, boolean),
  public.family_role(uuid), public.is_family_member(uuid), public.family_can_edit(uuid),
  public.create_family_space(text), public.rename_family_space(uuid, text), public.delete_family_space(uuid),
  public.create_family_invitation(uuid, text, integer), public.revoke_family_invitation(uuid),
  public.accept_family_invitation(text), public.set_family_member_role(uuid, uuid, text),
  public.remove_family_member(uuid, uuid), public.set_family_notify(uuid, boolean),
  public.set_family_display_name(uuid, text),
  public.save_family_person(uuid, uuid, jsonb), public.delete_family_person(uuid, text),
  public.withdraw_family_consent(uuid), public.save_family_relation(uuid, uuid, uuid, text, text),
  public.delete_family_relation(uuid), public.set_family_layout(uuid, jsonb),
  public.save_family_story(uuid, uuid, jsonb), public.delete_family_story(uuid),
  public.add_family_media(uuid, text, text, text, uuid, uuid, boolean), public.delete_family_media(uuid)
to authenticated;
