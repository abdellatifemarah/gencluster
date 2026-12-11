# Phase 2 governance

Status: built on branch `phase-2`, **not deployed to production**. Migrations `0007` and `0008`
are applied only to the development Supabase project. Every statement below describes the code
as written; where something is not implemented, it says so.

Sources: `supabase/migrations/0007_family.sql`, `supabase/migrations/0008_family_storage.sql`,
`supabase/rollback/`, `src/lib/features.ts`, `src/lib/family/actions.ts`,
`src/app/[lang]/family/`, `tests/db/family.test.ts`, `tests/live/family.spec.ts`.

## 1. What Phase 2 adds, and what it deliberately does not

Added:

- **Private family spaces.** A signed-in person creates a space, invites relatives, and records
  people, relations, stories and media that only members of that space can read.
- **Threads of life.** Stories, letters and events attached to a space and optionally to its
  people, with original photographs and audio.
- **Family constellation.** Each family person gets a fixed star; the family can arrange its own
  layout. A memory calendar is derived from the dates members entered.
- **3D universe.** A read-only three-dimensional view on the public memory page.
- **Feature flags** in the database, all off by default.

Family data lives in its own tables. It is never copied into the public `profiles` tables, and
no public page or public query reads it.

Deliberately not built:

- Health or genetic history. There are no fields for it.
- Automated relative discovery. Relations exist only where a member stated them; nothing is
  inferred from surnames, dates or places.
- Synthetic voices, facial animation or posthumous avatars.
- Time capsule. The `time_capsule` flag exists as a placeholder; there is no table, function or
  page behind it.
- Notifications. A member can tick an opt-in (`family_members.notify_opt_in`, default off), but
  **no code sends anything**. The calendar is shown on the page only.
- Platform staff access to family spaces. Moderators and admins have no read or write path.
- Ownership inheritance, data export, and account-deletion handling (see sections 7 and 8).

## 2. Feature flags

Stored in `public.feature_flags`. The database functions check the same table, so a feature that
is off is refused by the backend, not just hidden in the interface.

| Flag              | Gates                                                                                              | Default | Dev project | Production            |
| ----------------- | -------------------------------------------------------------------------------------------------- | ------- | ----------- | --------------------- |
| `family_spaces`   | Every family function and every family read policy (through `family_role`)                         | off     | on          | migration not applied |
| `threads_of_life` | Stories, story links, media rows, storage reads and uploads. The app also requires `family_spaces` | off     | on          | migration not applied |
| `universe_3d`     | The 3D view on the memory page                                                                     | off     | on          | migration not applied |
| `time_capsule`    | Nothing. Placeholder                                                                               | off     | off         | migration not applied |

- Only a platform admin can switch a flag (`set_feature_flag`); each change is written to the
  platform audit log as `feature_flag_set`.
- There is no admin screen for flags. They are switched by calling the function.
- If the flags table is missing or unreadable, the app treats every feature as off
  (`src/lib/features.ts`).
- Without a backend, only the 3D universe can be previewed, through
  `NEXT_PUBLIC_DEMO_FEATURES=universe_3d`.
- Turning `family_spaces` off hides all family data at once and blocks all writes. It deletes
  nothing.

## 3. Permissions

Roles belong to one space. A person can be an owner in one space and a viewer in another.

| Action                                                              | Owner | Editor | Viewer | Non-member, moderator, admin |
| ------------------------------------------------------------------- | ----- | ------ | ------ | ---------------------------- |
| Read space, members, people, relations                              | yes   | yes    | yes    | no                           |
| Read stories and media                                              | yes   | yes    | yes    | no                           |
| Add, edit, delete people, relations, stories, media; arrange layout | yes   | yes    | no     | no                           |
| Withdraw a living person's consent (deletes the record)             | yes   | yes    | no     | no                           |
| Create and revoke invitations; read the invitation list             | yes   | no     | no     | no                           |
| Change a member's role; remove another member                       | yes   | no     | no     | no                           |
| Leave the space; set own display name and notification opt-in       | yes*  | yes    | yes    | –                            |
| Rename or delete the space                                          | yes   | no     | no     | no                           |
| Read the space's activity log                                       | yes   | no     | no     | no                           |

