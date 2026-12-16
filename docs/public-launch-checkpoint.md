# Roozama — Google OAuth & Public Launch Readiness Checkpoint

Date: 2026-12-13  
Branch: `feat/google-oauth-public-launch-readiness`  
Base revision: `origin/feature/multiuser-staging` (`b39841d`, PR #51 `codex/offline-first`)  
Worktree: `c:\Users\raman\rooz-app-oauth-launch`

## Coordination With Codex

Checked existing Codex branches and worktrees before making changes:
- `codex/public-launch-readiness` (`C:\Users\raman\.codex\worktrees\public-launch-readiness\rooz-app`) is at `dd7cbdb` (0 commits ahead of Staging, clean working tree).
- `origin/feature/seo-launch-readiness` (`8758a02`, authored by Codex) touches `lib/seo.ts`, `worker/index.ts`, `public/_headers`, `app/layout.tsx`, `public/manifest.webmanifest`, `public/offline.html`, `docs/seo-launch-readiness.md`, and `tests/seo*.test.mjs`.
- To avoid overlapping changes or merge conflicts with Codex's SEO launch branch, this PR does **not** modify `worker/index.ts`, `app/layout.tsx`, `public/_headers`, `public/manifest.webmanifest`, `public/offline.html`, or `lib/seo.ts`.
- No authentication architecture, offline synchronization code, database schemas, deployment workflows, or existing integrations were modified. Production (`raman.life`) was untouched.

## Completed Improvements

1. **Google OAuth Audit & Verification Package** ([google-oauth-verification.md](google-oauth-verification.md)):
   - Verified `lib/google-calendar.ts` and `lib/google-calendar-events.ts`: OAuth 2.0 Authorization Code + PKCE (`S256`), single-use session-bound state, AES-256-GCM server-side token encryption, strict `${APP_ORIGIN}/api/google-calendar/callback` redirect URI enforcement, Couple Mode busy-only default, Cycle Tracker export exclusion, and disconnect/revocation flow.
   - Confirmed both requested scopes (`calendar.calendarlist.readonly` and `calendar.events`) are the narrowest scopes preserving working import, export, two-way sync, and calendar selection; no extra identity or full-calendar scopes are requested.
   - Documented current Google OAuth sensitive-scope verification requirements, copy-ready Google Cloud Console scope justifications, a complete scene-by-scene YouTube demo video script, and an owner action checklist for Google Cloud Console, `roozama.ir` DNS/Search Console, and Cloudflare Worker secrets.
2. **Bilingual Legal, Privacy & Public Website Improvements** (`lib/public-pages.ts`):
   - Updated Persian (`/privacy`, `/terms`, `/support`, `/data-deletion`) and English (`?lang=en`) pages to match actual application behavior verified in code:
     - Added accurate **Offline storage & synchronization limitations** (static-only Service Worker shell, account-scoped AES-GCM encrypted IndexedDB snapshot/queue, foreground-only replay, browser eviction risks, online-only sensitive actions).
     - Added accurate **Cookies & analytics disclosures** (`__Host-rooz_staging` and `__Host-rooz_local` first-party cookies, no ads or third-party tracking cookies, strictly opt-in first-party analytics honoring `Sec-GPC`/`DNT` with 120-day retention and immediate opt-out erasure).
     - Added verified **retention & export schedules** (JSON export contents, 180-day feedback reports / 90-day attachments, 120-day opt-in analytics, 90-day health summaries, 365-day audit logs, independent encrypted deletion ledger vs D1 backup retention, optional Web Push).
     - Added clickable links to Google's official API Services User Data Policy (`https://developers.google.com/terms/api-services-user-data-policy`) and Google Account permissions (`https://myaccount.google.com/permissions`), plus clear link styling inside policy sections.
     - Added optional `SUPPORT_EMAIL` environment variable support so the owner's approved support email can be configured cleanly without inventing placeholder contact details.
     - Fixed English `og:url` canonical alignment (`?lang=en` now matches `<link rel="canonical">`), preserved `roozama.ir` canonical support via `PUBLIC_ORIGIN`, and added `X-Robots-Tag: noindex, nofollow` + `<meta name="robots" content="noindex,nofollow">` on Staging responses.
3. **Targeted Tests** (`tests/public-pages.test.mjs`):
   - Added assertions for bilingual legal/privacy disclosures (Google User Data Policy + Limited Use link, offline storage, cookies & opt-in analytics, Couple Mode & Cycle Tracker privacy, no active advertising claims), Staging `X-Robots-Tag` and `noindex,nofollow`, English `og:url` canonical matching, `roozama.ir` canonical configuration, and optional `SUPPORT_EMAIL` rendering/validation.

## Verification Results

- `node --test tests/public-pages.test.mjs tests/welcome-page.test.mjs tests/google-calendar.test.mjs`: **9/9 passed** (0 failed).
- `npm run typecheck` (`tsc --noEmit`): **Passed** (0 errors).
- `eslint lib/public-pages.ts tests/public-pages.test.mjs`: **Passed** (0 errors, 0 warnings).
- `git diff --check`: **Passed**.

## Remaining Public Launch & Verification Blockers (Owner Actions)

- Owner legal review and approval of provider identity, governing law, age requirements, liability/dispute terms, effective date, and removal of draft notices in `/privacy` and `/terms`.
- Provisioning an approved public support email (`SUPPORT_EMAIL`) before public launch and OAuth verification submission.
- Configuring `roozama.ir` DNS/HTTPS route, Google Search Console TXT verification, Production Cloudflare Worker env/secrets (`APP_ORIGIN`, `PUBLIC_ORIGIN`, `GOOGLE_REDIRECT_URI`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_TOKEN_ENCRYPTION_KEY`), and D1 migrations.
- Recording the Unlisted YouTube demo video on the live domain and submitting Google OAuth verification in Google Cloud Console.
- Merging Codex's `feature/seo-launch-readiness` (robots.txt, sitemap.xml, JSON-LD, social icons) if desired for search engine launch.
