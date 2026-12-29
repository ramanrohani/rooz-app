# Roozama — Google Calendar OAuth Verification Package

Last updated: 2026-12-13  
Audited revision: `origin/feature/multiuser-staging` (`b39841d`)  
Target public domain: `https://roozama.ir` (Staging: `https://therealraman.shop`)

> [!IMPORTANT]
> Do **not** submit the Google OAuth verification application or modify external Google Cloud Console / DNS / Cloudflare settings until all owner prerequisites in Section 5 are completed and approved.

**Correction for the local combined Staging candidate `ce71c32` (26 Dec):** this is a historical preparation package, **not an executable Production runbook**. In the actual Worker, multiuser HTTP requests with an environment other than Staging are rejected before reaching OAuth routes, including the callback. Staging's `/health` checks for local schema and usable binding shapes, not a Google sign-in, sync, or provider approval. Do not copy Staging credentials, label Production as Staging, use the public hostname to test a Staging callback, or treat a green health response as end-to-end verification. See [candidate evidence and the single owner handoff](./google-oauth-candidate-gates.md).

---

## 1. Existing Integration & Scope Audit

Verified directly against `lib/google-calendar.ts`, `lib/google-calendar-events.ts`, `lib/google-calendar-crypto.ts`, and `app/google-calendar-settings.tsx`:

| Property | Verified Implementation |
| --- | --- |
| **OAuth flow** | Server-side OAuth 2.0 Authorization Code + PKCE (`S256`) + single-use, 10-minute, session-bound `state` stored hashed in D1 (`mu_gcal_oauth_states`). |
| **Token storage** | Server-side authenticated `AES-256-GCM` encryption with unique 96-bit nonces and user + purpose AAD (`GOOGLE_TOKEN_ENCRYPTION_KEY` Cloudflare Secret). Tokens are never sent to the browser or written to logs. |
| **Redirect URI enforcement** | `checkGoogleBindings(env)` requires `https://` and exact equality with `${APP_ORIGIN}/api/google-calendar/callback`. |
| **Webhook endpoint** | `${APP_ORIGIN}/api/google-calendar/webhook` (authenticated via per-channel random token hash). |
| **Requested scopes** | `https://www.googleapis.com/auth/calendar.calendarlist.readonly` and `https://www.googleapis.com/auth/calendar.events`. |
| **Unnecessary scopes absent** | Does **not** request `calendar` (full calendar/ACL/settings), `calendar.settings.readonly`, `openid`, `email`, or `profile`. Primary calendar `id` from `calendarList` identifies the connected Google account without an extra identity scope. |
| **Sync modes** | `import_only` (initial default, disabled until explicit calendar selection), `export_only`, and `two_way`. |
| **Privacy boundaries** | Imported events default to `busy`-only visibility in Couple Mode (titles, notes, locations, links, and Google metadata stripped from partner responses). Cycle Tracker data, health symptoms, shared moods, and private tasks are never exported. Guest lists are not stored. |
| **Disconnect & revocation** | Stops sync and watch channels, requests revocation at `https://oauth2.googleapis.com/revoke`, purges stored tokens/mappings/outbox, and lets the user delete or keep imported local copies (never deletes original Google events). |

### Scope Minimization Verdict

- **Keep both current scopes** to preserve working import, export, two-way synchronization, and multi-calendar selection:
  1. `https://www.googleapis.com/auth/calendar.calendarlist.readonly` (Sensitive) — required for `GET /users/me/calendarList` to let users select which calendars to import from and identify writable (`owner`/`writer`) calendars for export.
  2. `https://www.googleapis.com/auth/calendar.events` (Sensitive) — required for `GET/POST/PUT/PATCH/DELETE /calendars/{calendarId}/events` and push watch channels (`events/watch`, `channels/stop`).
- **No unnecessary permissions can be safely removed** without disabling working export/two-way sync or calendar selection.
- *Optional future enhancement (not implemented here to keep authentication architecture unchanged):* Google encourages incremental authorization (`calendar.events.readonly` for Import Only, upgrading to `calendar.events` only when the user opts into Export Only or Two-Way). If the Google reviewer specifically requests incremental authorization, that should be planned as a separate, owner-approved auth change.

---

## 2. Official Google OAuth Verification Requirements

