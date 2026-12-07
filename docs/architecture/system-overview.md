# System Overview

## Summary
Rooz is a Persian-first (RTL) calendar/planner web app with optional multi-user/couple features, Telegram/Google Calendar integrations, and Cloudflare Worker + D1 deployment.

## Runtime architecture (observed)
- **UI**: Next/Vinext-style React app in `app/` (`calendar-app.tsx`, feature panels, onboarding/settings pages).
- **API routes**: `app/api/*` (auth, calendar/data, telegram, etc.) calling domain/data helpers in `lib/`.
- **Domain/data**: `lib/multiuser-auth.ts` (sessions/auth/rate limit), `lib/multiuser-data.ts` (authorized data access), calendar/goal/cycle/google/telegram modules.
- **Persistence**: Cloudflare D1 binding `DB` (see `deployment/wrangler.staging.json`), schema in `db/schema.ts`, SQL migrations in `drizzle/` and `staging-migrations/`.
- **Integrations**: Telegram webhook/bot helpers, Google Calendar OAuth/sync, email via Resend/Mail API keys.
- **Deployment**: Cloudflare Worker (`rooz-staging`) via GitHub Actions manual workflow.

## Boundaries
```mermaid
flowchart LR
  Browser[Browser/PWA UI] --> API[Worker API routes]
  API --> Auth[Auth/Session/AuthZ]
  API --> Domain[Domain logic in lib/]
  Domain --> DB[(Cloudflare D1)]
  Domain --> Google[Google Calendar API]
  Domain --> Telegram[Telegram API/Webhook]
  Domain --> Mail[Email provider]
  GH[GitHub Actions] --> CF[Cloudflare staging deploy]
```

## Key risks
- Data isolation/authZ regressions (multi-user/couple).
- Secret/config drift across GitHub/Cloudflare.
- Migration safety (D1 forward-only in production).
