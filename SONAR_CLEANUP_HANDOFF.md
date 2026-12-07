# SonarCloud cleanup handoff

Tracking issue: #27. Branch: `fix/sonar-security-reliability-cleanup`. Base: staging merge `87fd767` (PR #33).

## Checklist

| Group | Finding | Status |
| --- | --- | --- |
| A | `AaIsbrzw44peyagzDWXI` at L57 | Blocked |
| A | `AaIsbrzw44peyagzDWXH` at L100 | Blocked |
| A | `AaIsbrzw44peyagzDWXF` at L104 | Blocked |
| A | `AaIsbrzw44peyagzDWXG` at L189 | Blocked |
| A | `AaIsbrzw44peyagzDWXJ` at L190 | Blocked |
| B | `app/calendar-app.tsx` L154 button type | Fixed locally |
| B | `app/couple-settings.tsx` L21 floating promise | Fixed locally |
| B | `app/day-timeline.tsx` L19 `Number.parseInt` | Fixed locally |
| B | `app/feature-panels.tsx` L18 button type | Fixed locally |
| B | `app/feature-panels.tsx` L30 button type | Fixed locally |
| B | `app/personal-tasks.tsx` L43 button type | Fixed locally |
| B | `app/telegram-settings.tsx` L7 floating promise | Fixed locally |
| C | `lib/features.ts` L102 first regex performance finding | Pending |
| C | `lib/features.ts` L102 second regex performance finding | Pending |
| C | `lib/multiuser-auth.ts` L77 regex performance | Pending |
| C | `lib/multiuser-data.ts` L7 `Number.isNaN` | Pending |
| C | `lib/telegram-quick.ts` L35 regex performance | Pending |

## Checkpoint A

The unauthenticated SonarCloud issue API returned HTTP 200 with zero records for the five exact keys. The project branches API returned HTTP 404 for `ramanrohani_rooz-app`. The reports' filenames, rule IDs and data flows remain unverified. Each issue requires an authorized SonarCloud issue record or export before it can be classified or tested. No Group A code was edited and no test applies to this documentation checkpoint.

Modified files: this handoff. Pushed as `0234408`.

## Checkpoint B

Modified `app/calendar-app.tsx`, `app/couple-settings.tsx`, `app/day-timeline.tsx`, `app/feature-panels.tsx`, and `app/personal-tasks.tsx`, and `app/telegram-settings.tsx`. Form actions remain submit controls and the planner result remains a standalone action. Invitation acceptance awaits its existing error-handling and loading path. Initial, focus, poll, and manual Telegram checks route rejections to the existing Persian status message. Hex parsing retains radix 16.

Targeted checks passed: `mobile-layout`, `solo-ui`, and `ui-browser` (70 rendered page and viewport combinations). The browser test used locally installed Chrome with mocked API routes.

Next action: implement Group C and run its targeted tests. SonarCloud issue-level verification is pending for all changes.

## Release restrictions

Keep work on the dedicated branch and use mocked external services. Do not merge, deploy Workers, apply migration 0011, activate account deletion, change Cloudflare secrets or production, modify user data or sessions, bypass branch protection, or force-push. Independent encrypted backup readiness for account-deletion records remains a separate release blocker.
