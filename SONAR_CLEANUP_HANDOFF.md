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
| B | `app/calendar-app.tsx` L154 button type | Pending |
| B | `app/couple-settings.tsx` L21 floating promise | Pending |
| B | `app/day-timeline.tsx` L19 `Number.parseInt` | Pending |
| B | `app/feature-panels.tsx` L18 button type | Pending |
| B | `app/feature-panels.tsx` L30 button type | Pending |
| B | `app/personal-tasks.tsx` L43 button type | Pending |
| B | `app/telegram-settings.tsx` L7 floating promise | Pending |
| C | `lib/features.ts` L102 first regex performance finding | Pending |
| C | `lib/features.ts` L102 second regex performance finding | Pending |
| C | `lib/multiuser-auth.ts` L77 regex performance | Pending |
| C | `lib/multiuser-data.ts` L7 `Number.isNaN` | Pending |
| C | `lib/telegram-quick.ts` L35 regex performance | Pending |

## Checkpoint A

The unauthenticated SonarCloud issue API returned HTTP 200 with zero records for the five exact keys. The project branches API returned HTTP 404 for `ramanrohani_rooz-app`. The reports' filenames, rule IDs and data flows remain unverified. Each issue requires an authorized SonarCloud issue record or export before it can be classified or tested. No Group A code was edited and no test applies to this documentation checkpoint.

Modified files: this handoff. Checkpoint commits can be identified by their `Checkpoint A`, `Checkpoint B`, and `Checkpoint C` subjects in the dedicated branch history.

Next action: implement and test Group B while authorized issue records are unavailable.

## Release restrictions

Keep work on the dedicated branch and use mocked external services. Do not merge, deploy Workers, apply migration 0011, activate account deletion, change Cloudflare secrets or production, modify user data or sessions, bypass branch protection, or force-push. Independent encrypted backup readiness for account-deletion records remains a separate release blocker.
