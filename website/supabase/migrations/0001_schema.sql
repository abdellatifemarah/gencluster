-- GENCLUSTER | Ukraine — Phase 1 schema.
-- Runs on Supabase (PostgreSQL 15+). Only core functions are used (gen_random_uuid, sha256),
-- so no extensions are required. The test harness runs this same file on PGlite after a
-- small prelude that stands in for Supabase's `auth` schema and roles.

create type public.profile_category as enum ('heritage', 'memorial');
create type public.publication_status as enum ('draft', 'published', 'unpublished');
create type public.date_precision as enum ('unknown', 'year', 'month', 'day');
create type public.submission_kind as enum ('profile', 'correction', 'relationship');
create type public.submission_status as enum ('draft', 'submitted', 'needs_revision', 'approved', 'rejected');
create type public.relationship_type as enum ('family', 'friend', 'partner', 'colleague', 'other');
create type public.review_status as enum ('pending', 'approved', 'rejected');
create type public.user_role as enum ('contributor', 'moderator', 'admin');
create type public.locale_code as enum ('uk', 'ru');

-- ---------------------------------------------------------------------------
-- Users and roles. The role is never writable by the user (see 0002/0003).
-- ---------------------------------------------------------------------------
create table public.user_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.user_role not null default 'contributor',
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Profiles: one row per person, one star per row.
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) between 2 and 120),
  category public.profile_category not null,
  name_original text not null check (length(btrim(name_original)) between 1 and 200),

  -- Partial dates: precision says how much is known; nothing is ever guessed.
  birth_precision public.date_precision not null default 'unknown',
  birth_year integer check (birth_year between 1 and 2200),
  birth_month integer check (birth_month between 1 and 12),
  birth_day integer check (birth_day between 1 and 31),
  death_precision public.date_precision not null default 'unknown',
  death_year integer check (death_year between 1 and 2200),
  death_month integer check (death_month between 1 and 12),
  death_day integer check (death_day between 1 and 31),

  region_code text check (region_code is null or region_code ~ '^UA-[0-9]{2}$'),
  is_demo boolean not null default false,
  status public.publication_status not null default 'draft',
  duplicate_of uuid references public.profiles (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  published_at timestamptz,
  published_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- Star DNA v1: symbolic coordinates in [-1, 1), set once by trigger, never recomputed.
  star_version smallint not null default 1,
  star_x double precision not null,
  star_y double precision not null,
  star_z double precision not null,

  constraint profiles_star_unique unique (star_x, star_y, star_z),
  constraint profiles_not_own_duplicate check (duplicate_of is null or duplicate_of <> id),
  constraint profiles_birth_shape check (
    (birth_precision = 'unknown' and birth_year is null and birth_month is null and birth_day is null)
    or (birth_precision = 'year' and birth_year is not null and birth_month is null and birth_day is null)
    or (birth_precision = 'month' and birth_year is not null and birth_month is not null and birth_day is null)
    or (birth_precision = 'day' and birth_year is not null and birth_month is not null and birth_day is not null)
  ),
  constraint profiles_death_shape check (
    (death_precision = 'unknown' and death_year is null and death_month is null and death_day is null)
    or (death_precision = 'year' and death_year is not null and death_month is null and death_day is null)
    or (death_precision = 'month' and death_year is not null and death_month is not null and death_day is null)
    or (death_precision = 'day' and death_year is not null and death_month is not null and death_day is not null)
  ),
  -- Chronology is only checked as far as both dates are actually known.
  constraint profiles_chronology check (
    birth_year is null or death_year is null
    or death_year > birth_year
    or (death_year = birth_year and (
      birth_month is null or death_month is null
      or death_month > birth_month
      or (death_month = birth_month and (birth_day is null or death_day is null or death_day >= birth_day))
    ))
  )
);

create index profiles_public_idx on public.profiles (category, status);
create index profiles_region_idx on public.profiles (region_code) where status = 'published';

create table public.profile_translations (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  locale public.locale_code not null,
  display_name text not null check (length(btrim(display_name)) between 1 and 200),
  summary text check (summary is null or length(summary) <= 500),
  biography text check (biography is null or length(biography) <= 20000),
  city_label text check (city_label is null or length(city_label) <= 200),
  reviewed boolean not null default false,
  reviewed_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (profile_id, locale)
);

