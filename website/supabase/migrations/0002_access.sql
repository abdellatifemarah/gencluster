-- Row level security and grants.
-- Principle: the public reads only approved, published content; contributors read only
-- their own submissions; every write goes through a checked function in 0003.

create function public.current_role_name()
returns public.user_role
language sql
stable
security definer
set search_path = public
as $$
  select role from public.user_profiles where id = auth.uid();
$$;

create function public.is_moderator()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select role in ('moderator', 'admin') from public.user_profiles where id = auth.uid()),
    false
  );
$$;

create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select role = 'admin' from public.user_profiles where id = auth.uid()), false);
$$;

-- security definer so the published check itself is not filtered by profile policies.
create function public.profile_is_public(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = p_id and status = 'published');
$$;

alter table public.user_profiles enable row level security;
alter table public.profiles enable row level security;
alter table public.profile_translations enable row level security;
alter table public.sources enable row level security;
alter table public.media enable row level security;
alter table public.relationships enable row level security;
alter table public.submissions enable row level security;
alter table public.submission_notes enable row level security;
alter table public.audit_log enable row level security;
alter table public.rate_limits enable row level security;

-- Start from nothing, then grant read access table by table. No table gets insert,
-- update or delete for anon/authenticated: all writes are functions.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

grant usage on schema public to anon, authenticated;
grant select on public.profiles, public.profile_translations, public.sources, public.media,
  public.relationships to anon, authenticated;
grant select on public.user_profiles, public.submissions, public.submission_notes,
  public.audit_log to authenticated;

grant execute on function public.current_role_name(), public.is_moderator(), public.is_admin(),
  public.profile_is_public(uuid) to anon, authenticated;
grant execute on function public.star_coordinates(uuid, integer) to anon, authenticated;

create policy profiles_public_read on public.profiles
  for select using (status = 'published');
create policy profiles_moderator_read on public.profiles
  for select to authenticated using (public.is_moderator());

create policy translations_public_read on public.profile_translations
  for select using (reviewed and public.profile_is_public(profile_id));
create policy translations_moderator_read on public.profile_translations
  for select to authenticated using (public.is_moderator());

create policy sources_public_read on public.sources
  for select using (verification = 'approved' and public.profile_is_public(profile_id));
create policy sources_moderator_read on public.sources
  for select to authenticated using (public.is_moderator());

create policy media_public_read on public.media
  for select using (status = 'approved' and public.profile_is_public(profile_id));
create policy media_moderator_read on public.media
  for select to authenticated using (public.is_moderator());

-- A link is public only when it is approved and both people are published.
create policy relationships_public_read on public.relationships
  for select using (
    status = 'approved'
    and public.profile_is_public(from_id)
    and public.profile_is_public(to_id)
  );
create policy relationships_moderator_read on public.relationships
  for select to authenticated using (public.is_moderator());

create policy user_profiles_self_read on public.user_profiles
  for select to authenticated using (id = auth.uid() or public.is_moderator());

create policy submissions_author_read on public.submissions
  for select to authenticated using (author_id = auth.uid() or public.is_moderator());

create policy submission_notes_moderator_read on public.submission_notes
  for select to authenticated using (public.is_moderator());

create policy audit_log_moderator_read on public.audit_log
  for select to authenticated using (public.is_moderator());

-- rate_limits: no policies and no grants, so only definer functions can touch it.
