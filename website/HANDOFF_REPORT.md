# Phase 1 handoff report

Built 2026-12-12 from `GENCLUSTER_Developer_Handoff`. The source is on GitHub and the site is deployed at https://gencluster.vercel.app. This is a runnable Phase 1 codebase.
**It is deployed with demo content and is not launch-ready**: sign-in email uses Supabase's test sender,
and the content and artwork are demo material.

## Results of the checks that were run

All on one machine: Linux, Node 22.22, Google Chrome 146 (headless), Intel UHD Graphics.

| Check            | Command                                                         | Result                                                                                                                                                                                                                                                                                                                                                         |
| ---------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint             | `npm run lint`                                                  | Pass, 0 problems                                                                                                                                                                                                                                                                                                                                               |
| Types            | `npm run typecheck`                                             | Pass                                                                                                                                                                                                                                                                                                                                                           |
| Unit tests       | `npm run test:unit`                                             | 30 / 30 pass                                                                                                                                                                                                                                                                                                                                                   |
| Database tests   | `npm run test:db`                                               | 22 / 22 pass (PGlite, PostgreSQL 19 engine)                                                                                                                                                                                                                                                                                                                    |
| Production build | `npm run build`                                                 | Pass                                                                                                                                                                                                                                                                                                                                                           |
| Browser tests    | `npm run test:e2e`                                              | Chrome: all pass (site, evidence, accessibility); Firefox 162: 26 / 26 site tests pass                                                                                                                                                                                                                                                                         |
| Accessibility    | part of e2e (axe-core, WCAG 2.1 A/AA incl. contrast)            | 0 violations on 10 pages                                                                                                                                                                                                                                                                                                                                       |
| Deployed site    | `LIVE_BASE_URL=https://gencluster.vercel.app npm run test:live` | 1 / 1 pass: the full flow on the deployed site                                                                                                                                                                                                                                                                                                                 |
| Live backend     | `npm run test:live`                                             | 1 / 1 pass on a real Supabase project (PostgreSQL 17): all four migrations applied with `supabase db push`; sign-in, photo upload (private, re-encoded, EXIF removed), draft, submit, moderator approval, publication, photo clearance, unpublish, audit trail. One earlier run failed once at the moderator sign-in and did not reproduce in three later runs |
| Dependency audit | `npm audit --omit=dev`                                          | 0 vulnerabilities                                                                                                                                                                                                                                                                                                                                              |
| Clean install    | `rm -rf node_modules .next && npm ci && npm run check`          | Pass (exact versions pinned in `package.json`)                                                                                                                                                                                                                                                                                                                 |
| Frame rate       | part of e2e → `docs/performance.json`                           | 60.1 fps average at 1536×864 with 22 000 points; 60.1 fps in a 390×844 viewport with 6 000 points                                                                                                                                                                                                                                                              |

Evidence in `docs/`: screenshots at 1536×864 (portrait, sphere, converging), 1440×900,
768×1024, 390×844 and inner pages (the 1536×864 and 390 px ones were reviewed by eye,
the rest only spot-checked); `recordings/hero-cycle-and-selection.webm` (one full
cycle, then a manual selection); `performance.json`.

## Performance (3D universe)

Measured with synthetic test points created inside the test only (`tests/e2e/universe-perf.spec.ts`,
results in `docs/performance-phase2.json`), Chrome on Intel UHD integrated graphics: 5,000, 20,000
and 50,000 stars at 1536×864 and 390×844 all held 58 to 60 frames per second, zoomed out
(clusters) and zoomed in (individual stars). Not measured on real phones.

The `0008` storage migration was rolled back and re-applied from the files on the development
project. Supabase does not allow removing a bucket through SQL, so the rollback closes the
bucket and the bucket itself is removed through the Storage API (noted in the script).

## Not run or not verified

- **Sign-in email.** Supabase accepted a real sign-in email for delivery to the owner's
  address, but its arrival and the emailed link were not checked by the build. Supabase's
  built-in sender is rate-limited and for testing only; no custom SMTP is set up.
- **Corrections and relationship submissions** were tested at database level only, not
  through the browser on the live project.
- **Real devices and Safari.** No phone, tablet or Safari was tested (Firefox was). The
  "390 px" frame rate is a small window on desktop hardware, not a phone measurement.