Both requested Calendar scopes are classified by Google as **Sensitive scopes** (not Restricted, so CASA Tier 2 security assessment is not required unless restricted scopes such as Gmail/Drive are added later).

To pass Google Trust & Safety verification and lift the 100-user Testing cap (and 7-day Testing refresh-token expiry), Roozama must satisfy:

1. **Public Homepage (`https://roozama.ir/`)**: Accessible without login (HTTP 200), clearly explains Roozama, matches the OAuth Consent Screen app name/brand, and links visibly to the Privacy Policy.
2. **Public Privacy Policy (`https://roozama.ir/privacy` and `https://roozama.ir/privacy?lang=en`)**: Accessible without login, hosted on the verified domain, discloses Google user data accessed, usage, storage, sharing, retention/deletion, and includes the Google API Services User Data Policy / Limited Use disclosure.
3. **Domain Ownership Verification**: `roozama.ir` verified in Google Search Console under the same Google account/project managing the OAuth client (DNS TXT record).
4. **Authorized Domains & Exact Redirect URIs**: `roozama.ir` listed under Authorized domains; `https://roozama.ir/api/google-calendar/callback` registered on the production OAuth Client ID (separate from Staging `https://therealraman.shop/api/google-calendar/callback`).
5. **Brand Verification**: Consistent app name (`Roozama`), logo (120×120 PNG/JPG), support email (verified group or account owned by project), and developer contact email.
6. **Written Scope Justifications**: Clear explanation in English of why each sensitive scope is required and how it directly powers user-facing features.
7. **Unlisted YouTube Demonstration Video**: End-to-end screen recording showing the OAuth consent screen (including the `client_id` in the browser address bar), both requested scopes, and each feature using those scopes.
8. **Active Test Account / Reviewer Access**: A working login flow so Google's reviewer can test if needed (note: Roozama uses email + verification code registration; provide a pre-verified test account or clear instructions in the verification notes if requested).

---

## 3. Ready-to-Submit Scope Justifications (Google Cloud Console)

Copy and adapt the following text into the **OAuth Consent Screen → Verification → Scope Justification** form:

### App Purpose Summary
> Roozama (`https://roozama.ir`) is a personal and shared daily planning web application (Jalali/Gregorian calendar, personal/shared tasks, and Smart Goals time-blocking). Connecting Google Calendar is completely optional and initiated only by signed-in users in Settings so they can view their Google Calendar schedule alongside Roozama tasks/goals, avoid scheduling conflicts, and optionally synchronize eligible Roozama events or opted-in Smart Goal sessions with a Google calendar they choose.

### Justification for `https://www.googleapis.com/auth/calendar.calendarlist.readonly`
> Roozama calls `GET /users/me/calendarList` immediately after authorization and when the user refreshes their calendar list in Settings. This read-only scope is used strictly to display the user's calendars (summary, timezone, color, and `accessRole`) so the user can:
> 1. Explicitly choose which calendars to import into Roozama (nothing is imported automatically without user selection).
> 2. Choose a writable (`owner` or `writer`) destination calendar if they enable Export Only or Two-Way synchronization, while preventing write attempts to read-only calendars.
> 3. Identify the connected primary calendar account label without requesting additional `openid`/`email`/`profile` identity scopes.
> Roozama never creates, modifies, or deletes Google calendars or ACLs, so the broader `calendar` scope is not requested.

### Justification for `https://www.googleapis.com/auth/calendar.events`
> Roozama supports three user-selectable sync modes in Settings: Import Only (initial default), Export Only, and Two-Way synchronization. This scope is used strictly to:
> 1. **Import (`GET /calendars/{calendarId}/events` and `events/watch`)**: Fetch events from user-selected calendars using incremental `syncToken` sync so events appear in Roozama's calendar view, inform Smart Goals conflict detection, and calculate free/busy availability.
> 2. **Export & Two-Way Sync (`POST`, `PUT`, `PATCH`, `DELETE /calendars/{calendarId}/events`)**: Only when the user explicitly selects Export Only or Two-Way mode and selects a writable destination calendar, create, update, or delete mapped Roozama events and opted-in Smart Goal sessions (with ETag-based conflict detection so concurrent edits are preserved for user resolution).
> 3. **Clean Disconnect (`POST /channels/stop`)**: Stop active push notification channels when the user disables auto-sync, disconnects Google Calendar, or deletes their Roozama account.
>
> **Data Protection & Limited Use**: OAuth tokens are encrypted server-side using AES-256-GCM and are never exposed to the browser. Sensitive Roozama data (Cycle Tracker records, health symptoms, shared moods, and private tasks) is never exported to Google Calendar, and event guest lists are not stored. In Couple Mode, imported Google events default to `busy`-only visibility so partners never see private Google titles, descriptions, locations, or metadata. Google Calendar data is never used for advertising, profiling, resale, or AI/ML training, and Roozama adheres to the Google API Services User Data Policy, including Limited Use requirements.

