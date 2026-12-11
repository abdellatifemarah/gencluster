-- Private bucket for family photographs and original audio. SUPABASE ONLY (skipped by the
-- local test harness, which has no `storage` schema).
-- Files are stored as "<space id>/<uuid>.<ext>"; only members of that space can read them
-- and only owners and editors can add or remove them. Platform moderators have no access.
-- Rollback: supabase/rollback/0008_family_storage_down.sql

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('family-media', 'family-media', false, 15728640,
  array['image/webp', 'audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/wav', 'audio/webm'])
on conflict (id) do nothing;

-- The first folder of the object name, as a space id (null when it is not a uuid).
create function public.family_space_of_key(p_name text)
returns uuid
language sql
immutable
as $$
  select case when split_part(p_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then split_part(p_name, '/', 1)::uuid end;
$$;
revoke all on function public.family_space_of_key(text) from public, anon;
grant execute on function public.family_space_of_key(text) to authenticated;

create policy "family members read family media" on storage.objects
  for select to authenticated
  using (bucket_id = 'family-media' and public.feature_enabled('threads_of_life')
    and public.is_family_member(public.family_space_of_key(name)));

-- Removing a file needs to see it. Editors keep that even while Threads of Life is switched
-- off, so that deleting a person, a story or a whole space never leaves files behind.
create policy "family editors see files they may remove" on storage.objects
  for select to authenticated
  using (bucket_id = 'family-media' and public.family_can_edit(public.family_space_of_key(name)));

create policy "family editors add family media" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'family-media' and public.feature_enabled('threads_of_life')
    and public.family_can_edit(public.family_space_of_key(name)));

create policy "family editors remove family media" on storage.objects
  for delete to authenticated
  using (bucket_id = 'family-media' and public.family_can_edit(public.family_space_of_key(name)));
