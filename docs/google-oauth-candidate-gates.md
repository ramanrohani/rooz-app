# Google Calendar: local Staging evidence and Production handoff

**Status: no Production claim, legal approval or OAuth submission.** Source reviewed: `ce71c328624d13848bb4ccc6d9f03bd08d6964b3`, locally combined against `a9bc5eeeb2e4953db629b630932a8f189ce11ca3`. Not evidence for a different SHA, a current Google Console project or live service. No real account, access token, mailbox, user data or external provider is required for these tests.

## Do not merge the stacked branches wholesale

- PR #52 (`b0b8c88`, four commits over `b39841d`) covers the OAuth handoff, launch checkpoint and bilingual policy rendering/tests. Its two new documents match the original candidate byte-for-byte; the present working patch corrects the older handoff.
- PR #58 (`bf73041`, eight further commits) adds bilingual legal changes and two audits. The local integrated branch already includes the wording and auditing work, with later changes for consent, Google event suppression, online-only partner access and the unverified support mailbox. The last upstream test refactor uses an anchor-set helper; the candidate performs the same exact permissions-URL check inline for both languages. Its enforcement is present, even though its historical commit is not an ancestor.
- Do not reopen, mass-merge or close either PR merely on this local finding. A protected remote equivalent, CI and release review are separate evidence.

## Source and test boundaries

| Area | Evidence on this candidate | Not proved |
|---|---|---|
| OAuth | `lib/google-calendar.ts`: explicit connect, two Calendar scopes (calendar list read + event access), PKCE, session-bound state, exact HTTPS callback, protected server-side tokens. Mocked OAuth/sync tests cover consent flow, wrong session, expired state, scope/error handling, reconnection, unauthorized partner, normal import/export and disconnect. | Provider consent approval, real refresh, account access, encryption of all imported content or end-to-end encryption. Granting the combined scopes is distinct from enabling synchronization for selected calendars. |
| Visibility | Tests cover busy-only partner projection stripping private fields, explicit creator export of a shared item, unlinking partner access, excluded cycle records, no Telegram details or times for recognizable Google-origin entries and suspended sync. Separate consent tests cover withdrawal and self-erasure. | Universal containment of historical copies that lost their origin marker on older builds, or recall of already delivered items. Do not assume offline partner access is allowed. |
| Recovery | Synthetic account-deletion tests cover fail-closed storage failures, interrupted purge and an isolated restore. | Live backup completeness or independent key escrow; never use tests as real provider recovery evidence. |
| Worker route | `worker/index.ts` gates multiuser requests on `APP_ENV === 'staging'`. The callback cannot be enabled on this exact code by simply adding Production configuration. `lib/staging-health.ts` counts tables and calls `checkGoogleBindings`; a synthetic dummy client with valid shapes can show Google-ready with zero Google calls. | Production login, callback, real sync, or Google verification. Do not disguise Production as Staging. |

## One consolidated handoff (do not repeat earlier decisions)

1. **Engineering, before owner action:** identify the actual protected Production SHA, review Production routes and isolated databases/keys. Reconcile this candidate deliberately. Confirm signed-out pages and exact callback destinations; test the declared scope, retention and sharing boundaries against the final build. In particular resolve legacy provenance, provider access, processing locations, admin access/auditing and the material-policy-change flow. Keep draft flags until review, and do not release the Staging Worker as Production.
2. **Owner and operational evidence:** domain control for the correct Google project, actual service/provider eligibility for the operation, legally approved final bilingual text/operator identity, a monitored support mailbox demonstrably receiving/replying, matching branding, and a **dedicated** Production client. No need to resend the domain name, chosen mailbox, age threshold or draft escrow secrets. Never put passwords, API keys, customer events or recovery materials in the evidence.
3. **Only after target selection and explicit authorization:** use one dedicated test account and synthetic calendars/events on the approved origin. Record consent, scopes, grant/deny, exact callback, chosen calendar and modes, sample sync, disconnect and revocation path. Confirm no delivery to real partners or other services. If Google's current console requests verification, review the current requirements and submit the approved package there. Record Google’s actual outcome separately; publication/submission does not by itself mean approval.

The deadline for a development review cannot waive any gate above.
