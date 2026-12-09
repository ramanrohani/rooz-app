# Staging implementation checklist

Base 31ec4c5 includes the admin console, goal clock fix, and deletion ledger. Deployment is manual.

- [x] Fetch staging and isolate worktree.
- [x] Inventory literal native controls. Calendar app has five (partner date, event date, start, end, repeat until), feature panels five (proposal date/start/end, task due date, milestone date), goals six (session date/start/end, deadline, preferred start/end), and personal tasks two (first reminder date/time).
- [ ] Phase 1. Shared pickers, migrate native and legacy callers, range and timezone validation, browser regression, baseline size.
- [ ] Phase 2. Notification storage, claims, consent, subscription lifecycle, center, settings, channels, synthetic delivery tests.
- [ ] Phase 3. Admin capabilities, drafts, publication, eligibility, bounded fanout, explicit event acceptance, analytics and tests.
- [ ] Phase 4. Local migrations, regression suites, responsive screenshots, security review, bundle comparison, operations guide, CI, CodeQL, SonarCloud.
- [ ] Reconcile staging, publish completed branch and open one PR. Remote migrations, provisioning, deployment and merge require owner approval.