\* The last owner cannot leave or be demoted (`last_owner`).

How it is enforced:

- No table can be written directly. All writes go through `SECURITY DEFINER` functions that call
  `require_family_role`. Non-members get `not_found`, so the existence of a space is not revealed.
- Reads are limited by row-level security to members of the space.
- The invitation token hash is excluded from the column grant; nobody can select it.
- An owner can promote another member to owner. There is no limit on the number of owners.
- Limits: 10 owned spaces per person, 20 open invitations per space, 500 people per space,
  2000 stories and 2000 media items per space.

## 4. Consent, withdrawal and deletion

**Living people.** A living person can be recorded only when the member confirms consent and
writes a consent note. Both the function and a table constraint enforce this. A living person
cannot have a death date and cannot be linked to a public memorial profile. The record stores who
recorded the consent and when.

What this is not: the platform does not verify the consent. It is a member's declaration. The
living person is not asked directly and needs no account.

**Withdrawal.** `withdraw_family_consent` deletes the living person's record, their relations,
their story links and their media rows. The app then removes the files. The activity log keeps
only the person's id and the action, no name. Only an owner or editor can do this; a living
person who is not a member has no way to withdraw by themselves and must ask a member. There is
no contact route to the platform for this, and platform staff could not act on it anyway.

**Deletion.**

- A person, story or media item: owner or editor. Deletes the rows and reports the storage keys.
- A space: owner only, and the app requires the space name to be typed. Deletes everything in
  the space; the activity log rows remain (ids and actions only).
- Deleting a space removes its files first and stops if that fails, then deletes the records
  (verified in `tests/live/family.spec.ts`).
- For a single person, story or media item the files are removed by the app after the database
  call. That step is best effort: if it fails, the rows are gone but the files stay in the
  bucket, with no retry and no cleanup job.
- Editors can always see and remove their own space's files, even while `threads_of_life` is
  off, so that deletion never leaves files behind. Reading through the app stays gated.
- A member who leaves or is removed loses access at once. What they added stays in the space.

**Media.** Every upload needs an explicit declaration that it is an original. Images are
re-encoded to WebP by the server, which drops EXIF and location data. Audio is **not**
re-encoded: the file is checked by type and leading bytes and stored as it is, with whatever
metadata it carries. Files are served through signed links valid for one hour.

## 5. Threat model

DB tests are in `tests/db/family.test.ts` and ran green (15 of 15) in PGlite. Storage policies
cannot run in PGlite; they are exercised only by the browser test `tests/live/family.spec.ts`
against the dev project, **whose latest run had not been confirmed when this was written**.

