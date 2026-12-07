# Security Policy

## Reporting
Do not open public issues for exploitable vulnerabilities or sensitive data exposure.
Report privately to repository maintainers/owners with: impact, affected component, reproduction steps (synthetic data only), and suggested mitigation.

## Scope
Security-sensitive areas include authentication/session handling, multi-user authorization and data isolation, Telegram/email/webhook integrations, Cloudflare Worker/D1 configuration, secrets, migrations, and CI/CD workflows.

## Response expectations
- Triage and severity assessment based on evidence.
- Fix with least-privilege, privacy-preserving changes.
- Add regression tests where safe.
- Document residual risk and required manual configuration.

## Secrets
Never commit secrets, tokens, personal data, or production exports. Rotate exposed credentials immediately.
