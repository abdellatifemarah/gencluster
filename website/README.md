# GENCLUSTER | Ukraine — Phase 1 website

Memorial and cultural heritage platform in Ukrainian (default) and English.
Next.js 16 (App Router, TypeScript, React 19) · Three.js hero · Supabase (PostgreSQL, Auth,
Storage).

**Status: Phase 1 codebase, deployed at https://gencluster.vercel.app with demo content.** See
[`HANDOFF_REPORT.md`](HANDOFF_REPORT.md) for what was verified, what was not, and what
blocks launch.

## Quick start (demo mode, no secrets)

```bash
npm install
npm run dev            # http://localhost:3000
```

Without Supabase credentials the site runs in **read-only demo mode**: a banner says so,
public pages read the bundled demo catalog, the hero animation works, and sign-in,
submission, account and moderation pages state that the backend is not connected. Nothing
is ever reported as saved or sent in this mode.

Requirements: Node.js 22+, npm 10+. End-to-end tests need Google Chrome installed.

## Commands

| Command                           | What it does                                                                               |
| --------------------------------- | ------------------------------------------------------------------------------------------ |
| `npm run dev`                     | Development server                                                                         |
| `npm run build` / `npm start`     | Production build / serve it                                                                |
| `npm run lint`                    | ESLint                                                                                     |
| `npm run typecheck`               | Generate route types, then `tsc --noEmit`                                                  |
| `npm run format` / `format:check` | Prettier                                                                                   |
| `npm test`                        | Unit tests + database tests (Vitest)                                                       |
| `npm run test:unit`               | Timeline, dates, validation, translations, uploads                                         |
| `npm run test:db`                 | Migrations, row level security and workflow on real PostgreSQL (PGlite)                    |
| `npm run test:e2e`                | Playwright against a production build in demo mode; also refreshes `docs/` evidence        |
| `npm run test:live`               | The real sign-in → submit → moderate → publish flow against a Supabase project (see below) |
| `npm run check`                   | lint → typecheck → tests → build → e2e                                                     |
| `npm run assets:build`            | Rebuild hero particle assets ([docs/HERO_ASSETS.md](docs/HERO_ASSETS.md))                  |
| `npm run seed:build`              | Regenerate `supabase/seed.sql` from `content/demo-catalog.json`                            |

## Project layout

```
content/demo-catalog.json      Single source of demo content (demo mode + seed.sql)
assets-src/portraits/          Source crops + portraits.json for the particle pipeline
public/hero/                   Built particle assets (generated; keep them in version control)
scripts/                       build-portraits.mjs, build-seed.mjs
supabase/migrations/           0001 schema · 0002 access (RLS) · 0003 workflow · 0004 storage
supabase/seed.sql              Generated demo heritage catalog
src/proxy.ts                   Locale redirect + session refresh
src/app/[lang]/                All pages, under /uk and /en
src/app/auth/callback/         Completes the emailed sign-in link
src/components/hero/           timeline.ts (pure), engine.ts (WebGL), Hero.tsx
src/i18n/                      uk.ts, en.ts dictionaries
src/lib/                       data access, actions, validation, dates, star, media
tests/unit · tests/db · tests/e2e
docs/                          Screenshots, recording, measured performance, asset pipeline
```

## Routes and locale strategy

Every page lives under `/uk/...` (default) or `/en/...`. A URL without a prefix redirects to
the visitor's last chosen language (cookie `gc_locale`), otherwise Ukrainian. The language
switch keeps the current page and query. Old `/ru/...` links land on the same page.

`/` home · `/heritage` · `/memorial` · `/memory` · `/people/[slug]` · `/submit` ·
`/sign-in` · `/account` · `/admin` · `/about` · `/privacy` · `/terms` · `/contact`

## Connecting Supabase

1. Create a Supabase project. In **Authentication → URL configuration** set the site URL
   and add `https://<your-domain>/auth/callback` as a redirect URL. Sign-in is by emailed
   one-time link (no passwords).
2. Run the migrations in order in the SQL editor (or `supabase db push` with the CLI):
   `0001_schema.sql` … `0006_english.sql`.
