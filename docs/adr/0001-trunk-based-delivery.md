# ADR 0001 — Trunk-based delivery on existing default branch

- Status: Accepted (operational), 2026-12-07
- Context: Default branch is `feature/multiuser-staging`; prompt requested `main` but remote governance/main migration was not authorized/verified.
- Decision: Use `feature/multiuser-staging` as trunk/default for now. All work via short-lived PR branches; no direct pushes; require CI checks and review. Plan a separate, approved migration to `main` when branch protection and release settings are ready.
- Consequences: Avoids risky branch renames; requires docs/workflows to reference actual default branch.
