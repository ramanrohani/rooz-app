# Roozama registration and onboarding report

Date: 2026-12-05. Scope: `feature/multiuser-staging` and `https://therealraman.shop` only. Production (`raman.life`) was not changed. This work follows the existing [public website and OAuth readiness report](public-website-oauth-readiness-report.md); public landing and legal routes remain in place.

## Recovered requirement audit

This audit uses the previous commits and reports, the current branch and clean tracked tree, local tests, GitHub Actions, and the live Staging pages. The unrelated untracked workspace files were left untouched.

| Original requirement | Status | Evidence or remaining gap |
| --- | --- | --- |
| P0 registration, email verification, password, session and secure cookie | Completed and verified locally | Synthetic full browser journey, in-memory D1-style tests and secure cookie assertions. Live email delivery remains unverified. |
| Guest landing, authenticated root, pending onboarding and existing-user routing | Completed and verified locally | Browser root transitions and account tests; guest Staging routes observed live. |
| Remove Cycle Tracker activation from authentication | Completed and verified | Browser test and live Staging three-step registration page. Existing preference rows remain intact. |
| Welcome and five-step premium onboarding | Completed and verified | Five-step Chrome screenshots and navigation tests. |
| Solo/Couple selection without automatic partnership | Completed and verified | API and browser tests; no partner record or sharing consent created. |
| Twelve theme previews and independent Liquid Glass | Completed and verified | Chrome tests, live preview, persistence checks, screenshot inspection. |
| Optional feature choices, reminders and Cycle Tracker opt-in | Completed and verified | Account-scoped API tests and Settings controls; core calendar stays enabled; no automatic Telegram connection or cycle sharing. |
| Resume, skip, completion, revision conflicts, failed saves and account isolation | Completed and verified locally | Unit and browser tests cover each path; only successful completion enters the dashboard. |
| Personalized first dashboard and Settings revisit action | Completed and verified locally | Browser dashboard journey and existing app browser suite. |
| Mobile, desktop, Persian, English, keyboard and reduced motion | Partially implemented | Layouts and language navigation verified in Chrome at six widths; native iOS 16 Safari/WebKit could not be run on this machine. Keyboard controls use native buttons and focus styles, but no dedicated screen reader audit was completed. |
| Final typecheck, lint, unit, build and browser regression gates | Completed and verified | Local suite passed; GitHub Verify Rooz `verify` job passed all gates on `9e9af9c`. |
| CI security analysis | Blocked | CodeQL upload failed because Code Scanning is disabled; SonarCloud authorization is invalid. |
| Cloudflare staging deployment through CI | Blocked | Wrangler has no `CLOUDFLARE_API_TOKEN` in GitHub Actions. Live Staging shows updated registration content, but deployment provenance is unknown. |
| Live registration-to-dashboard and Safari verification | Blocked | Requires an isolated mailbox with its one-time code and a Safari/WebKit executable. |
| Production isolation and public/legal page preservation | Completed and verified within available scope | Only the Staging branch was pushed; live public/legal pages still open in both languages. |

No requested implementation phase remains unstarted. Google OAuth, Calendar integration and unrelated feature fixes were intentionally outside this task.

## P0 registration root cause

The staged `signup-complete` endpoint consumed the verified email ticket and created a user, Solo space and private preference row, but did not create a session or send an authentication cookie. The registration wizard then sent the user to login. This made a newly registered account appear unable to enter the app. The guest landing route correctly served unauthenticated requests, so a missing cookie also led back to the public page. Separately, app data refresh used `AbortSignal.timeout` and `AbortSignal.any`, which are not consistently available in iOS 16 Safari and could stall the authenticated app after login.

The fix creates the session in the same database batch as the verified account, sets the existing `__Host-rooz_staging` cookie with `HttpOnly`, `Secure`, `SameSite=Lax` and seven-day lifetime, and sends the browser to `/onboarding`. The browser fetch timeout now uses `AbortController` and preserves caller cancellation. No authentication bypass or weaker cookie setting was introduced.

## Routing and onboarding architecture

- `/` serves the public landing for guests. A valid session with pending onboarding redirects to `/onboarding`; completed and established accounts enter the existing app.
- `/onboarding` requires an authenticated session. Completed users can revisit it only through `?revisit=1` from Settings. `/api/onboarding` requires a session and same-origin POSTs.
- New account state is an owner-scoped `mu_records` onboarding row created with the account. Existing accounts without a row are treated as completed. No migration or deletion of user data was needed.
- Each completed step is saved with a revision check. Completion batches state, appearance and Cycle Tracker opt-in. A failed save leaves the user on the step with an error. The account-scoped getting-started card offers one relevant action and can be dismissed.
- The guide has welcome, Solo/Couple, appearance, features and completion steps. Appearance reuses existing theme IDs and appearance normalization; the existing Universal Liquid Glass Engine was not changed. The 12 theme previews and Liquid Glass toggle do not create separate theme definitions.
- Feature choices affect navigation or existing preferences. Calendar infrastructure remains enabled. Telegram reminders remain an interest/visibility choice; Telegram connection and notification consent still require their existing separate actions. Google Calendar is not shown as available.