3. Optional demo catalog: run `supabase/seed.sql`. Skip it for a real launch, or delete the
   rows later with `delete from public.profiles where is_demo;`. The homepage hero always
   shows the five curated portraits from `content/demo-catalog.json`; without matching
   published profiles their names are plain text instead of links and the grid under the
   hero is empty, so publish real heritage profiles with the same slugs or edit the catalog.
4. Copy `.env.example` to `.env.local` and fill in the values:

   | Variable                        | Purpose                               |
   | ------------------------------- | ------------------------------------- |
   | `NEXT_PUBLIC_SUPABASE_URL`      | Project URL                           |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public anon key                       |
   | `NEXT_PUBLIC_SITE_URL`          | Public origin, used in sign-in emails |
   | `NEXT_PUBLIC_CONTACT_EMAIL`     | Address shown on the contact page     |

   There is **no service-role key** anywhere in this application.

5. Sign in once with your own email, then make yourself admin in the SQL editor:

   ```sql
   update public.user_profiles set role = 'admin'
   where id = (select id from auth.users where email = 'you@example.org');
   ```

   Admins promote moderators with `select public.set_user_role('<user uuid>', 'moderator');`.

### Live-backend test

`npm run test:live` builds the site against a real Supabase project and drives the whole
flow in a browser: sign-in through `/auth/callback`, a draft with a photo, submission,
moderator approval, public visibility, photo clearance and unpublishing. It needs
`LIVE_SUPABASE_URL`, `LIVE_SUPABASE_ANON_KEY` and `LIVE_SUPABASE_SERVICE_KEY`. The service
key is used **only by the test harness** to create throw-away `@example.test` users and to
delete its test data afterwards; the application never receives it. Do not run it against
a project with real visitors.

## How it works

### Data and security

- **Public reads** go through two database functions, `search_profiles` and `get_profile`.
  They run with the caller's rights, so row level security applies: only `published`
  profiles, `reviewed` translations, `approved` sources, media and relationships.
- **No table is writable** by `anon` or `authenticated`. Every change is a database
  function that checks the caller and writes an audit row: `save_draft`, `submit_submission`,
  `moderate_approve_profile`, `moderate_request_revision`, `set_profile_status`, …
  Server Actions are thin wrappers, so authorization lives in the database.
- Contributors see only their own submissions. Private evidence stays in the submission
  payload and moderator notes in a separate table; neither can reach a public page.
- Contributors can propose memorial pages only; heritage entries are editorial.
- Roles (`contributor`, `moderator`, `admin`) cannot be changed by the user.
- Uploads: checked by content, limited to 5 MB JPEG/PNG/WebP, re-encoded to WebP on the
  server (drops EXIF and GPS), stored in a private bucket. A moderator's approval
  re-encodes once more into the public bucket.
- Limits: 10 submissions per user per hour and 20 open drafts (database); sign-in link
  requests per IP and per address (in memory, single instance only).

### Dates

Dates are stored as year / month / day plus a precision (`unknown`, `year`, `month`,
`day`). Unknown parts stay unknown everywhere; nothing is guessed. Chronology is checked
only as far as both dates are known.

### Star DNA v1

Each profile gets symbolic coordinates once, at insert: SHA-256 of
`gencluster:star:v1:<uuid>:<attempt>`, three 32-bit chunks mapped to x, y, z in [-1, 1).
Only the immutable UUID is hashed. A collision retries with the next attempt number. A
trigger refuses any later change to the id or coordinates, so corrected names and dates
never move a star. Coordinates are not astronomy and imply no kinship.
`src/lib/star.ts` is the TypeScript twin; a test asserts both agree.

### Hero animation

Sphere → converge → portrait (hold) → disperse → sphere → next portrait, 12.5 s per cycle,
22 000 points (6 000 below 768 px). The page opens on the finished portrait, matching the
approved still. A selection always travels through the sphere; pause stops all motion;
hidden tabs and off-screen heroes stop rendering and never "catch up". With
`prefers-reduced-motion`, without WebGL, or on low-power devices the hero is a static
portrait with the same manual controls. Details: [docs/HERO_ASSETS.md](docs/HERO_ASSETS.md).

## Moderation procedure

1. Contributor signs in, fills in `/submit`, declares rights, submits.
2. Moderator opens `/admin`: reads the proposed content and the private explanation,
   adds internal notes, then approves, asks for changes (with a message), or rejects.