---

## 4. Verification Demonstration Video Script (YouTube)

**Target length:** 2:30 – 4:00 minutes  
**Language:** English voiceover and/or clear English on-screen captions (use `?lang=en` on public pages; add brief English captions for Persian in-app labels).  
**Visibility:** Upload to YouTube as **Unlisted** (not Private).  
**Pre-recording setup:**
- Use a clean browser profile (no personal bookmarks/tabs) at 1280×720 or 1920×1080.
- Prepare a disposable Google test account with 2 calendars (e.g., primary calendar with 1–2 sample events + a secondary writable calendar named `Roozama Demo`).
- Ensure the browser address bar is **clearly visible** throughout the entire recording (Google reviewers must verify the `client_id`, domain `roozama.ir`, and redirect URI).

### Scene-by-Scene Script

| Time | Screen / Action | Narration / Caption |
| --- | --- | --- |
| **0:00 – 0:25** | Open `https://roozama.ir/?lang=en`. Scroll briefly through landing page, then click **Privacy** in the footer (`https://roozama.ir/privacy?lang=en`) and scroll to the Google Calendar & Limited Use section. | *"Welcome to Roozama (`roozama.ir`), a personal and shared calendar planning app. Our public homepage and Privacy Policy are accessible without signing in and disclose our Google Calendar scopes, AES-256-GCM token encryption, and Limited Use compliance."* |
| **0:25 – 0:45** | Sign in to a demo Roozama account, open **Settings → Google Calendar**. Show that Google Calendar is initially disconnected and optional. | *"After signing in to Roozama, users can optionally open Settings and choose to connect their Google Calendar."* |
| **0:45 – 1:20** | Click **Connect Google Calendar**. Pause 3–4 seconds on the Google OAuth consent screen. **Zoom or highlight the browser URL bar** showing `client_id=...` and `redirect_uri=https://roozama.ir/api/google-calendar/callback`, and clearly show the two requested Calendar scopes (`calendar.calendarlist.readonly` and `calendar.events`). Click **Allow / Continue**. | *"Clicking Connect starts an OAuth 2.0 Authorization Code flow with PKCE. Notice our OAuth Client ID and verified callback URL in the address bar, and the two sensitive Calendar scopes requested: viewing the calendar list and viewing/editing events."* |
| **1:20 – 1:55** | Return to Roozama Settings. Show the discovered list of Google calendars (proving `calendar.calendarlist.readonly`). Select one calendar for import, keep **Import Only** selected, save settings, and click **Sync now**. Navigate to the Roozama calendar view and show the imported Google event appearing on the timeline. | *"Using `calendar.calendarlist.readonly`, Roozama lists the user's calendars with their read/write roles so the user explicitly chooses which calendars to sync. In Import Only mode, selected Google events appear inside Roozama for schedule visibility and conflict detection."* |
| **1:55 – 2:45** | Return to **Settings → Google Calendar**. Switch sync mode to **Two-Way**, select a writable destination calendar (`Roozama Demo`), and save. Create a new event in Roozama (e.g., *"Demo Planning Meeting"*), trigger sync, then switch to a Google Calendar tab showing that exact event created in `Roozama Demo`. Edit the event title in Roozama (or delete it), sync, and show the update reflected in Google Calendar. | *"When the user explicitly switches to Export Only or Two-Way mode and picks a writable destination calendar, Roozama uses `calendar.events` to create, update, and delete mapped events in that chosen calendar."* |
| **2:45 – 3:15** | Return to **Settings → Google Calendar**. Click **Disconnect**, show the confirmation dialog offering **Delete imported events from Roozama** vs **Keep local copies**, choose **Delete imported events**, confirm, and show the disconnected state. | *"At any time, the user can disconnect Google Calendar in Settings. Roozama stops watch channels, revokes the OAuth token with Google, deletes all stored tokens and mappings, and lets the user remove imported events without deleting originals in Google Calendar."* |

