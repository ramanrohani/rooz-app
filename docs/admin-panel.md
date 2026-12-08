# Roozama administration

## Progress

- Phase 1. Dedicated Staging worktree based on `dd7cbdb`. Separate administrator accounts, password and authenticator MFA, session controls, and a deny-by-default Worker router.
- Phase 2. Dashboard and user APIs, hourly population snapshot, registration history from migration time, and audited suspension and session revocation.
- Phase 3. Feedback support intake, triage and private attachments now use the dedicated admin boundary. Health combines passive observations with existing Staging readiness checks.
- Phase 4. Pending.
- Phase 5. Pending.

## Staging bootstrap

After Staging migration approval, apply the additive migration through the existing Staging D1 procedure. Generate a unique 32-byte key and store its 64-character lowercase hex representation as the Staging Worker secret `ADMIN_TOTP_KEY`. Keep an offline copy in the operator's password manager. The panel is disabled until this secret is present. It only serves the configured Staging origin.

From a private interactive terminal, make the same secret available to the provisioning process and run `node deployment/admin-provision.mjs ADMIN_HANDLE super OUTPUT.sql`. Store the generated password in a password manager. In the administrator's authenticator, add the displayed key as time-based with SHA-1, six digits and a 30-second period. Use a separate authenticator device where possible. The script creates a local SQL file containing a password verifier and encrypted MFA seed. Apply it to the approved Staging D1 through the operator's authenticated Cloudflare session and remove the temporary file. Provision each administrator individually and deliver enrollment secrets securely. Public Roozama credentials have no administrative role.

Use `/admin` on the configured Staging origin. Sessions expire after eight hours or 30 minutes of inactivity. Sensitive actions require both factors from the preceding five minutes and a separate confirmation. Each authenticator code is accepted once. Wait for the next code after signing in if another MFA prompt appears.

For a lost device, disable the affected identity and provision a replacement through the operator runbook. Role, enablement, password verifier and MFA seed changes revoke that administrator's sessions. Keep a second independently enrolled Super Admin for recovery. TOTP can be phished. A separately managed phishing-resistant Cloudflare Access policy can add a perimeter control if it covers every admin route and API.

## Metrics and user management

The dashboard uses UTC dates and Monday-start weeks. Today, week and month are calendar periods. Registration counts include accounts created since migration 0014. Older accounts have no reliable registration timestamp. The migration day is partial, and earlier dates show no data. Total, verified, active Couple memberships and connected Telegram and Google accounts come from an hourly snapshot. Solo counts accounts without an active Couple membership. Pending feedback includes unexpired New, In Review, Needs Info and In Progress reports.

User pages return at most 25 results plus a cursor. Name, ID and authorized email search use literal prefixes. Suspensions atomically revoke sessions and block new session creation in D1. Restoration returns access through the ordinary sign-in flow. Existing connected background integrations retain their settings.

## Feedback and health

The previous email and Roozama user-ID allowlists no longer authorize feedback access. Use a separately provisioned Super Admin or Support account. Existing reports, screenshots and GitHub issue references stay in place. Report owners retain access to their own unexpired screenshots. GitHub issue creation is reserved for Super Admin, requires fresh MFA and explicit approval, and keeps the existing sanitized preview. The old settings console has moved to the administration panel.

Health samples existing Cron job completion every five minutes and runs the local Worker and D1 readiness checks every fifteen minutes. Email and Telegram webhook observations come from existing traffic. There are no synthetic provider requests. A completed job measures its execution and may not reflect individual provider errors handled within that job. A missing observation is Unknown. The seven UTC-day failure rate uses recorded samples, and application exceptions are shown as counts. Worker and D1 status require the Worker and D1 to serve the dashboard.

## Audit threat model

The application never accepts audit event content from a client. Records contain administrator ID, a fixed action, a bounded target ID, outcome and timestamp. Successful sensitive writes and their audit entries use one D1 batch. The D1 triggers prevent edits and deletion within 365 days. The Worker and a privileged Cloudflare/D1 operator are inside the trust boundary. A database owner could restore a snapshot or change the schema, so use an independent log export if tamper evidence against operators is required. Avoid exporting feedback text, credentials, tokens or IP addresses.

The TOTP algorithm uses the [RFC 6238](https://www.rfc-editor.org/info/rfc6238/) 30-second profile and rejects replay with an atomic counter update.
