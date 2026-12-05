# Roozama UI/UX stabilization sprint report

Date: 2026-12-05. Branch: `feature/multiuser-staging`. Base revision: `59ac84a` (the latest Cycle Tracker form fix). Production and Cloudflare configuration were untouched. The pre-existing untracked `.vscode/`, `Rooz-Finalize.*`, `docs/universal-liquid-glass/`, `rooz-app/`, and `universal-liquid-glass-report.md` were preserved.

## 1. Executive summary

The branch now hides the partner cycle card without authorized consent, restores the existing stored mood sharing flow, removes private Smart Goal session metadata from partner calendar responses, corrects future availability boundaries, and improves the requested Goals, Our Time and My Day controls. Local unit, typecheck, lint and build gates pass. Five of six Chromium browser suites pass with local Chrome. The Cycle Tracker browser suite still fails its exact button-position assertion after ending a period; the form itself was not modified. WebKit and authenticated live Staging verification were unavailable. This branch is not ready to claim a fully verified public beta.

## 2. Status by phase

| Phase | Status | Evidence / remaining limit |
| --- | --- | --- |
| 1 Partner cycle | Implemented, locally verified | Null consent produces no card or gap; server query requires active space, both current members and space-bound consent. Existing revocation/reconnect tests pass. |
| 2 Mood sharing | Restored, locally verified | Original `moods` record action and labels reused; selectable emoji card and partner mood display in Couple Mode. UI browser checks visibility/selection. Live partner delivery was not checked. |
| 3 Mutual free time | Improved, partially verified | The shared planner now includes scheduled goal sessions. `freeSlots` rounds today's lower bound forward in Tehran, including seconds, and tests overlapping/adjacent busy ranges. Labels distinguish unregistered time from announced availability. A full end-to-end audit of every dashboard and historical route remains. |
| 4 Partner reminder | UI implemented | Compact RTL secondary action in the timeline. Existing send endpoint unchanged. No real Telegram message sent; mocked response path remains. |
| 5 Goal form | Implemented, locally verified | Hours/minutes convert to existing minute storage, including Persian digits; edit initializes both fields. Preset and custom session lengths, collapsed advanced controls and Jalali picker retained. Chrome checks create/edit at mobile widths. |
| 6 Goal cards | Implemented, visually inspected | Focus dominates; Edit and Manual Scheduling remain secondary. Pause Goal and manual progress are under More; timer pause stays visible. Metrics, deadline, forecast and sessions remain. |
| 7 Focus timer | Implemented, locally verified | Short sessions close without progress; 60+ seconds use existing rounding policy. Paused time is accumulated separately; a stable persisted entry ID allows idempotent retry. Unit tests cover 0, 6, 30, 59, 60 and 61 seconds; browser covers short and 60-second completion after reload. Failed-request and double-click browser simulations remain. |
| 8 Suggested sessions | Implemented, visually inspected | Accept uses shared `.primary` theme styling and a 44 px target; Reject is secondary. |
| 9 My Day | Implemented, visually inspected | Goals summary is after daily events and before Shared Space, conditional on feature preference. Solo layout has no shared-space gap. |
| 10 Mobile UI | Targeted fixes; broader audit incomplete | Checked key pages and modals in Chromium. Compact reminder, mood grid, goal actions and dialog controls updated. Other application pages need a dedicated complete visual pass. |
| 11 Appearance | Local Chromium pass; platform limit | Twelve themes × Normal/Glass × nine viewport widths passed the appearance suite after fixing its CSS loader. Native iOS 16 Safari/WebKit, autonomous lighting hardware and screen-reader rendering were unavailable. |
| 12 Reliability/accessibility | Partially verified | Loading/disabled feedback and retry paths improved for affected actions. Native inputs, `aria-pressed`, status messages and touch targets used. Formal screen-reader and keyboard-only audit remains. |
| 13 Regression tests | Partial gate | Typecheck, lint, unit and build pass. Five Chromium suites pass; Cycle Tracker browser geometry assertion fails. WebKit executable absent. |
| 14 Visual verification | After screenshots captured | Six 390 px screenshots below were inspected. Before screenshots were not captured. Other requested theme screenshots and authenticated live Staging visuals remain. |
| 15 Delivery | Committed and pushed; deployment not attempted | Implementation `5dec0c9`, report `c06a687`/`be9a84a`, and privacy follow-up `49fc8a2` reached `origin/feature/multiuser-staging` by normal push. No deployment or live verification was attempted. |

## 3. Confirmed root causes

- `PartnerCycleCard` rendered a placeholder when the authorized summary API returned `null`. Its query already tied consent to a space; an explicit active-space/current-viewer condition was added.
- The mood record API and state still existed, but no mood-sharing component was rendered on Our Time.
- Both calendar API paths masked private event titles and notes but still returned color and other event metadata to the partner. Busy responses now retain only identity, time and recurrence fields required to draw the schedule, with neutral presentation values.
- Natural-language shared-time search received calendar records without scheduled goal sessions. The Today search boundary formatted only hours and minutes, so a slot at the same minute could already be in the past.
- The focus timer blocked all sessions below a rounded minute and lost active elapsed time when paused.
- The Goals form required minute arithmetic and its first hours/minutes implementation coupled input values to the stored number, causing Persian-digit edits to reset. Independent field state and code-point digit conversion fixed this.
- Browser test harnesses removed CSS with a semicolon-based import regex. The font URL contains semicolons, so the rule also removed root design tokens. The harness now removes the complete import line.

## 4. Implemented fixes