| Threat                                                 | Mitigation                                                                                                           | Covering test                                                                                                             | Residual risk                                                                                                                                                                                           |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Outsider reads a family's data                         | RLS by membership; `not_found` for non-members                                                                       | "is invisible and unreachable from outside the family, moderators and admins included"                                    | Database owner and service-role key bypass RLS, as in any Supabase project                                                                                                                              |
| Moderator or admin reads family data                   | No staff path exists in any policy or function                                                                       | same test                                                                                                                 | Same as above                                                                                                                                                                                           |
| Family data appears on public pages                    | Separate tables; public queries never join them                                                                      | "never leaks into any public read path"                                                                                   | A member can link a deceased person to a public profile; the link is private                                                                                                                            |
| Feature used while switched off                        | Flag checked in functions and policies                                                                               | "is off by default and closes every entry point, not just the interface"; "turning the flag off hides everything at once" | Storage delete policy does not check the flag (harmless: delete only)                                                                                                                                   |
| Non-admin switches a flag                              | `set_feature_flag` requires admin                                                                                    | "can be switched only by an admin"                                                                                        | None known                                                                                                                                                                                              |
| Invitation token guessed or stolen from the database   | 256-bit random token, only SHA-256 stored, hash not selectable, single use, expiry, 20 attempts per hour per account | "invites by single-use, expiring token; only the hash is stored and nobody can read it"                                   | See next row                                                                                                                                                                                            |
| Invitation link forwarded or leaked                    | Single use, 7-day expiry, owner can revoke, `no-referrer` on the join page                                           | partly, same test                                                                                                         | The token is in the URL, so it appears in browser history and host request logs. The invitation is not bound to a person: whoever opens it first while signed in joins. The owner must then remove them |
| Member raises their own role                           | Role changes are owner only                                                                                          | "only owners manage members, and the last owner cannot be removed or demoted"                                             | Any owner can remove any other owner except the last                                                                                                                                                    |
| Space left without an owner                            | `last_owner` guard in functions; trigger `family_members_keep_owner` when an owner's account is deleted              | "only owners manage members…" and "an owner's account is deleted"                                                         | Automatic heir may be a viewer; owner to confirm the rule                                                                                                                                               |
| Living person recorded without consent                 | Function check and table constraint                                                                                  | "records a living person only with consent, and keeps the star fixed"                                                     | Consent is declared, not verified                                                                                                                                                                       |
| Withdrawn person's data lingers                        | Record and dependants deleted; log keeps ids only                                                                    | "withdrawing consent removes the living person entirely; the log keeps no names"                                          | File removal is best effort; backups keep data until they expire                                                                                                                                        |
| Relations forged across families or made contradictory | Composite foreign keys to the same space; reverse-parent pairs rejected                                              | "stores relations as stated, never across families, never contradictory"                                                  | Longer cycles (A parent of B, B of C, C of A) are not checked                                                                                                                                           |
| Stories attached to another family's people            | Links limited to the space's own people                                                                              | "keeps stories separate from relations and limits them to the space's own people"                                         | None known                                                                                                                                                                                              |
| Layout call moves another family's stars               | Ids outside the space are ignored; star identity immutable by trigger                                                | "saves the family's own layout for its constellation"                                                                     | None known                                                                                                                                                                                              |
| Location data in photographs                           | Server re-encodes images                                                                                             | none for family uploads specifically                                                                                      | An editor can upload a WebP straight to the bucket with their own session and register it, skipping the re-encode and the 4 MB audio limit (bucket limit is 15 MB). Affects only their own family       |
| Malicious file upload                                  | Bucket allows only WebP and five audio types; keys must match `<space>/<uuid>.<ext>`; private bucket                 | live test only                                                                                                            | Audio content is not scanned or re-encoded                                                                                                                                                              |
| Removed member keeps access to files                   | RLS on storage; signed links expire                                                                                  | none                                                                                                                      | A link already issued works for up to one hour                                                                                                                                                          |
| Orphaned files after deletion                          | Functions return keys; app removes files                                                                             | "deleting a space removes its data and reports the files to delete" (database half only)                                  | No retry or sweep if removal fails; an editor can also delete a file directly and leave a row pointing at nothing                                                                                       |
| Migration damages Phase 1 data                         | Additive migration; rollback script                                                                                  | "applies, rolls back and applies again without touching Phase 1 data"                                                     | Rollback deletes all family data                                                                                                                                                                        |
| Abuse inside a family (harassment, unwanted content)   | Owner can remove members and content                                                                                 | none                                                                                                                      | No report route and no platform moderation of private spaces, by design. This needs an owner decision                                                                                                   |

## 6. Rights and consent ledger additions

Phase 2 records the following. None of it is visible outside the space.

| Record                      | Where                                                                                | Notes                                                                                                                                                                                                                                         |
| --------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Consent for a living person | `family_persons.consent_status`, `consent_note`, `consent_recorded_by`, `consent_at` | Deleted with the person on withdrawal; nothing but the log entry remains                                                                                                                                                                      |
| Original-work declaration   | `family_media.declared_original` (must be true), `created_by`                        | No licence type, no rights holder name, no source field                                                                                                                                                                                       |
| Who added what              | `created_by` on spaces, invitations, people, relations, stories, media               | Set to null if that account is deleted                                                                                                                                                                                                        |
| Activity log                | `family_audit`                                                                       | Ids and actions only (for example `space_created`, `invitation_accepted`, `member_removed`, `consent_withdrawn_person_removed`, `space_deleted`). Readable by owners. Survives space deletion, after which nobody can read it through the app |
| Flag changes                | Platform audit log, `feature_flag_set`                                               | Admin id, flag, value                                                                                                                                                                                                                         |

