-- Rollback of 0007_family.sql. Deletes ALL family-space data. Export first if it matters.
-- Remove the files in the `family-media` bucket separately (see 0008 rollback).
drop table if exists public.family_audit, public.family_media, public.family_story_persons, public.family_stories,
  public.family_relations, public.family_persons, public.family_invitations, public.family_members,
  public.family_spaces cascade;
drop function if exists
  public.set_feature_flag(text, boolean),
  public.family_members_keep_owner(),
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
cascade;
drop function if exists public.require_feature(text), public.feature_enabled(text) cascade;
drop table if exists public.feature_flags cascade;
