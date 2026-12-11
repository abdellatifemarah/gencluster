# Phase 1 handoff report

Built 2026-12-12 from `GENCLUSTER_Developer_Handoff`. The source is published on GitHub; the site itself is not deployed anywhere. This is a runnable Phase 1 codebase.
**It is not deployed and not production-ready**: sign-in email delivery is untested,
and the content and artwork are demo material.

## Results of the checks that were run

All on one machine: Linux, Node 22.22, Google Chrome 146 (headless), Intel UHD Graphics.

| Check | Command | Result |
| --- | --- | --- |
| Lint | `npm run lint` | Pass, 0 problems |
| Types | `npm run typecheck` | Pass |
| Unit tests | `npm run test:unit` | 30 / 30 pass |
| Database tests | `npm run test:db` | 22 / 22 pass (PGlite, PostgreSQL 19 engine) |
| Production build | `npm run build` | Pass |
| Browser tests | `npm run test:e2e` | 29 / 29 pass (demo mode) |
| Live backend | `npm run test:live` | 1 / 1 pass on a real Supabase project (PostgreSQL 17): all four migrations applied with `supabase db push`; sign-in, photo upload (private, re-encoded, EXIF removed), draft, submit, moderator approval, publication, photo clearance, unpublish, audit trail. One earlier run failed once at the moderator sign-in and did not reproduce in three later runs |
| Dependency audit | `npm audit --omit=dev` | 0 vulnerabilities |
| Clean install | `rm -rf node_modules .next && npm ci && npm run check` | Pass (exact versions pinned in `package.json`) |
| Frame rate | part of e2e → `docs/performance.json` | 60.1 fps average at 1536×864 with 22 000 points; 60.1 fps in a 390×844 viewport with 6 000 points |

Evidence in `docs/`: screenshots at 1536×864 (uk, ru, sphere, converging), 1440×900,
768×1024, 390×844 and inner pages (the 1536×864 and 390 px ones were reviewed by eye,
the rest only spot-checked); `recordings/hero-cycle-and-selection.webm` (one full
cycle, then a manual selection); `performance.json`.

## Not run or not verified

- **Sign-in email delivery.** The live test signs in with a link generated through the
  Supabase admin API and the site's own `/auth/callback`. Requesting a link from the
  sign-in form and receiving the real email was not exercised, and no custom SMTP is set
  up (Supabase's built-in sender is rate-limited and only for testing).
- **Corrections and relationship submissions** were tested at database level only, not
  through the browser on the live project.
- **Real devices and other browsers.** No phone, tablet, Firefox or Safari was tested. The
  "390 px" frame rate is a small window on desktop hardware, not a phone measurement.
- **Accessibility audit.** Keyboard order, focus, labels and reduced motion are tested
  automatically. Colour contrast was not measured with a tool and no screen reader was used.
- **Pause when the tab is hidden**: implemented and the no-catch-up rule is unit-tested;
  not exercised in a browser test.
- **Visual comparison** with the approved screenshot was done by eye, not pixel-diffed.

## Acceptance checklist

| Item | Status |
| --- | --- |
| Clean install, typecheck, lint, build, unit and integration tests; commands in README | Done |
| Homepage matches the flat reference; screenshots at 1536×864 and 390×844; links work | Done, with the differences listed below |
| Particles transform sphere → face → sphere; ≥ 2 portraits; stable UI; recording | Done (5 portraits) |
| Previous / next, pause, no jump between faces, static fallback, reduced motion, no audio, resize / visibility | Done; tab-hidden behaviour not browser-tested |
| UA / RU switch persists and translates UI, errors and empty states; `lang`; keyboard | Done; Russian text not independently reviewed |
| Heritage and memorial separate; search / filter; profile route; private data unreachable from the API | Done in demo mode and at database level |
| Contributor auth, draft / submission / correction against a real backend; admin moderation with distinct roles; unauthorized access and uploads rejected | Done for new memorial pages on a live Supabase project (`npm run test:live`); corrections and relationships at database level only; real email delivery not exercised |
| Approved links only in constellations; unknown dates preserved; stable star coordinates | Done |
| No invented victims, fake statistics, unsupported quotations or unlicensed assets in production; demo labelled; clearance recorded | Demo labelled and ledger written. **Clearance itself is outstanding** |
| Responsive at 390 / 768 / 1440 / 1536, no horizontal scroll, keyboard and contrast, performance on named devices | Done except contrast measurement and real devices |
| Migrations, env template, setup, deployment and backup instructions, rights ledger, limitations; no secrets | Done; deployment and backups are instructions only |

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
3. Who reviews the Russian text; who fact-checks the heritage biographies and sources.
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
3. Independent review of all Russian text; editorial check of biographies, the quotation
   and source citations.
4. Legal review of privacy, terms and the consent wording on the submission form.
5. Security review before public traffic: edge rate limiting, Content-Security-Policy,
   Supabase Auth rate limits and email templates, a penetration test of the write paths.
6. Backups configured and a restore rehearsed.
7. Tests on real phones and in Firefox and Safari; a contrast and screen-reader pass.

## What was deliberately not built

Phase 2: family spaces, living-person profiles, private constellations, Threads of Life,
audio, calendars, time capsules, a 3D universe, genealogy research, payments. No email is
sent by the application itself (Supabase sends the sign-in link once configured).