Not recorded: the wording of what a living person agreed to beyond the free-text note, proof of
consent, the terms version a member accepted, or a rights statement per story.

## 7. Backups, retention and rollback

**Backups.** Nothing in this repository configures backups. Family tables are covered by
whatever database backup the Supabase plan provides. Files in the `family-media` bucket are not
part of a database backup. No restore has been tested. A deleted or withdrawn record remains in
any backup taken before the deletion until that backup expires.

**Retention.** No retention rule is implemented:

- Family data is kept until a member deletes it.
- Expired, used and revoked invitations are never purged (they hold a hash, not the token).
- `family_audit` grows without limit and is never purged, including for deleted spaces.
- Orphaned files are never swept.

**Rollback.**

1. Switch the flags off. This is the fast, reversible stop and loses nothing.
2. To remove the schema: empty the `family-media` bucket through the Storage API, run
   `supabase/rollback/0008_family_storage_down.sql`, then `supabase/rollback/0007_family_down.sql`.
   This **deletes all family data**. Export first; note that no export tool exists.
3. The up, down, up cycle for `0007` is tested in PGlite. The `0008` rollback has not been run.

**When an owner's account is deleted.** The membership row disappears with the account, which
bypasses the `last_owner` guard. A database trigger (`family_members_keep_owner`) then keeps the
space usable: if no owner is left, the longest-standing editor becomes the owner, failing that
the longest-standing viewer, and the change is written to the activity log. If no member is left
at all, the space's records are deleted, since nobody could reach them again; its files stay in
the bucket and need a manual sweep. Tested in `tests/db/family.test.ts` ("an owner's account is
deleted"). The app has no account-deletion feature yet, so today this can only be triggered from
the Supabase dashboard or admin API.

## 8. Open owner decisions and launch blockers

Blockers before any flag is switched on in production:

1. **Legal review.** Privacy notice and terms must cover private family data, records about
   living people, and the lawful basis for holding them. The existing legal pages are drafts.
2. **Ownerless spaces.** Built: ownership passes to the longest-standing editor, then viewer.
   Confirm this rule or choose another (for example, delete the space after notice).
3. **Withdrawal route for non-members.** A living person recorded in a space needs a way to ask
   for removal that does not depend on the family's goodwill. Platform staff currently cannot see
   or delete family records.
4. **Direct uploads.** Close the path that lets an editor skip image re-encoding, or accept it
   in writing.
5. **File cleanup.** Add a retry or a sweep for files left after a failed removal.
6. **Backups.** Choose the backup plan, include the bucket, and test one restore.
7. **Storage policies.** Done on the dev project: `tests/live/family.spec.ts` passes, including
   a non-member being unable to read or upload a file and the public URL being closed. Repeat
   on production after the migrations are applied.
8. **Apply migrations to production** only after the above, with flags left off.

Decisions for the owner:

- Invitations: keep open links, or bind each one to an email address.
- Audio: re-encode to strip metadata, or accept files as uploaded.
- Retention periods for the activity log, dead invitations and deleted-space records.
- Whether members get a data export.
- Abuse inside a private space: accept no platform moderation, or add a report route and define
  what staff may then see.
- Whether editors, not only owners, should be able to delete people and withdraw consent.
- Signed link lifetime (one hour now).
- Notifications: build them, or remove the opt-in until they exist.
- Time capsule: approve policies and build it, or remove the flag.
- When to enable `universe_3d` publicly. It passes 9 browser tests in desktop Chrome; it has
  not been tried on real phones, Safari or with more than the 5 demo profiles.