-- Public citations only. Private evidence stays inside the submission payload.
create table public.sources (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  citation_title text not null check (length(btrim(citation_title)) between 1 and 500),
  url text check (url is null or (url ~ '^https?://[^[:space:]]+$' and length(url) <= 2000)),
  source_type text not null default 'publication'
    check (source_type in ('publication', 'archive', 'official', 'family', 'media', 'other')),
  verification public.review_status not null default 'pending',
  reviewed_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index sources_profile_idx on public.sources (profile_id);

create table public.media (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  -- Either a path in the public delivery bucket or, for bundled demo art, a site path starting with '/'.
  storage_key text not null check (length(storage_key) between 1 and 500),
  kind text not null default 'image' check (kind in ('image')),
  alt_uk text not null check (length(btrim(alt_uk)) between 1 and 500),
  alt_ru text check (alt_ru is null or length(alt_ru) <= 500),
  rights_statement text not null check (length(btrim(rights_statement)) between 1 and 1000),
  provenance text check (provenance is null or length(provenance) <= 1000),
  consent_scope text not null default 'public_memorial'
    check (consent_scope in ('public_memorial', 'public_heritage', 'demo_only')),
  is_artistic boolean not null default false,
  status public.review_status not null default 'pending',
  reviewed_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index media_profile_idx on public.media (profile_id);

-- Human-verified links only. Phase 1 treats every type as symmetric, so each pair/type
-- exists once regardless of direction.
create table public.relationships (
  id uuid primary key default gen_random_uuid(),
  from_id uuid not null references public.profiles (id) on delete cascade,
  to_id uuid not null references public.profiles (id) on delete cascade,
  type public.relationship_type not null,
  status public.review_status not null default 'pending',
  submitted_by uuid references auth.users (id) on delete set null,
  reviewed_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint relationships_no_self check (from_id <> to_id)
);
create unique index relationships_pair_unique
  on public.relationships (least(from_id, to_id), greatest(from_id, to_id), type);

-- Contributor work. Drafts and evidence live here until a moderator acts.
create table public.submissions (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users (id) on delete cascade,
  kind public.submission_kind not null,
  target_profile_id uuid references public.profiles (id) on delete set null,
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  rights_declared boolean not null default false,
  status public.submission_status not null default 'draft',
  -- Shown to the author when a revision is requested or the submission is rejected.
  moderator_message text check (moderator_message is null or length(moderator_message) <= 2000),
  result_profile_id uuid references public.profiles (id) on delete set null,
  decided_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_at timestamptz,
  decided_at timestamptz,
  constraint submissions_target_required check (kind = 'profile' or target_profile_id is not null)
);
create index submissions_author_idx on public.submissions (author_id, updated_at desc);
create index submissions_queue_idx on public.submissions (status, submitted_at);

-- Moderator-only notes, kept in their own table so row security can hide them from authors.
create table public.submission_notes (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions (id) on delete cascade,
  author_id uuid references auth.users (id) on delete set null,
  note text not null check (length(btrim(note)) between 1 and 4000),
  created_at timestamptz not null default now()
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_created_idx on public.audit_log (created_at desc);

create table public.rate_limits (
  actor_id uuid not null,
  bucket text not null,
  window_start timestamptz not null,
  hits integer not null default 1,
  primary key (actor_id, bucket, window_start)
);

-- ---------------------------------------------------------------------------
-- Star DNA v1
-- ---------------------------------------------------------------------------
-- SHA-256 of 'gencluster:star:v1:<uuid>:<attempt>'; three independent 32-bit chunks
-- become x, y, z in [-1, 1). Only the immutable UUID is hashed, never private details.
create function public.star_coordinates(p_id uuid, p_attempt integer default 0)
returns double precision[]
language sql
immutable
as $$
  with h as (
    select sha256(convert_to('gencluster:star:v1:' || p_id::text || ':' || p_attempt::text, 'UTF8')) as d
  )
  select array[
    ((get_byte(d, 0)::bigint << 24) | (get_byte(d, 1) << 16) | (get_byte(d, 2) << 8) | get_byte(d, 3))::double precision / 2147483648.0 - 1.0,
    ((get_byte(d, 4)::bigint << 24) | (get_byte(d, 5) << 16) | (get_byte(d, 6) << 8) | get_byte(d, 7))::double precision / 2147483648.0 - 1.0,
    ((get_byte(d, 8)::bigint << 24) | (get_byte(d, 9) << 16) | (get_byte(d, 10) << 8) | get_byte(d, 11))::double precision / 2147483648.0 - 1.0
  ]
  from h;
$$;

create function public.profiles_assign_star()
returns trigger
language plpgsql
as $$
declare
  c double precision[];
  attempt integer := 0;
begin
  loop
    c := public.star_coordinates(new.id, attempt);
    exit when not exists (
      select 1 from public.profiles p
      where p.star_x = c[1] and p.star_y = c[2] and p.star_z = c[3]
    );
    attempt := attempt + 1;
    if attempt > 32 then
      raise exception 'star_collision_unresolved';
    end if;
  end loop;
  new.star_version := 1;
  new.star_x := c[1];
  new.star_y := c[2];
  new.star_z := c[3];
  return new;
end;
$$;

create trigger profiles_assign_star
  before insert on public.profiles
  for each row execute function public.profiles_assign_star();

-- A star never moves: corrected names or dates must not relocate it.
create function public.profiles_guard_identity()
returns trigger
language plpgsql
as $$
begin
  if new.id is distinct from old.id
     or new.star_x is distinct from old.star_x
     or new.star_y is distinct from old.star_y
     or new.star_z is distinct from old.star_z
     or new.star_version is distinct from old.star_version then
    raise exception 'profile_identity_is_immutable';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_guard_identity
  before update on public.profiles
  for each row execute function public.profiles_guard_identity();

-- Every new auth user gets a contributor row; the role can only change through set_user_role().
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.user_profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
