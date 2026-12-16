# Legal and privacy hardening — owner review required

Status: **DRAFT — not authorized for publication or Google OAuth submission**.
Stacked on PR #52 (feat/google-oauth-public-launch-readiness). This work changes only policy text and rendering regression tests. It does not change consent, integrations, account handling, encryption or production configuration.

## Scope

- Bilingual privacy, terms, support and deletion pages.
- Distinguish Google calendar-list data, event content, invitation status and synchronization metadata.
- Clarify partner visibility (busy by default, details if explicitly enabled), local retained copies, best-effort revocation, and separate token versus event protection.
- List named infrastructure and optional delivery integrations without asserting unverified data routes or transfer locations.
- Add acceptable-use, ownership, scheduling limitations, privacy-request and consent-change language.
- Preserve existing OAuth scopes, Limited Use link, existing retention disclosures and draft status.

## Evidence reviewed

- lib/public-policy-copy.json and lib/public-pages.ts on PR #52; docs/google-oauth-verification.md and docs/public-launch-checkpoint.md.
- lib/google-calendar-events.ts, normalizeGoogleEventToRooz (lines 432–545): title, combined description/location notes, times, recurrence, own invitation status, privacy-preserving default and initial zero-minute reminder.
- lib/google-calendar.ts: calendar list storage (around lines 543–567), event mappings, purgeUserGoogleCalendarData (around lines 2070–2153), disconnect endpoint (around lines 2892–2948): local sync disabled, channels and token revoked best effort, local records retained or removed.
- Official Google user data policy: https://developers.google.com/terms/api-services-user-data-policy
- Google privacy policy verification guidance: https://support.google.com/cloud/answer/13806988?hl=en
- Structure references only (no copied policies): https://www.todoist.com/privacy, https://reclaim.ai/privacy, https://www.sunsama.com/privacy

## Open technical verification — do not publish until resolved

1. Trace imported Google event title/notes/availability through Telegram, Web Push, email, feedback attachments, exports, shared-event views and offline replay. Document exactly which recipients receive which fields, and under what explicit user actions. If a data path lacks required disclosure, consent or policy compliance, fix it before submission. Initial reminder_minutes=0 alone does not establish that subsequent edits cannot enable external delivery.
2. Review admin roles, support access, diagnostic logs, backup access and provider access to Google user data. Confirm actual access restrictions and permitted exceptions; document the precise human-access conditions. Do not assert that humans cannot access data or that all data is encrypted end-to-end.
3. Review encryption at rest and in transit for content versus tokens, all Google-derived copies (including retained copies and archived/shared records), cleanup jobs, offline storage and backup expiry. Check that retained copies remain subject to the applicable Google data use requirements. Confirm retention windows with actual environment configuration.
4. Determine whether imported events or their derivatives can reach partners or other external services beyond the busy-only default, and ensure consent and in-product notices cover each actual transfer. Confirm behavior of explicit details visibility, connection changes and account deletion.
5. Verify data recipients and processing locations, Cloudflare/Resend/Telegram/push provider arrangements, security and legal disclosures. Do not guess international transfer safeguards or legal entities.
6. Verify that existing disclosures about analytics, reminders, health data, export, deletion ledger and cookies remain correct on the eventual merged revision, including PR #54.
7. If Google data types or purposes change, implement required in-product notice and renewed consent before accessing/using that data; the new text is not proof that this mechanism is implemented.
8. Check current scopes against production features and review incremental authorization if necessary.

## Owner/legal decisions — not guessed

- Legal operator name, contact address and monitored support/privacy email; responsible data controller.
- Applicable jurisdiction, governing law, dispute process, consumer rights and liability limitations (including mandatory rights).
- Minimum age, child data and special-category/health data legal basis; consent and withdrawal rules and any additional requirements for relevant markets.
- Lawful processing bases, applicable user rights (access, correction, deletion, restriction, objection, portability and complaint), international transfer safeguards and any required regulator contact.
- Suspension, notice and appeal, terms change notices, effective date, and future payment terms only if applicable.
- Confirm all statements, remove draft notices only after written approval, then configure public domain and support channel.

## Release gates

- Review stacked diff; reconcile with latest PR #52 and Staging before merge. PR #52 previously had a failing Verify Rooz check; do not bypass or weaken gates.
- Run typecheck, lint, targeted public-page tests, full Verify Rooz, CodeQL, SonarCloud and migration smoke as applicable.
- Verify public unauthenticated HTML pages, both languages, visible policy links, domain/branding, contact email, and in-product Google disclosures on the actual approved domain.
- No merge, deployment, migrations, OAuth console changes, provider setup, or Google submission authorized by this draft.
- Independent legal review is particularly important for cycle and other sensitive health data. Separate additional public security/subprocessor pages are optional and should follow verified facts, not placeholders.

Verification in this cloud-edit session: JSON parsed and bilingual section structure checked before commit. Rendering tests added; runtime/CI results must be checked separately. No live provider or authenticated browser audit performed.
