# Task 02 — Staging Telegram reliability diagnosis

Date: 2026-12-05. Scope: `feature/multiuser-staging`, `rooz-staging`, `therealraman.shop`. Production (`raman.life`) was not changed.

## Status

**P0 unresolved. Do not declare the bot restored.** The running Worker, Telegram bot identity and authorized test chat cannot be inspected with the credentials available in this environment. No webhook was changed, no updates were discarded, and no message was sent to a user.

## Confirmed findings

1. The repository's Staging transport is **minute-based `getUpdates` polling**, not a webhook. `deployment/wrangler.staging.json` sets `* * * * *`; `worker/index.ts` invokes `runTelegramMulti` from `scheduled`; `lib/multiuser-telegram.ts` calls `getUpdates` and processes updates sequentially. This architecture cannot satisfy a normal 1–2 second interactive response target. It gives up to roughly one minute of initial queue wait before processing, plus any backlog or retry delay. The registered live webhook URL remains unverified.
2. Latest branch commit `8020754daaf939f623c5a8a70f79bccbe0cda9e0` did **not** deploy through the normal workflow. [Deploy run 47519437079](https://github.com/ramanrohani/rooz-app/actions/runs/47519437079) passed install, verification and build, then Wrangler failed because GitHub Actions did not provide `CLOUDFLARE_API_TOKEN`. The public response check was skipped. Earlier recent deploy runs 12–14 also failed. The actual deployed revision is unknown.
3. The current poller holds a D1 lease, processes at most four batches of 50 updates per Cron, and advances the durable offset only after each handler completes. On failure it retains the offset. One failed update can delay subsequent updates; the exact live failure is unverified. The November 23 recovery report records an earlier 146,528 ms last-message lag and a callback recovery patch, but those are historical samples, not current latency measurements.
4. Both callback handlers first look up the account in D1 and apply a D1 rate limit before awaiting `answerCallbackQuery`. A delayed poll can leave the query expired before this point. The Telegram API call has a 10 second timeout. These are code-path observations; no live p50/p95 evidence is available.

## Live diagnostics

| Item | Result |
| --- | --- |
| `getWebhookInfo`, registered URL, pending update count, last error/time, allowed updates | Not obtainable without the Staging bot credential or an authenticated Cloudflare execution path. No token was read or printed. |
| Webhook HTTP status/latency | No webhook route exists in this source version. Live registration state is unverified. |
| Worker logs/exceptions, D1 availability, bindings, secrets, recent deployed revision, execution limits | Not obtainable: local Wrangler is unauthenticated; no Cloudflare access is available. Source config declares D1 binding `DB` to `rooz-staging` and requires `TELEGRAM_BOT_TOKEN`. This does not prove live bindings. |
| Telegram API connectivity | Not measurable from this sandbox. |
| Staging HTTP | Five direct HTTPS probes failed to connect from this sandbox. The web fetch tool could not open `/` or `/health`. This is not proof that the public service is down. |
| Bot credential and webhook isolation from Production | Not verified. No webhook migration or reconfiguration is safe until both bot identities are checked. |
| Cron | Source config: every minute. Actual live trigger is unverified. |

## Processing lifecycle and latency

Source path: Telegram queue → minute Cron → Worker → D1 lease/offset → `getUpdates` → private-chat/account authorization → assistant or quick handler → D1 draft/event writes → Telegram API → user. The current source has no Telegram webhook endpoint. API and update timings are logged by the poller, but live logs are unavailable. Before/after p50 and p95 for queue wait, D1, Worker, callback acknowledgment, Telegram network and user-visible response: **not measured**. Historic last-message lag of 146,528 ms is not a percentile or end-to-end response measure.

## Fixes and safeguards

No application change was made because the required live diagnosis, Staging bot identity, and Production credential isolation have not been established. Migrating to a webhook or acknowledging updates through a new transport now could cause loss or duplicate processing. Existing atomic draft consumption, ordered offset retention, delivery claims, opt-in and access checks were left intact. Unrelated local untracked files were not modified.

## Verification and deployment

No authorized Staging test chat was supplied, so `/start`, buttons, event creation, reminders and live latency were not tested against real Telegram. No new code was deployed. Branch head remains `8020754daaf939f623c5a8a70f79bccbe0cda9e0`; Task 02 implementation commit: none. Production was not accessed.

Local gates on the unmodified application source: `npm run typecheck` passed; `npm run lint` passed with 0 new errors, 189 baseline errors and 40 warnings; `npm run build` passed. `npm test` had 17 passing and 6 failing files. `tests/telegram-recovery.test.mjs` and `tests/telegram.test.mjs` passed. The six failures (`cycle-milestones`, `cycle-reminders`, `cycle-sharing`, `goals`, `reminder-dispatch`, `solo-pages`) were esbuild fixture failures on this Windows sandbox: `Cannot read directory "..": Access is denied` and `Could not resolve "./lib/period-cycle.ts"`. They are not evidence of a live Telegram failure. CI verification on the latest branch head passed its test/build job, but the overall workflow failed on CodeQL; SonarCloud also failed. No CI or security gate was bypassed.

`npm run test:browser` had 0 passing and 6 failing files in this sandbox. The esbuild fixture could not read `..` and resolve `react-dom/client`, local app modules or `react/jsx-runtime`. This is an environment/build-fixture failure before browser assertions, not a completed browser regression check. The project requires Node 22 or newer; this local runtime is Node 26.13.0, whereas the GitHub workflow uses Node 22.22.0.

## Remaining work to restore service

Restore read access to Staging Worker configuration/logs/D1 and safely run `getMe`/`getWebhookInfo` for both Staging and Production bots without exposing tokens. Record pending count, last error and deployed revision. Obtain an explicitly authorized Staging test chat and capture live stage timings. Then implement the confirmed transport/failure fix with durable update handling, run the full regression suite, and deploy through the existing CI workflow after its Cloudflare credential is restored. Verify the deployed revision and live interactions before closing this P0.
