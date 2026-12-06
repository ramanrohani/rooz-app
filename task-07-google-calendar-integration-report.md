# Roozama Task 07 — Google Calendar

## 1. Architecture

Recovered the implementation from the working tree on `feature/multiuser-staging` at `26e6c1d`. The handoff described a local commit, but Git showed the integration as pending changes. The Staging Worker serves the Google endpoints and runs a separate sync job. Settings uses the existing app and theme system.

## 2. OAuth

Authorization code flow uses PKCE S256. A hashed, expiring, single-use state binds the request to a Roozama account and session. The callback uses the exact Staging URI, verifies scopes, and preserves an existing refresh token on reconnect when Google omits a replacement. The app issues its existing sign-in cookie independently of Google OAuth.

## 3. Environment

Staging Worker bindings are `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, and `GOOGLE_TOKEN_ENCRYPTION_KEY`. The callback is `https://therealraman.shop/api/google-calendar/callback`. Store values through the Worker secret mechanism so deploys preserve them.

## 4. Encryption

AES-256-GCM uses a random IV and authenticated context bound to user and token purpose. The same mechanism protects the PKCE verifier. Tests cover tampering, cross-user and cross-purpose decryption, and malformed keys.

## 5. Database migration

`0010_google_calendar.sql` adds six Staging tables for OAuth state, tokens, calendars, event mappings, the outbox, and watch channels. The migration loads in the SQLite fixture. The remote migration requires a separate Staging operation.

## 6. Synchronization

Users choose import only, export only, or two way. Imported events use incremental tokens, and HTTP 410 starts a replacement scan. A scan must reach the final token before it can reconcile deletions. Outbox discovery skips records already queued, and a failed remote lookup stops the create. Ambiguous create failures retry through the outbox, starting with a lookup. Temporary sync errors can retry with a still-valid access token.

## 7. Conflicts

Remote ETags guard writes. HTTP 412 keeps both versions, and conflict resolution uses the captured remote ETag for the next update or delete. A later remote edit keeps the conflict open. Google copies of goal sessions cannot overwrite Roozama progress or become ordinary local events during resolution.

## 8. Smart Goals

Opaque imported events contribute to scheduling conflicts. Transparent events do not block scheduling. Scheduled goal sessions export after opt-in, and the export omits private notes. Roozama remains authoritative for the goal session and its history.

## 9. Couple privacy

Imported events start with busy-only visibility. The partner response masks titles and notes, omits Google metadata from busy records, and skips transparent events. Cycle Tracker records are excluded from eligible calendar exports. Couple invitation and Telegram delivery infrastructure retain their existing handlers.

## 10. Settings screenshots

The [screenshot directory](docs/google-calendar-screenshots/) contains all 24 theme and appearance combinations at 390 px, a desktop example, and the disconnect dialog. Representative images use synthetic data. [Black Normal](docs/google-calendar-screenshots/390-black-normal.png), [Light Glass](docs/google-calendar-screenshots/390-light-glass.png), [desktop](docs/google-calendar-screenshots/1366-light-glass.png), [disconnect](docs/google-calendar-screenshots/390-disconnect.png).

## 11. Automated results

`npm run typecheck`, `npm run lint`, `npm test` (28 passed), and `npm run build` passed locally. Lint reported zero new errors. The focused Google and Solo tests passed again after adding recurrence exception and disconnect assertions. The full Chromium run passed all seven suites. The Google Calendar suite covered 320, 375, 390, 430, and 1366 px across 12 themes and both appearance modes. The Playwright WebKit executable was absent locally. `git diff --cached --check` passed, and the secret scan found zero findings over 1,016 inspected objects from the Git index and history.

## 12. Google OAuth verification readiness

The test harness uses synthetic accounts, synthetic calendars, SQLite, and a mocked Google API. The live consent flow requires a Google OAuth test user and completed Staging configuration. Public OAuth verification and real provider behavior remain pending.

## 13. Owner actions

Restore the deploy workflow’s Staging token, set the four Worker bindings, and apply migration `0010` to `rooz-staging`. Confirm that Google lists the exact callback and the intended Google test account. Use a disposable calendar to approve consent, verify import/export and conflict handling, and verify both disconnect options.

## 14. Source revision

Recovery base was `26e6c1d`. Implementation, regression tests, and screenshots are in `e52caa4`. GitHub accepted `67bdcd8` on `origin/feature/multiuser-staging`, carrying the implementation and the first version of this report.

## 15. Deployment

GitHub passed verification before deployment for `67bdcd8`. Wrangler then reported that `CLOUDFLARE_API_TOKEN` was unavailable to the workflow, and its post-deploy smoke test was skipped. The workflow did not establish deployment of this revision. [Deploy Cloudflare Worker run](https://github.com/ramanrohani/rooz-app/actions/runs/47646694605).

The separate SonarCloud run failed with “Not authorized or organization not found.” [SonarCloud run](https://github.com/ramanrohani/rooz-app/actions/runs/47646694716).

GitHub’s `verify` job passed on `67bdcd8`. Its log records seven of seven browser suites in Chromium and seven of seven in WebKit, including the Google Calendar suite in both engines. The separate CodeQL job failed at upload because code scanning is disabled for the repository. [Verify Rooz run](https://github.com/ramanrohani/rooz-app/actions/runs/47646694756).

## 16. Live verification

After the push, live `/health` returned HTTP 200 with `environment: "staging"` and `googleCalendar: false`. The guest request to `/api/google-calendar/status` returned the expected HTTP 401. These checks confirm that the route is present and its database readiness check fails. The endpoint does not identify the deployed commit. Live provider consent, authenticated callback, synchronization, watch notifications, and revocation require the Staging migration, Worker bindings, and a synthetic Google test calendar. Production was untouched.

## 17. Limits

Advanced recurrence rules may require edits in Google. Imports use an initial rolling window and a bounded page scan. The recovery tests cover concurrent refresh in one process and invalid grant, but do not exercise the cross-isolate lease on remote D1 or sustained HTTP 429 responses. Browser layout was verified locally in Chromium. [Verify Rooz workflow](https://github.com/ramanrohani/rooz-app/actions/runs/47646694756).

## 18. Security follow-up

Review the least-privilege scopes and test the published privacy and data-deletion terms during Google’s OAuth review. Before wider testing, check key backup and rotation procedures, watch renewal on Staging, and concurrent writes against a disposable calendar.

**خلاصهٔ فارسی:** پیاده‌سازی موجود بازیابی شد و به شاخهٔ Staging رسید. اصلاحات از حذف رویداد پس از دریافت فهرست ناقص، ثبت تکراری ارسال و بازنویسی بدون بررسی نسخه جلوگیری می‌کنند. هر ۲۸ تست `npm test` و هر هفت مجموعهٔ Chrome موفق شدند. Deploy خودکار در مرحلهٔ Wrangler متوقف شد. مسیر Google Calendar در Staging پاسخ می‌دهد، اما بررسی آمادگی دیتابیس مقدار `false` برمی‌گرداند. تأیید زندهٔ OAuth و همگام‌سازی به مهاجرت `0010`، تنظیمات Worker و رضایت حساب آزمایشی گوگل وابسته است.
