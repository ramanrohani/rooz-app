# AuthZ / Privacy Regression Matrix

Evidence-based checklist for sensitive flows. Mark each case with automated test, manual test, or gap.

| Area | Case | Expected | Current evidence | Gap |
|---|---|---|---|---|
| Auth/session | Invalid/expired session cookie | 401/redirect to login, no data leak | `tests/multiuser.test.mjs`, auth route behavior | Add explicit expired-session API test |
| AuthZ | User A reads/writes User B private resource | Denied (404/403 as designed) | multiuser/data tests cover some cases | Full endpoint matrix review |
| Couple sharing | Partner sees only permitted shared fields | No private cycle notes/history leak | `tests/cycle-*.test.mjs`, cycle share logic | Add explicit denied-field assertions per API |
| Cycle privacy | Sharing off | Partner cannot access cycle summary | cycle API/tests | Verify all views/endpoints |
| Account deletion | Delete request requires auth + confirmation | Unauthorized/invalid rejected; audit/tombstone recorded | migration + account-data tests | Verify production-grade backup/ledger evidence before enable |
| Export | Export only own data | No other user/couple data | `tests/account-data*.test.mjs` | Add negative cross-user export test |
| Telegram webhook | Invalid secret/token | Rejected | `tests/telegram.test.mjs` | Keep secret rotation runbook |
| Google Calendar | OAuth state mismatch/account mismatch | Rejected; no token leak | `tests/google-calendar*.test.mjs` | Confirm env secrets/protection |
| Rate limits | Login/signup/reset abuse | 429/limited | `tests/multiuser.test.mjs` | Document thresholds/monitoring |
| Logging | Errors/auth failures | No secrets/PII/tokens in logs | code review/manual | Add automated log-scrub checks where practical |
