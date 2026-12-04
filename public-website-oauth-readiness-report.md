# Roozama public website and OAuth readiness

Date: 2026-12-04. Scope: `feature/multiuser-staging`, staging Worker and `therealraman.shop` only. Production `raman.life` was not changed.

## Implemented pages

- `/`: responsive Persian/English landing page, feature showcase, Solo/Couple comparison, sign in and registration links. Google Calendar is not advertised as available.
- `/privacy`, `/terms`, `/support`, `/data-deletion`: public, unauthenticated Persian and English pages (`?lang=en`). Footer links, language links, metadata and canonical/alternate URLs are present.
- Staging routes are handled by `worker/index.ts` before app authentication. Authenticated `/` still reaches the existing app; `/account?mode=login` and `/account?mode=register` are unchanged.
- Canonical public origin can be set with `PUBLIC_ORIGIN` when the future domain is approved. It defaults to `APP_ORIGIN`. No staging domain is hardcoded in page links.

## Screenshots and layout review

| View | Screenshot |
| --- | --- |
| Persian desktop, light | [landing-fa-desktop.png](docs/public-website/landing-fa-desktop.png) |
| Persian mobile, light | [landing-fa-mobile.png](docs/public-website/landing-fa-mobile.png) |
| English desktop, light | [landing-en-desktop.png](docs/public-website/landing-en-desktop.png) |
| English mobile, light | [landing-en-mobile.png](docs/public-website/landing-en-mobile.png) |
| Persian desktop, dark | [landing-fa-dark.png](docs/public-website/landing-fa-dark.png) |
| Persian privacy, mobile | [privacy-fa-mobile.png](docs/public-website/privacy-fa-mobile.png) |

Chrome rendered these at 1440×900 and 390×844; no horizontal overflow was found. The screenshot script uses the local Chrome installation and does not run as a deployment gate.

## Verification results

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed |
| `npm run lint` | Passed: zero new errors; repository baseline allows 188 existing errors and reports 39 warnings |
| `npm run build` | Passed |
| `node --test tests/public-pages.test.mjs tests/welcome-page.test.mjs` | Passed: public pages, both languages, links, configurable canonical origin and guest route |
| `npm test` on this Windows workstation | Failed: 6 existing esbuild based tests could not resolve relative paths from stdin or read `..`; the old landing test also failed during the first run and was updated for the new route. Full suite must pass in CI before deployment. |
| `node --test tests/multiuser.test.mjs` | Passed after correcting a brittle button count assertion to reflect whether the test account is in Couple Mode. |
| `git diff --check` | Passed |

This local verification does not prove that the deployed Worker is externally accessible. The existing staging deployment workflow runs typecheck, lint, tests and build before deploying; its result must be checked after push. No checks were bypassed.

## OAuth verification readiness checklist

- [x] Public landing and privacy routes exist in the staging Worker without login.
- [x] Legal/support footer routes and bilingual navigation exist.
- [x] The landing page does not claim Google Calendar is available.
- [x] Google Calendar policy text is explicitly marked as a future draft.
- [x] Canonical origin is configurable for a future `roozama.ir` launch.
- [ ] Confirm staging deployment and external HTTP 200 responses for all pages and languages. GitHub Actions deployment is currently blocked by a missing Cloudflare API token.
- [ ] Approve final branding, legal wording, provider identity, contact channel and effective dates.
- [ ] Decide exact Google OAuth scopes and implement the corresponding user feature, OAuth consent, token protection, disconnect, revocation and imported data deletion before requesting verification.
- [ ] Confirm Google API Services User Data Policy and Limited Use compliance in the implemented integration. Google's [Calendar scopes](https://developers.google.com/workspace/calendar/api/auth) and [User Data Policy](https://developers.google.com/terms/api-services-user-data-policy) are the source references for the draft.
- [ ] Configure the verified public domain, homepage, privacy URL and authorized OAuth domains only when ready; no OAuth integration was implemented here.

## Missing privacy and legal requirements

Code inspection found Cloudflare D1 storage for account data, records, preferences, goals, cycle data and Telegram state; Resend for account email; and Telegram for optional bot interactions. Session and verification token hashing and limited expiration cleanup are implemented. The code does not establish a complete retention schedule, backup/log deletion policy, or account wide deletion mechanism. Couple disconnect archives data rather than deleting it. Cycle data has an erase action; individual records have selective deletion actions.

The public wording therefore does not promise full deletion, a response time, or unimplemented Google token protections. It also avoids invented address, company registration and support contact details.

## Owner decisions required

1. Approve provider identity, jurisdiction, age rules, terms, effective dates and final legal review.
2. Provide a working public support and privacy request channel.
3. Define and implement verified account deletion, including shared data, Telegram state, logs, backups, retention exceptions and response deadlines.
4. Decide whether future Google integration reads events or only free/busy data, whether write access is needed, how imported data is stored, and how disconnect and deletion work.

## Commit and deployment status

Commits `d9d9f73` and `0052f3b` were pushed to `feature/multiuser-staging`. On `0052f3b`, the deployment workflow passed typecheck, lint, all 21 unit tests and build, then stopped at the Cloudflare deployment step: `CLOUDFLARE_API_TOKEN` is absent from the noninteractive GitHub Actions environment. The newer pages are therefore **not confirmed deployed** or externally accessible. Local Wrangler is also unauthenticated. The separate SonarCloud workflow reported `Not authorized or organization not found`; the owner must repair its credentials or organization configuration. Verify Rooz browser tests were still running when this status was recorded. No manual deployment or Production change was made.
