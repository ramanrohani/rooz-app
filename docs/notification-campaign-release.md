# Notification and campaign release notes

This branch is for Roozama Staging at **therealraman.shop**. Its default release behavior leaves the new feature flags unset.

## Migrations and recovery

| Migration | Purpose |
| --- | --- |
| 0017_notifications.sql | Account history, preferences, and the calendar reminder projection |
| 0018_push_devices.sql | Session-bound device registrations, durable delivery claims, and source-edit invalidation |
| 0019_notice_sources.sql | Assigned tasks, milestones, Smart Goal sessions, and session expiry index |
| 0020_notice_activity.sql | Indexed digest checks and preferences |
| 0021_campaigns.sql | Campaigns, recipient receipts, cover images, provider tracking, and push job priority |

Apply these additive D1 migrations in order only to the approved Staging database. Take a Staging backup and follow the existing independent deletion ledger runbook before restoring any snapshot. Recipient, notice, device, and preference rows use account or session foreign keys. Accepted calendar events are independent user records and remain after campaign cancellation. The existing account deletion flow can cascade the new account-owned rows. Test recovery against a disposable migrated fixture before enabling flags.

To pause outbound delivery, turn off WEB_PUSH_ENABLED and CAMPAIGN_TELEGRAM_ENABLED. To stop campaign processing and Campaign Center access, turn off CAMPAIGNS_ENABLED. To pause the entire new feature, turn off NOTIFICATIONS_ENABLED. Leave the additive migrations in place when rolling back the Worker. Confirm that existing Telegram and Google scheduled jobs still run after the rollback.

## Worker configuration

| Setting | Role |
| --- | --- |
| NOTIFICATIONS_ENABLED | Enables the authenticated inbox and reminder processing |
| WEB_PUSH_ENABLED | Enables registration and Web Push delivery |
| VAPID_PUBLIC_KEY | URL-safe base64 uncompressed P-256 public key |
| VAPID_PRIVATE_KEY | URL-safe base64 P-256 secret scalar, stored as a Worker secret |
| VAPID_SUBJECT | Contact URI in mailto format |
| PUSH_ENCRYPTION_KEY | Independent 32-byte encryption key stored as a Worker secret |
| CAMPAIGNS_ENABLED | Enables Campaign Center and campaign fanout |
| CAMPAIGN_TELEGRAM_ENABLED | Enables the Telegram campaign channel using the existing Staging bot |
| CAMPAIGN_TEST_USER_ID | Dedicated Staging test account ID for the test-delivery action |

The existing DB binding, Staging origin, Cron and Telegram secrets cover the remaining infrastructure. The Staging Wrangler config sets keep_vars to false. Include approved non-secret values in the reviewed Staging release configuration before a subsequent deploy. Keep private keys in Worker secrets. VAPID rotation requires browsers to register with the replacement public key.

## Delivery and resource limits

Personal projections process at most 24 due calendar/task records, 48 eligible goal recipients and 12 digest candidates per Cron. The default 15-minute grace window skips stale personal reminders. Quiet hours suppress Web Push and usually suppress short-window Telegram reminders. Telegram snoozes and cycle reminders can be reconsidered within their existing availability windows. In-app entries persist independently of external provider outcomes. Active Web Push devices are capped at eight per account. Push uses an allowlisted, encrypted endpoint and sends a zero-payload wake-up. The service worker checks the current session before showing a generic preview.

Campaign fanout checks 40 accounts per Cron and prioritizes personal push work. The table assumes all scanned accounts are eligible and one provider subscription per account. D1 changes include the recipient and notice insert, with a third enqueue row for each push device. Index maintenance, eligibility reads, preview counting, claims, retry updates, and retention can add to these estimates. The figures exclude existing Cron work and platform pricing. Targeted cohorts can require scanning more accounts than they reach. Selected-user campaigns query their ID list directly.

| Eligible accounts | Fanout invocations, approximately | Base D1 inserts | With one push device each | Push drain at eight requests per minute |
| ---: | ---: | ---: | ---: | ---: |
| 100 | 3 | 200 | 300 | 13 minutes |
| 1,000 | 26 | 2,000 | 3,000 | 125 minutes |
| 10,000 | 251 | 20,000 | 30,000 | 1,250 minutes |
| 100,000 | 2,501 | 200,000 | 300,000 | 12,500 minutes |

Telegram campaigns process up to six recipients per invocation. Device count, expiration, quiet hours, queued personal work and provider limits affect completion time. Provider acceptance measures request outcome. Ambiguous responses are recorded separately and have no automatic replay. Web Push honors a bounded 429 backoff. Campaign cancellation gates pending provider requests. Published receipts and accepted user events may persist.

## Approval and device verification

1. Approve remote Staging migrations after reviewing the schema and rollback procedure.
2. Approve Staging Worker secret configuration and register a dedicated synthetic recipient. Keep outbound flags disabled until the controlled provider test.
3. Approve the Staging deployment and enable the desired flags in stages. Verify login, reminders, admin MFA, and account deletion continuity after each activation.
4. Verify a fresh iOS Home Screen installation, Android Chrome, desktop Chromium and Firefox against the dedicated synthetic account. Exercise permission denial, revoked permission, multiple registered devices, a sleeping device, notification click routing, badge reset, logout, a second-account sign-in, quiet hours, virtual keyboard resizing, touch-wheel snapping, and safe areas.
5. Approve merge separately after the PR gates pass.

## Remaining limits

- Browser checks use emulated viewports and synthetic users. Provider checks are mocked. Physical-device delivery timing, actual provider compatibility and lock-screen behavior require the approved Staging device pass.
- The calendar event contract uses Tehran wall time. Campaign publication supports a selected time zone and rejects ambiguous or nonexistent wall times. Suggestions use Tehran event times and date-only all-day semantics. Acceptance requires a connection for the server-owned idempotency receipt.
- Personalized templates and explicit per-source customization are strongest for calendar events and existing personal tasks. Goal, anniversary and digest schedules use their configured or documented defaults. Campaign history is bounded to the most recent 100 records in the console.
- Large campaigns use coarse throttling and estimates. Review the scheduled expiration for the configured channels and intended recipient count.