- **Screen readers.** Automated WCAG checks pass; no screen reader was used.
- **Visual comparison** with the approved screenshot was done by eye, not pixel-diffed.

## Acceptance checklist

| Item                                                                                                                                                     | Status                                                                                                                                                                                                                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clean install, typecheck, lint, build, unit and integration tests; commands in README                                                                    | Done                                                                                                                                                                                                                                                       |
| Homepage matches the flat reference; screenshots at 1536×864 and 390×844; links work                                                                     | Done, with the differences listed below                                                                                                                                                                                                                    |
| Particles transform sphere → face → sphere; ≥ 2 portraits; stable UI; recording                                                                          | Done (5 portraits)                                                                                                                                                                                                                                         |
| Previous / next, pause, no jump between faces, static fallback, reduced motion, no audio, resize / visibility                                            | Done; tab-hidden behaviour not browser-tested                                                                                                                                                                                                              |
| Languages                                                                                                                                                | Changed at the owner's request: Ukrainian (default) and English with a UA / EN switch; Russian removed, old `/ru` links redirect. English text was written by the build and not reviewed by an editor; the English hero quotation is a working translation |
| Heritage and memorial separate; search / filter; profile route; private data unreachable from the API                                                    | Done in demo mode and at database level                                                                                                                                                                                                                    |
| Contributor auth, draft / submission / correction against a real backend; admin moderation with distinct roles; unauthorized access and uploads rejected | Done for new memorial pages on a live Supabase project (`npm run test:live`); corrections and relationships at database level only; real email delivery not exercised                                                                                      |
| Approved links only in constellations; unknown dates preserved; stable star coordinates                                                                  | Done                                                                                                                                                                                                                                                       |
| No invented victims, fake statistics, unsupported quotations or unlicensed assets in production; demo labelled; clearance recorded                       | Demo labelled and ledger written. **Clearance itself is outstanding**                                                                                                                                                                                      |
| Responsive at 390 / 768 / 1440 / 1536, no horizontal scroll, keyboard and contrast, performance on named devices                                         | Done except contrast measurement and real devices                                                                                                                                                                                                          |
| Migrations, env template, setup, deployment and backup instructions, rights ledger, limitations; no secrets                                              | Done; deployment and backups are instructions only                                                                                                                                                                                                         |

## Differences from the approved screenshot

- A demo-mode banner (33 px) sits above the header, so the composition is scaled to about
  96 % at exactly 1536×864. It disappears once Supabase is configured.
- Card subtitle «про мільйони людей» replaced with «про людей, яких забрала війна»: the
  "millions" figure has no verified source.
- The quotation now carries its attribution («Лісова пісня», 1911).
- A small pause / play button was added beside the pager (required by the motion contract).
- The active thumbnail is marked by a gold ring rather than by growing, so thumbnail
  geometry never moves.
- Waves, background and logo are redrawn procedurally; they follow the reference in
  placement and colour but are simpler than the rendered silk.
- The particle portrait is less detailed than the reference render. The four portraits
  other than Lesya Ukrainka are built from ~110 px thumbnails: recognisable but soft.
- Typeface is Manrope (the reference font is unidentified).

## Decisions the owner still has to make

1. Which real portraits to use, and who clears rights and provenance for each.
2. Approve or replace the homepage quotation and the "symbol of an unbroken spirit" line.
3. Who fact-checks the heritage biographies and sources.
4. Moderation policy: who may be a moderator, what evidence is enough, response times,
   whether contributors get email notifications.
5. Whether the demo heritage catalog stays at launch (relabelled after review) or is removed.
6. Legal: privacy policy, terms, retention, deletion and takedown process (pages are drafts).
7. Contact address for corrections and takedowns.
8. Hosting, domain, and who holds the Supabase and DNS credentials.
9. Whether the page should open on the finished portrait (current) or on the sphere.

## Launch blockers

1. Configure production sign-in email (custom SMTP, templates, site URL and redirect
   URLs for the real domain) and receive a real sign-in link end to end.
2. Replace or clear every demo portrait. They are concept art and must not be published
   as documentary photographs.
3. Editorial check of biographies, the quotation
   and source citations.
