# Contributing

## Workflow
- Create a short-lived branch from `feature/multiuser-staging` (`fix/*`, `ci/*`, `docs/*`, `security/*`, `refactor/*`, `chore/*`).
- Keep PRs small and single-purpose. Avoid mixing refactors, UI, infra, and security changes without need.
- Use Conventional Commits where practical (`fix:`, `ci:`, `docs:`, `test:`, `refactor:`, `chore:`).

## Before opening/updating a PR
Run the applicable checks:
```sh
npm ci
npm run typecheck
npm run lint
npm test
npm run build
```
Run browser tests when UI/flow behavior changes:
```sh
npx --no-install playwright install --with-deps chromium webkit
npm run test:browser
npm run test:browser:webkit
```

## Quality and safety
- Do not suppress failing checks, hide vulnerabilities, or add meaningless tests.
- Do not commit secrets or real user data. Use synthetic fixtures.
- For auth/data-access changes, include allowed and denied test cases.
- Update docs for workflow, migration, security, or operational behavior changes.

## Review
- PRs should include: objective, risk, files changed, verification evidence, rollback note, and any manual admin steps.
- Production/staging deploys, remote GitHub/Cloudflare settings, and destructive DB actions require explicit human authorization.
