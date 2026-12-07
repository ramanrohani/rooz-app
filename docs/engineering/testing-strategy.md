# Testing Strategy (evidence-based)

Date: 2026-12-07.

## Current automated checks (verified)
- `npm run typecheck` — TypeScript (`tsc --noEmit`).
- `npm run lint` — ESLint baseline gate (`scripts/lint.mjs`, allows known PR #2 baseline; fails on new errors).
- `npm test` — Node test runner via `scripts/test.mjs` (42 `*.test.mjs` files passed locally on 2026-12-07).
- `npm run build` — production build (`scripts/run-framework.mjs build`) passed locally.
- Browser tests exist: `npm run test:browser` (Chromium), `npm run test:browser:webkit` (WebKit emulation) via Playwright; used in workflows/staging checks when configured.
- Coverage command exists: `npm run test:coverage` (c8). Not yet enforced as CI gate/baseline.

## Test layers
| Layer | Purpose | Current evidence |
|---|---|---|
| Unit | pure logic (calendar/jalali/validation/scheduling) | `tests/calendar.test.mjs`, `tests/goal-scheduler.test.mjs`, etc. |
| Integration | API handlers/auth/data flows with disposable DB | `tests/multiuser.test.mjs`, `tests/google-calendar.test.mjs`, `tests/account-data.test.mjs` |
| DB migration | schema/migration safety | `tests/migrations.test.mjs`, staging migrator scripts |
| Browser/E2E-lite | real UI flows in browser | `tests/ui-browser.test.mjs`, `tests/registration-journey-browser.test.mjs`, etc. |
| Security regression | authZ/rate-limit/secret handling/webhook constraints | multiuser/telegram/google-calendar/account-deletion tests (expand as features change) |
| Smoke | deployed artifact/health | `deployment/smoke-built-worker.mjs`, `/health` checks in deploy flow |

## Risk-based priorities
- Auth/session/account recovery/signup.
- Multi-user isolation (allow/deny) for calendar/notes/period/partner data.
- Account deletion/export and session invalidation.
- Telegram webhook validation/idempotency/no real sends.
- Google OAuth state/token handling/no token leakage.
- D1 migrations (forward safety, no destructive unapproved changes).
- RTL/mobile/PWA/browser-critical flows.

## Rules
- Use synthetic data only; no real emails/Telegram/production DB.
- Deterministic time/fixtures where possible; avoid arbitrary sleeps.
- For every security/privacy bug fix: add regression test for allowed and denied case.
- Do not delete/skip failing tests to pass CI.

## Gaps / next improvements
- Measure and record coverage baseline; ratchet critical modules.
- Add explicit negative authZ matrix tests for partner/private resources.
- Add migration smoke job in CI against disposable DB.
- Add dependency/security workflow checks (dependency review/secret scanning/actionlint).
