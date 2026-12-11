-- Supabase Storage buckets and policies. SUPABASE ONLY: the local test harness skips
-- this file because PGlite has no `storage` schema.
--
-- submission-uploads : private. Contributors write into a folder named after their user id;
--                      only they and moderators can read. Files are re-encoded (metadata
--                      stripped) by the server before they are stored here.
-- public-media       : public delivery. Only moderators can write, after clearing rights.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('submission-uploads', 'submission-uploads', false, 5242880, array['image/webp']),
  ('public-media', 'public-media', true, 5242880, array['image/webp'])
on conflict (id) do nothing;

create policy "contributors upload into own folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'submission-uploads' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "owner or moderator reads uploads" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'submission-uploads'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_moderator())
  );

create policy "owner deletes own uploads" on storage.objects
  for delete to authenticated
  using (bucket_id = 'submission-uploads' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "moderators publish media" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'public-media' and public.is_moderator());

create policy "moderators remove public media" on storage.objects
  for delete to authenticated
  using (bucket_id = 'public-media' and public.is_moderator());