3. Approving a profile creates and publishes it; approving a correction applies the
   structured changes; approving a relationship publishes the link.
4. Uploaded photos stay private and pending until a moderator clears each one.
5. Any page can be unpublished, and any link revoked, at once. Duplicates can be flagged.
6. Every action is in the audit log at the bottom of `/admin`.

Takedown and correction requests arrive through the correction form on each profile or
the contact address.

## Backups and restore

Nothing is configured by this codebase. Before launch: enable Supabase daily backups
(point-in-time recovery if the plan allows), schedule an independent `pg_dump` to storage
you control, back up the storage buckets, and rehearse a restore into a scratch project.
Migrations in `supabase/migrations` rebuild an empty schema from zero.

## Deployment (not done)

Any Node host that runs Next.js (Vercel, a container, a VM): set the four environment
variables, `npm ci && npm run build && npm start`. Before going live also enable edge
rate limiting, add a Content-Security-Policy, configure Supabase Auth email templates and
rate limits, and complete the launch blockers in `HANDOFF_REPORT.md`.

## Asset and content provenance ledger

| Item                                                                      | Source                                                                           | Status                                                                                                                               |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Five hero / profile portraits (`public/hero/*.webp`, `*.bin`, thumbnails) | Cropped from the approved design render in the handoff (AI-assisted concept art) | **Demo only.** Not documentary photographs; rights and historical provenance not cleared. Must be replaced or cleared before launch. |
| Logo, waves, icons, orbit                                                 | Drawn as original vector / procedural graphics in this codebase                  | Original work                                                                                                                        |
| Fonts: Manrope, Cormorant Garamond                                        | npm `@fontsource*` packages, self-hosted                                         | SIL Open Font License                                                                                                                |
| Heritage biographies (uk)                                                 | Written for the demo from widely documented facts                                | Needs editorial fact-check                                                                                                           |
| Quotation on the homepage                                                 | Lesya Ukrainka, «Лісова пісня» (1911)                                            | Wording and attribution to be checked against a printed edition                                                                      |
| Source citations on demo profiles                                         | Encyclopedia article titles, no links                                            | To be verified and linked by an editor                                                                                               |
| Demo relationships (2)                                                    | Documented professional links between historical figures                         | Demo; editor to confirm                                                                                                              |
| Memorial profiles                                                         | None                                                                             | Intentionally empty                                                                                                                  |
| Reference videos and third-party screenshots in the handoff               | Not used anywhere in the site                                                    | —                                                                                                                                    |

## Known limitations

- The Supabase path was run end to end on a real project with `npm run test:live`, except
  for actual delivery of the sign-in email (the test signs in with a generated link).
- Hero portraits other than Lesya Ukrainka come from ~110 px thumbnails, so they are soft.
- Depth is a 2.5D approximation from one image.
- Moderators see the author's id, not their email; replies go through the moderator
  message shown in the contributor's account. No email notifications are sent.
- Search is substring matching on names; no fuzzy or full-text search yet.

## Phase 2 (branch `phase-2`)

Private family spaces, family constellation, Threads of Life and an optional 3D universe are
built behind database feature flags (`feature_flags`, all off by default). See
[HANDOFF_REPORT.md](HANDOFF_REPORT.md) and [docs/PHASE2_GOVERNANCE.md](docs/PHASE2_GOVERNANCE.md).

- Migrations: `0007_family.sql`, `0008_family_storage.sql`; rollbacks in `supabase/rollback/`.
- 3D universe tests: `npx playwright test -c playwright.universe.config.ts`.
- Family flow on a real project with the flags on: `npm run test:live` (skips itself when off).
- Demo mode can preview the 3D universe with `NEXT_PUBLIC_DEMO_FEATURES=universe_3d`.

## Phase 2 extension points

- `profiles.star_*` and `relationships` already give one stable star per person and
  approved links: the basis for GenConstellation and a 3D GenUniverse.
- `PublicRepository` (`src/lib/data/types.ts`) isolates read access; a private family
  space can add its own repository and policies without touching public pages.
- `submissions.kind` and the payload format extend to new submission types.
- `engine.ts` accepts any point cloud in the documented format, including true 3D scans.
- New locales: add a dictionary in `src/i18n`, a value to the `locale_code` enum and region names.