---

## 5. Remaining Owner Actions Checklist (Google Cloud Console, Domain & Cloudflare)

### A. Domain & DNS (`roozama.ir`)
- [ ] Point `roozama.ir` (and `www.roozama.ir` redirect if desired) to the approved Cloudflare production Worker route with HTTPS enforced.
- [ ] Add Google Search Console **Domain** property for `roozama.ir` and publish the `google-site-verification=...` DNS TXT record (keep the TXT record permanently).
- [ ] Confirm `https://roozama.ir/`, `https://roozama.ir/?lang=en`, `/privacy`, `/terms`, `/support`, and `/data-deletion` return HTTP 200 without login and emit canonical `https://roozama.ir/...` URLs.
- [ ] Confirm Staging (`https://therealraman.shop`) continues returning `noindex, nofollow` (`<meta name="robots">` and `X-Robots-Tag`) and is never indexed.

### B. Legal, Support & Branding Approval
- [ ] The owner selected `support@roozama.ir`; verify delivery and monitored replies with an explicitly authorized test before claiming the address works. Configure it only on an approved release target. Do not ask the owner to choose the address again.
- [ ] Complete owner legal review of `/privacy` and `/terms`: approve provider legal identity, jurisdiction/governing law, minimum age, liability/dispute terms, effective date, and remove draft notices before public launch.
- [ ] Prepare final app logo (`120×120` PNG/JPG) matching `roozama.ir` branding for the OAuth Consent Screen.

### C. Google Cloud Console (Production OAuth Client & Consent Screen)
- [ ] Use a dedicated Production OAuth 2.0 Web Client (separate from Staging) or register the exact production callback URI:
  - Authorized redirect URI: `https://roozama.ir/api/google-calendar/callback`
  - (Keep Staging callback `https://therealraman.shop/api/google-calendar/callback` isolated to Staging.)
- [ ] Configure **OAuth Consent Screen → Branding / App Information**:
  - App name: `Roozama`
  - User support email: approved support email
  - App logo: approved `120×120` logo
  - Application home page: `https://roozama.ir`
  - Application privacy policy link: `https://roozama.ir/privacy?lang=en` (or `https://roozama.ir/privacy` — English is easiest for Google reviewers)
  - Application terms of service link: `https://roozama.ir/terms?lang=en`
  - Authorized domains: `roozama.ir`
  - Developer contact information: monitored owner email
- [ ] Configure **Data Access / Scopes**: add only:
  - `https://www.googleapis.com/auth/calendar.calendarlist.readonly`
  - `https://www.googleapis.com/auth/calendar.events`
- [ ] Test the full live OAuth flow on `roozama.ir` with a Google test user before submitting for verification.
- [ ] Record and upload the Unlisted YouTube demo video following Section 4.
- [ ] Switch Publishing Status to **In production** and click **Submit for verification** with the scope justifications from Section 3 and YouTube URL.

### D. Cloudflare Worker Environment & Secrets (Production Launch)
- [ ] Set `APP_ORIGIN=https://roozama.ir`, `PUBLIC_ORIGIN=https://roozama.ir`, `GOOGLE_REDIRECT_URI=https://roozama.ir/api/google-calendar/callback`, and `SUPPORT_EMAIL=<approved-email>`.
- [ ] Provision Production secrets via Cloudflare Secrets: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_TOKEN_ENCRYPTION_KEY` (32-byte base64/hex random secret), `MAIL_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, and `DELETION_LEDGER_ENCRYPTION_KEY`.
- [ ] **Future approved Production implementation only:** verify the exact Production release, manifests, independent database/key recovery and target separation before any provisioning. Confirm Google connect → callback → selected calendars → permitted sync → disconnect with a dedicated test account and synthetic events. Staging health does not validate any of those provider actions. The Staging source and this document do not authorize deployment, migration, secret creation or submission.