## Cycle Tracker and existing users

The Cycle Tracker question was removed from registration. New users default to off, and the guide shows it as optional only when the existing gender eligibility setting permits it. General onboarding asks for no cycle dates or health details. Opt-in does not share information with a partner. Opt-out disables the cycle setting and revokes any partner-sharing consent while preserving cycle history. Existing enabled settings are recognized for established users; their onboarding guide is not forced on login. Partner invitation remains optional and does not create a partnership by selecting Couple Mode.

## Screenshots

These screenshots come from local browser tests with synthetic account data, after the entrance animation completed. The UI was also checked for horizontal overflow at 320, 375, 390, 430, 768 and 1440 px.

| Step | Mobile (390 px) | Desktop (1440 px) |
| --- | --- | --- |
| Welcome | [Screenshot](docs/onboarding-screenshots/390-welcome.png) | [Screenshot](docs/onboarding-screenshots/1440-welcome.png) |
| Usage mode | [Screenshot](docs/onboarding-screenshots/390-mode.png) | [Screenshot](docs/onboarding-screenshots/1440-mode.png) |
| Appearance | [Screenshot](docs/onboarding-screenshots/390-appearance.png) | [Screenshot](docs/onboarding-screenshots/1440-appearance.png) |
| Features | [Screenshot](docs/onboarding-screenshots/390-features.png) | [Screenshot](docs/onboarding-screenshots/1440-features.png) |
| Completion | [Screenshot](docs/onboarding-screenshots/390-complete.png) | [Screenshot](docs/onboarding-screenshots/1440-complete.png) |

## Verification

- Typecheck: passed.
- Lint: passed project gate, with 0 new errors; 189 pre-existing errors remain allowed by the repository baseline.
- Build: passed; `/onboarding` is included in the built routes.
- `npm test`: passed all 23 unit suites using in-memory databases and mocked transports.
- `npm run test:browser`: the original 5 Chrome browser suites passed locally. The added full registration journey passed locally and in GitHub's Linux browser gate, making 6 browser suites for the latest implementation.
- Focused synthetic registration test: verified email code, account and session creation, secure cookie, login, pending/completed routing state, resume, revision conflict, appearance persistence, Cycle Tracker opt-in and default partner privacy.
- Browser onboarding test: passed in local Chrome across all six target widths, Persian/English navigation, 12 themes, Liquid Glass preview, resume and failed completion save. WebKit was attempted, but the local Playwright WebKit directory has no executable. iOS 16 Safari was not available for direct live testing; the unsupported `AbortSignal` methods were removed from the affected app fetch paths.
- `registration-journey-browser.test.mjs`: passed with an in-memory database and synthetic account email. It exercised the real registration wizard, email code, cookie, pending-root redirect, onboarding reload/skip/completion, dashboard rendering, logout and login to the completed account.

## Known limitations and deployment

Live Staging registration through a real email inbox could not be completed without an isolated deliverable mailbox and verification code. After the push, live Staging served the Persian and English landing, privacy, terms, support and data-deletion pages. A fresh HTTP check on 2026-12-05 returned 200 for `/`, `/privacy`, `/terms`, `/support`, `/data-deletion` and the three-step registration form; `/onboarding` returned 302 to login for a guest. The live registration HTML contains no Cycle Tracker question. These observations show updated routing content on Staging but do not establish how it was deployed or verify an authenticated end-to-end signup. No real Telegram notification was sent.

- Implementation and screenshots commit: `a75c164` on `feature/multiuser-staging`.
- Regression-test commit: `fed663d` adds the complete synthetic browser journey. Report commits before this update: `48fbf74`, `9e9af9c`, `5789f98`. These follow implementation commit `a75c164` on `feature/multiuser-staging`.
- CI on `5789f98`: the Deploy workflow passed verification but Wrangler deployment failed because `CLOUDFLARE_API_TOKEN` is missing. The Verify Rooz `verify` job passed typecheck, lint, unit tests, build and all browser tests including the new journey. The overall workflow failed because the separate CodeQL job could not upload results while Code Scanning is disabled for this repository. SonarCloud failed with `Not authorized or organization not found`.
- Staging deployment: the GitHub Actions deployment did not complete. The live site showed the updated registration UI and guest onboarding redirect, but deployment provenance and the authenticated flow remain unconfirmed. The owner must restore the Cloudflare deployment credential and SonarCloud authorization, then rerun normal CI/deployment.
- Production: untouched.
