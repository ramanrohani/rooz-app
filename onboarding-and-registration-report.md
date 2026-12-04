# Roozama registration and onboarding report

Date: 2026-12-05. Scope: `feature/multiuser-staging` and `https://therealraman.shop` only. Production (`raman.life`) was not changed. This work follows the existing [public website and OAuth readiness report](public-website-oauth-readiness-report.md); public landing and legal routes remain in place.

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
- `npm run test:browser`: passed all 5 Chrome browser suites, including existing application layouts, goals and appearance tests.
- Focused synthetic registration test: verified email code, account and session creation, secure cookie, login, pending/completed routing state, resume, revision conflict, appearance persistence, Cycle Tracker opt-in and default partner privacy.
- Browser onboarding test: passed in local Chrome across all six target widths, Persian/English navigation, 12 themes, Liquid Glass preview, resume and failed completion save. WebKit was attempted, but the local Playwright WebKit directory has no executable. iOS 16 Safari was not available for direct live testing; the unsupported `AbortSignal` methods were removed from the affected app fetch paths.

## Known limitations and deployment

Live Staging registration through a real email inbox could not be completed without an isolated deliverable mailbox and verification code. After the push, live Staging served the Persian and English landing, privacy, terms, support and data-deletion pages. Its registration page showed the new three-step flow without the Cycle Tracker question, and a guest request to `/onboarding` redirected to login. These observations show updated routing content on Staging but do not establish how it was deployed or verify an authenticated end-to-end signup. No real Telegram notification was sent.

- Implementation and screenshots commit: `a75c164` on `feature/multiuser-staging`.
- Push: `a75c164` and `48fbf74` reached `origin/feature/multiuser-staging`.
- CI on `48fbf74`: the Deploy workflow passed its verification step but Wrangler deployment failed because `CLOUDFLARE_API_TOKEN` is missing from its noninteractive environment. Verify Rooz passed typecheck, lint, unit tests, build and browser tests; its workflow was still finalizing at this report update. SonarCloud failed because its scanner was not authorized for the configured organization/project.
- Staging deployment: the GitHub Actions deployment did not complete. The live site showed the updated registration UI and guest onboarding redirect, but deployment provenance and the authenticated flow remain unconfirmed. The owner must restore the Cloudflare deployment credential and SonarCloud authorization, then rerun normal CI/deployment.
- Production: untouched.
