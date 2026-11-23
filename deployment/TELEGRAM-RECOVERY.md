# Telegram recovery checkpoint — 2026-11-23

Scope: feature/multiuser-staging, rooz-staging Worker and D1 only.
D1 ID: 025e94e3-8371-4dd3-8d61-b5f32070f355. No migration required.

## Reproduced defect and correction

A failed answerCallbackQuery used to abort both callback handlers before the
business action. With an expired-query HTTP 400 fixture, a valid save left zero
records. The poll loop then swallowed the failure, retained the offset and
incorrectly updated last-success/cleared last-error. A stale callback could
therefore block later updates on subsequent Cron runs.

Acknowledgement failures now cannot gate authorized actions. Real processing
failures retain the offset, preserve transactional drafts and report failure.
Notices normally delivered as callback toasts fall back to a private message.
A rate-limited failure notice explains retry without falsely claiming no write.
API/update/persistence timings exclude payloads, credentials and user details.
Quick previews and shared invitation dates reuse the Persian date formatter.
Authenticated /api/telegram exposes transportVersion=callback-recovery-v1.

## Validation

- tests/telegram-recovery.test.mjs: real SQLite, mocked Telegram HTTP; expired
  callback and network failure, save/edit/cancel/back, retry after D1 rollback,
  delivery failure after commit without duplicate insertion, ownership/expiry,
  Tehran day boundary, Persian preview, authenticated calendar API readback.
- tests/multiuser.test.mjs: passed; dated parser fixtures now use explicit base
  dates and the wizard fixture uses tomorrow, avoiding wall-clock expiry.
- TypeScript, staging guard, 20 unsafe-config regression cases and build: passed.
- Legacy tests/telegram.test.mjs cannot finish: pre-existing missing fixture
  deployment/telegram.sql. Production implementation was not edited.

## Live evidence and limitations

Before this patch, authenticated Staging diagnostics showed offset 776151200,
lastPollAt 2026-11-23T01:31:37.279Z and lastMessageLagMs 146528. On resumption,
offset advanced to 776151203 and lag was 32559 ms. These are last-message lag
samples, NOT mean response latency or proof of the precise live failure.

Current transport is one-minute Cron polling. No reset, queue purge, transport
migration, secret change or Production write was performed. Independent bot
credentials have not been verified, so webhook/poller topology is unchanged.
Cloudflare credentials/log access are unavailable in the execution environment.
Telegram Web presents a login screen; no authenticated test Telegram session is
available. Real Telegram -> Staging D1 -> rendered calendar E2E, token isolation
and sub-two-second response time remain unverified. Use the new safe timing/error
logs with an authorized test callback to determine the remaining live cause.
