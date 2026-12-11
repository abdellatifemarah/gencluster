-- Rollback of 0008_family_storage.sql.
-- Supabase refuses to delete buckets or files through SQL, so the bucket is not removed here.
-- After this script, with the bucket closed to everyone but the service role, remove it through
-- the Storage API (dashboard: Storage > family-media > Empty bucket, then Delete bucket), or:
--   await admin.storage.emptyBucket("family-media"); await admin.storage.deleteBucket("family-media");
-- Re-applying 0008 afterwards works whether or not the bucket was removed.
drop policy if exists "family members read family media" on storage.objects;
drop policy if exists "family editors see files they may remove" on storage.objects;
drop policy if exists "family editors add family media" on storage.objects;
drop policy if exists "family editors remove family media" on storage.objects;
drop function if exists public.family_space_of_key(text);