The current partnership and consent gate hides the cycle card and leaves no placeholder. Mood selection reuses the five stored labels and existing couple-scoped write action. The shared-time planner includes goal sessions; private goal sessions expose only a neutral busy interval. Both calendar API paths now strip private event color, reminders and other non-scheduling metadata from partner busy responses. Availability text no longer presents an empty calendar as confirmed availability. The reminder action has a compact secondary layout. Goal entry uses hours/minutes, session presets and theme-aware card actions. Short focus sessions close cleanly, paused time is excluded, and retries reuse an idempotency key. My Day's existing goal summary moved between events and Shared Space. The Cycle Tracker start/end forms were left as they were at `59ac84a`.

## 5. Files changed

Application: `app/calendar-app.tsx`, `app/day-timeline.tsx`, `app/feature-panels.tsx`, `app/globals.css`, `app/goals.tsx`, `app/partner-cycle-card.tsx`, `app/api/calendar/route.ts`.

Logic: `lib/calendar.ts`, `lib/cycle-sharing.ts`, `lib/focus-session.ts`, `lib/multiuser-data.ts`.

Tests: `tests/calendar.test.mjs`, `tests/cycle-ui-browser.test.mjs`, `tests/focus-session.test.mjs`, `tests/goals-browser.test.mjs`, `tests/goals.test.mjs`, `tests/liquid-glass-browser.test.mjs`, `tests/onboarding-browser.test.mjs`, `tests/registration-journey-browser.test.mjs`, `tests/ui-browser.test.mjs`. Six browser harnesses received the CSS import fix.

Artifacts: `docs/ui-ux-stabilization-screenshots/` and this report.

## 6. Screenshots

After: [Goal creation](docs/ui-ux-stabilization-screenshots/goal-create-390.png), [goal editing](docs/ui-ux-stabilization-screenshots/goal-edit-390.png), [goal card and suggested session](docs/ui-ux-stabilization-screenshots/goal-card-390.png), [focus timer](docs/ui-ux-stabilization-screenshots/focus-timer-390.png), [Our Time without cycle consent](docs/ui-ux-stabilization-screenshots/our-time-390.png), [My Day](docs/ui-ux-stabilization-screenshots/my-day-390.png). These are synthetic local Chrome captures, not Staging. No before screenshots are available for this sprint.

## 7. Functional regression tests

- `npm run typecheck`: pass.
- `npm run lint`: pass, 0 new errors; 187 repository-baseline errors remain allowed, with 35 warnings.
- `npm test`: pass, 25/25 suites. Includes consent/reconnect privacy, private goal busy data, free-time boundary and overlap tests, idempotent goal progress, and focus boundaries.
- `npm run build`: pass.
- `git diff --check`: pass. A high-confidence secret-pattern scan of the diff found no credentials.

## 8. Browser test results

Local Playwright Chromium shell was absent. The existing compatible `C:\Program Files\Google\Chrome\Application\chrome.exe` was used with `CHROMIUM_PATH`. Goals, UI, Liquid Glass, onboarding and registration journey suites passed individually. UI checks cover 320, 375, 390, 430, 768, 1366 and 1920 px; appearance checks cover 320, 375, 390, 393, 402, 430, 768, 1024 and 1440 px across 12 themes and Normal/Glass. The Cycle Tracker browser suite fails the existing strict assertion that the period action has an identical viewport position before and after the period ends. The measured document position changed by about 43 px as period status content changed; start/end behavior itself was not changed. `npm run test:browser` therefore does not pass as a whole.

`npm run test:browser:webkit` could not launch: the Playwright WebKit executable is absent. No WebKit test is marked as passed. Tests used isolated synthetic data and mocked responses; no real Telegram notification was sent.

## 9. Remaining bugs

- Cycle Tracker browser geometry assertion fails after ending a period. Review the layout expectation and preserve the recently corrected form behavior.
- The full breadth of mobile modal, keyboard and safe-area interactions has not been visually inspected on native devices.
- The floating add button can visually sit over content during scrolling; an end-to-end touch obstruction audit remains.

## 10. Unverified scenarios

Native iOS 16 Safari/WebKit, real mobile keyboards, formal screen-reader navigation, real email registration, live authorized two-account Staging behavior, real Telegram delivery, production behavior, deployment provenance, and Cloudflare CI deployment were not verified. No Cloudflare credential investigation, webhook activation or Google Calendar work was performed.

## 11. Commits

- `5dec0c942dbee0ad2b9da5d706863ff53d1676b8` — implementation, regression tests and after screenshots.
- `c06a687f59ea941d8679a8932fcf35e270b09bf0` — initial sprint report.
- `be9a84a` — observed push status.
- `49fc8a21624955768e2e301fc916d6ce2118d9f8` — private busy-event response privacy follow-up.
- A final report-only commit records this follow-up; see Git history for its hash.

## 12. Push and deployment status

Normal Git pushes succeeded on 2026-12-05 through `49fc8a2` to `origin/feature/multiuser-staging`. The final report-only status update is pushed separately. No force push was used. Deployment was not requested as a workaround and was not attempted. Staging's currently deployed revision is unverified. Production (`raman.life`) was not touched.

## 13. Recommended next tasks

1. Resolve the Cycle Tracker button-position browser assertion without changing the start/end form flow.
2. Run the complete browser suite on a machine with WebKit and test native iOS 16 keyboard, reduced-motion and safe-area behavior.
3. Complete a two-account synthetic Staging smoke test after the normal deployment path is available, including privacy, mood and mutual-time views.
4. Audit remaining mobile modals and the floating add button for touch obstruction; verify failure/retry and rapid repeated presses in the browser.

## 14. Public beta readiness

The local implementation is materially improved, but public beta readiness is not established. One Chromium suite remains red, WebKit/native mobile checks are missing, and the pushed revision has not been deployed or verified on authenticated Staging. Resolve those gates before a public beta claim.
