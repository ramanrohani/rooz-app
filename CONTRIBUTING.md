# Contributing

## Branching
- Work from a short-lived branch (`ci/*`, `fix/*`, `chore/*`, `docs/*`, `security/*`).
- Do not push directly to protected release branches.

## Verification before PR
Run:
```sh
npm run typecheck
npm run lint
npm test
npm run build
```

## Pull requests
- Keep PRs small and reviewable.
- Include evidence, risk, test plan, and rollback notes.
- Never commit secrets, tokens, or personal data.
- Use English for code, commits, issues, and PRs.

## CI/CD
See `docs/ci-cd-workflows.md` and `docs/engineering/repo-audit.md`.