4. Legal review of privacy, terms and the consent wording on the submission form.
5. Security review before public traffic: edge rate limiting, Content-Security-Policy,
   Supabase Auth rate limits and email templates, a penetration test of the write paths.
6. Backups configured and a restore rehearsed.
7. Tests on real phones and in Safari; a screen-reader pass.

## What was deliberately not built

Phase 2: family spaces, living-person profiles, private constellations, Threads of Life,
audio, calendars, time capsules, a 3D universe, genealogy research, payments. No email is
sent by the application itself (Supabase sends the sign-in link once configured).

---

# Phase 2

**Update, 12 December 2026 (later the same day):** at the owner's request Phase 2 was merged to `main`,
migrations `0007` and `0008` were applied to production, the site was deployed and the flags
`family_spaces`, `threads_of_life` and `universe_3d` were switched on (`time_capsule` stays off).
The family, moderation and registration flows passed against https://gencluster.vercel.app.
Privacy policy and terms were rewritten as full texts; they were not reviewed by a lawyer.
The paragraphs below describe the state before that release.

Everything below lives on the `phase-2` branch. The public site and the production database are
unchanged: migrations `0007` and `0008` were applied only to a separate development project
(`gencluster-dev`), and every Phase 2 feature is behind a database-side flag that defaults to off.
Details, permissions matrix and threat model: [docs/PHASE2_GOVERNANCE.md](docs/PHASE2_GOVERNANCE.md).

## Built

| Item                 | What exists                                                                                                                                                               | Flag              |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| Private family space | Invite-only spaces with owner / editor / viewer roles, single-use expiring invitation links (hash stored, no email sent), member list, activity log, rename, delete       | `family_spaces`   |
| Living people        | Recorded only with a consent declaration and note; withdrawal deletes the record; never linkable to a public page                                                         | `family_spaces`   |
| Family constellation | One fixed star per person, ties entered by members only, automatic layout from those ties, drag or arrow keys to arrange and save, optional 3D view, text list equivalent | `family_spaces`   |
| Threads of Life      | Stories, letters and dated events about chosen people, original photos and audio (declaration required), timeline, memory calendar                                        | `threads_of_life` |
| 3D universe          | Optional "Map / 3D" switch on the memory page, clustering and level of detail, keyboard control, falls back to the map without WebGL or with reduced motion               | `universe_3d`     |
| Governance           | Row-level security on every family table and on the file bucket, rollback scripts, audit log without names                                                                | n/a               |

Not built on purpose: time capsule (flag exists, nothing behind it), reminders or any outgoing
email, synthetic voices or avatars, health or genetic data, automatic discovery of relatives,
any public search of family data.

## Checks run (12 December 2026)

- `npm run check`: lint, typecheck, 84 unit and database tests, production build, 74 browser tests
  (Chrome and Firefox, demo mode): all passed. Phase 1 tests are included and unchanged.
- `tests/db/family.test.ts`: 16 tests (flags, roles, invitations, consent, isolation between
  families and from moderators, no leak into public search, ownership inheritance, rollback).
- `playwright.universe.config.ts`: 9 browser tests of the 3D universe, passed in Chrome.
- Live, against the development Supabase project with flags on: the full family flow in a real
  browser (`tests/live/family.spec.ts`, includes accessibility scan in both languages, outsider
  and anonymous access attempts on pages, tables, functions and files) and the Phase 1 moderation
  flow: both passed.

## Not run or not verified

- Nothing from Phase 2 has run against production.
- Real phones, Safari, screen readers.
- Real audio recordings in formats other than WAV (a generated WAV was uploaded and played back live).

## Bugs found by the tests and fixed

- Deleting a space left its files in storage (the owner lost the right to remove them once the
  space was gone). Files are now removed first.
- A space lost its only owner when that account was deleted. Ownership now passes on.

## Before switching anything on in production

Owner decisions and blockers are listed in section 8 of the governance document. The main ones:
legal review for private data about living people, a withdrawal route for people who are not
members, backups that include the file bucket, and the policies a time capsule would need.
To enable later: apply `0007` and `0008`, deploy the branch, then as an admin run
`select public.set_feature_flag('family_spaces', true);` (and the other keys as approved).
