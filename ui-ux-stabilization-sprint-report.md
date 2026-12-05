# Roozama UI/UX stabilization sprint report

Date: 2026-12-05. Branch: `feature/multiuser-staging`. Base revision: `59ac84a` (the latest Cycle Tracker form fix). Production and Cloudflare configuration were untouched. The pre-existing untracked `.vscode/`, `Rooz-Finalize.*`, `docs/universal-liquid-glass/`, `rooz-app/`, and `universal-liquid-glass-report.md` were preserved.

## 1. Executive summary

The branch now hides the partner cycle card without authorized consent, restores the existing stored mood sharing flow, removes private Smart Goal session metadata from partner calendar responses, corrects future availability boundaries, and improves the requested Goals, Our Time and My Day controls. The Cycle Tracker follow-up at `f772486` fixed the unified period action's layout shift after starting or ending a period and corrected the browser test's viewport-coordinate and reload assumptions. The Cycle Tracker Chromium suite and relevant cycle unit suites pass, as do typecheck, lint and build. WebKit and authenticated live Staging verification remain unavailable, so a fully verified public beta cannot yet be claimed.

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
| 13 Regression tests | Chromium Cycle Tracker gate resolved | Typecheck, lint, unit and build pass. All six Chromium suites have passed individually; the Cycle Tracker suite passed again after the follow-up. WebKit executable absent. |
| 14 Visual verification | After screenshots captured | Six 390 px screenshots below were inspected. Before screenshots were not captured. Other requested theme screenshots and authenticated live Staging visuals remain. |
| 15 Delivery | Committed; deployment not attempted | Implementation `5dec0c9`, earlier report commits, privacy follow-up `49fc8a2`, and Cycle Tracker follow-up `f772486`. Push status for the follow-up is recorded below. No deployment or live verification was attempted. |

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

Local Playwright Chromium shell was absent. The existing compatible `C:\Program Files\Google\Chrome\Application\chrome.exe` was used with `CHROMIUM_PATH`. Goals, UI, Liquid Glass, onboarding and registration journey suites passed individually during the sprint. The Cycle Tracker suite passed after the follow-up: 32 reminder transitions and 375/390 px Solo/Couple, consent, period action, reload, clock and dialog checks. UI checks cover 320, 375, 390, 430, 768, 1366 and 1920 px; appearance checks cover 320, 375, 390, 393, 402, 430, 768, 1024 and 1440 px across 12 themes and Normal/Glass. The six suites have passed individually; the aggregate `npm run test:browser` command has not been rerun after this focused fix.

`npm run test:browser:webkit` could not launch: the Playwright WebKit executable is absent. No WebKit test is marked as passed. Tests used isolated synthetic data and mocked responses; no real Telegram notification was sent.

## 9. Remaining bugs

- The Cycle Tracker Chromium failure is resolved. No remaining Cycle Tracker start/end regression was found in the tested synthetic flow.
- The full breadth of mobile modal, keyboard and safe-area interactions has not been visually inspected on native devices.
- The floating add button can visually sit over content during scrolling; an end-to-end touch obstruction audit remains.

## 10. Unverified scenarios

Native iOS 16 Safari/WebKit, real mobile keyboards, formal screen-reader navigation, real email registration, live authorized two-account Staging behavior, real Telegram delivery, production behavior, deployment provenance, and Cloudflare CI deployment were not verified. No Cloudflare credential investigation, webhook activation or Google Calendar work was performed.

## 11. Commits

- `5dec0c942dbee0ad2b9da5d706863ff53d1676b8` — implementation, regression tests and after screenshots.
- `c06a687f59ea941d8679a8932fcf35e270b09bf0` — initial sprint report.
- `be9a84a` — observed push status.
- `49fc8a21624955768e2e301fc916d6ce2118d9f8` — private busy-event response privacy follow-up.
- `21facae` — report status before the Cycle Tracker follow-up.
- `f772486a210986bf407df1fde8589620677d2edd` — unified Cycle Tracker action position and browser regression test.
- A final report-only commit records the Cycle Tracker results; see Git history for its hash.

## 12. Push and deployment status

Normal Git pushes succeeded on 2026-12-05 through `21facae` to `origin/feature/multiuser-staging`. The Cycle Tracker follow-up is pushed separately. No force push was used. Deployment was not requested as a workaround and was not attempted. Staging's currently deployed revision is unverified. Production (`raman.life`) was not touched.

## 13. Recommended next tasks

1. Run the complete browser suite on a machine with WebKit and test native iOS 16 keyboard, reduced-motion and safe-area behavior.
2. Complete a two-account synthetic Staging smoke test after the normal deployment path is available, including privacy, mood and mutual-time views.
3. Audit remaining mobile modals and the floating add button for touch obstruction; verify failure/retry and rapid repeated presses in the browser.

## 14. Public beta readiness

The local Chromium Cycle Tracker gate is now green, but public beta readiness is not established. WebKit/native mobile checks are missing, and the pushed revision has not been deployed or verified on authenticated Staging. Resolve those gates before a public beta claim.

## Cycle Tracker Chromium follow-up (2026-12-05)

The original assertion compared viewport `y` coordinates. Clicking the offscreen button scrolls the document, so those coordinates did not describe the button's place in the page. The test now compares document coordinates to the same subpixel tolerance before and after both transitions. It still requires exactly one action and the correct label in each state. The actual UI also shifted: an active-period help line disappeared after ending, while a computed “current period day” line appeared above the action after starting. Both status lines now render below the one primary action. The current-day label requires an open period, so a just-ended period is not described as ongoing.

The reload assertion initially searched for the button while the app had returned to its default My Day tab. The test now navigates to Cycle Tracker after reload and verifies the persisted active label. After a new observation, only one forecast has a supported date; the test explicitly checks that the other forecast says its estimate is unavailable instead of requiring a fabricated date. The existing start/end form and backend persistence were not changed.

Verification: `node --test tests/cycle-ui-browser.test.mjs` passed (32 checks at 375/390 px); `node --test tests/period-cycle.test.mjs tests/cycle-sharing.test.mjs tests/cycle-milestones.test.mjs` passed (3/3 suites); `npm run typecheck`, `npm run lint` and `npm run build` passed. WebKit was not run because neither the configured path nor the Playwright WebKit executable exists locally.
