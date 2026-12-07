# Threat Model (Rooz) — evidence-based draft

Date: 2026-12-07. Scope: repository code/workflows/docs inspected; no penetration testing against production and no secret values accessed.

## Assets
- User identities, sessions, account/profile data (`lib/multiuser-auth.ts`, `mu_*` tables/migrations).
- Private calendar/couple/period/notes/task data (`lib/multiuser-data.ts`, `app/api/calendar/route.ts`, D1 migrations).
- OAuth tokens/integration state (Google Calendar: `lib/google-calendar*.ts`, token encryption key env).
- Telegram linkage/webhook messages (`lib/multiuser-telegram.ts`, `lib/telegram-webhook.ts`).
- Deployment credentials and CI tokens (GitHub secrets, Cloudflare API tokens).

## Trust boundaries
- Browser/client ↔ Cloudflare Worker/API (`app/api/*`).
- Worker ↔ D1 database.
- Worker ↔ external providers (Google, Telegram, Resend/email).
- GitHub Actions ↔ source/dependencies/Cloudflare/SonarCloud.
- Authenticated user ↔ other users/partner data (must be server-enforced).

## Entry points (reviewed)
- Auth endpoints: `app/api/auth/[action]/route.ts`, `lib/multiuser-auth.ts`.
- Calendar/data endpoints: `app/api/calendar/route.ts`, `lib/multiuser-data.ts`.
- Telegram webhook: `app/api/telegram/route.ts`, `lib/telegram-webhook.ts`.
- Google OAuth/callback/sync: `lib/google-calendar.ts`.
- CI/CD workflows: `.github/workflows/*`, `deployment/*`.

## Key threats and mitigations (current/required)

| Threat | Evidence/area | Current controls observed | Gap / action | Verification |
|---|---|---|---|---|
| Auth/session abuse | `lib/multiuser-auth.ts`, tests | HttpOnly secure cookie (`__Host-*`), session hash in DB, rate limits, password hashing/validation, signup verification flow | Keep regression tests for auth bypass/rate-limit/session expiry | `tests/multiuser.test.mjs`, auth tests pass |
| Cross-user data access (IDOR) | `lib/multiuser-data.ts`, calendar route | User-scoped queries/couple checks in code paths; multiuser tests | Expand explicit allow/deny tests for every sensitive endpoint/action | targeted integration tests |
| CSRF/origin misuse | auth/calendar API | Origin checks / same-site cookie behavior in codebase (verify per endpoint before change) | Document expected browser flow; add negative tests where missing | API tests |
| Injection/unsafe input | D1 prepared statements used broadly | Parameterized queries (`prepare/bind`) observed | Maintain query parameterization; validate inputs | static review + tests |
| XSS / unsafe rendering | React/Next UI | React escaping by default; no obvious raw HTML sink reviewed in audited paths | Avoid `dangerouslySetInnerHTML`; audit new UI | lint/review |
| Secret leakage | workflows/logs | Staging secrets in env/secrets; `.gitignore` ignores env/keys; no secrets committed (spot check) | Pin actions SHAs; avoid printing secrets; secret scanning workflow | workflow review + secret scan |
| Supply-chain compromise | GitHub Actions/deps | Dependabot configured; audit in workflows | Pin actions to SHAs; dependency review; npm audit gate | actionlint/dependency-review/audit |
| Webhook spoof/replay | Telegram webhook | secret/header validation and tests exist | Ensure replay/idempotency/rate-limit coverage | webhook tests |
| OAuth token compromise | Google Calendar integration | token encryption key required; staging checks verify secret name presence | Verify least privilege scopes, rotation/runbook; never log tokens | code review + staging checks |
| Migration/data integrity failure | D1 migrations | migration scripts/tests exist (`tests/migrations.test.mjs`, staging migrator) | add CI migration smoke; backup/recovery before destructive changes | migration job + runbook |

## Residual risks / unknowns
- No evidence of full production threat assessment or external pentest.
- GitHub code scanning default-setup state not visible (403).
- Real Cloudflare/GitHub secret values/rotation state not visible.
- Coverage baseline not measured in CI yet.

## Required security regression focus
- AuthZ allow/deny for multi-user/couple/private data.
- Session invalidation/logout/expired session.
- Telegram webhook invalid secret/replay/ malformed payload.
- Google OAuth state/redirect/token handling.
- Migration apply/rollback safety on disposable DB.
