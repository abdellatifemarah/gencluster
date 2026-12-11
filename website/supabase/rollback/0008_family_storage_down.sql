-- Rollback of 0008_family_storage.sql. Empty the bucket first (Storage API), then:
drop policy if exists "family members read family media" on storage.objects;
drop policy if exists "family editors see files they may remove" on storage.objects;
drop policy if exists "family editors add family media" on storage.objects;
drop policy if exists "family editors remove family media" on storage.objects;
drop function if exists public.family_space_of_key(text);
delete from storage.buckets where id = 'family-media';
