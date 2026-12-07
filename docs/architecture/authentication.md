# Authentication & Authorization

## Authentication (observed)
- Cookie-based session: `__Host-rooz_staging` (HttpOnly, Secure, SameSite=Lax) set by `lib/multiuser-auth.ts`.
- Session token is random; server stores hashed session token in D1 and validates expiry/user.
- Passwords hashed/verified with scrypt (`passwordHash`/`passwordValid`).
- Signup uses email code verification + resend/rate limits; reset/login flows also rate-limited.

## Authorization
- Server resolves current user from session cookie on each request.
- Data access must be scoped to authenticated user/couple permissions (`lib/multiuser-data.ts`, route handlers).
- Authentication does not imply authorization for partner/private data; denied cases must be tested.

## Security controls
- Origin/method checks on auth routes.
- Rate limiting for login/signup/reset paths.
- No secrets/PII in logs or responses beyond necessary user-facing errors.
- Telegram/Google/webhook endpoints validate provider-specific secrets/state where configured.

## Gaps / follow-up
- Add explicit authZ regression matrix for all sensitive resources.
- Confirm CSRF protections per state-changing endpoint and document.
- Keep branch protection and secret rotation under admin control.
