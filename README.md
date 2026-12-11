# GENCLUSTER | Ukraine

Bilingual (Ukrainian default, Russian optional) memorial and cultural heritage web
platform. Every person is one star; approved relationships form constellations.

## What is in this folder

| Path | What it is |
| --- | --- |
| `handoff/GENCLUSTER_Developer_Handoff/` | The original developer handoff, extracted from `GENCLUSTER_Developer_Handoff.zip`. Read-only source material: approved design, motion prototypes, scope and security contracts. Never edited by the build. |
| `website/` | The Phase 1 application (Next.js + TypeScript + Three.js + Supabase). Everything that ships lives here. |

> The `handoff/` folder is kept out of the public repository (it contains design sources and
> third-party reference material). Paths into it below apply to a local copy.

## Start here

1. Product brief and priorities: `handoff/GENCLUSTER_Developer_Handoff/README.md`
2. Full Phase 1 specification: `handoff/GENCLUSTER_Developer_Handoff/01_start_here/CLAUDE_PHASE_1_PROMPT.md`
3. Canonical design: `handoff/GENCLUSTER_Developer_Handoff/02_approved_design/approved-homepage.png`
4. How to run, test and deploy the app: `website/README.md`
5. What is finished, what is not, and what blocks launch: `website/HANDOFF_REPORT.md`

## Quick start

```bash
cd website
npm install
npm run dev        # http://localhost:3000 — read-only demo mode, no secrets needed
```

Without Supabase credentials the site runs in a clearly labelled read-only demo mode:
public pages, search and the hero animation work; sign-in, submission and moderation
state that the backend is not configured instead of pretending to succeed.

## Phases

- **Phase 1 (this build):** approved homepage with the particle hero, heritage and
  memorial directories, profile pages with constellations, contributor submissions,
  admin moderation, legal/contact drafts.
- **Phase 2 (not started, on purpose):** Family Space, GenConstellation, Threads of
  Life, GenUniverse. Its prompt is `handoff/.../01_start_here/CLAUDE_PHASE_2_PROMPT.md`
  and it should only run after Phase 1 is accepted.

## Ground rules carried over from the handoff

- No invented casualties, victim biographies, statistics or quotations.
- Demo artwork and seed content are labelled as demo and are not cleared for launch.
- Nothing here is deployed; going live needs credentials, asset clearance, legal
  review and security testing by people.
