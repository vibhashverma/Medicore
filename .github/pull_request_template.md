## What & why
<!-- Link the issue: Closes #123 -->

## Type
- [ ] Feature  - [ ] Fix  - [ ] Refactor  - [ ] Docs  - [ ] CI/Infra

## Checklist
- [ ] Tests added/updated and passing locally (`npm test`, `pytest`)
- [ ] No secrets, no real patient data (synthetic only)
- [ ] API docs regenerated if routes changed (`npm run docs:generate -w apps/api`)

### Access-control change? (RBAC, policy.ts, consent, sessions, auth middleware)
- [ ] N/A
- [ ] Negative tests added (cross-patient/IDOR, wrong role, revoked consent) — **security reviewer required (CODEOWNERS)**

### Clinical data / migration change?
- [ ] N/A
- [ ] Migration is additive or has a documented rollback; constraints/indexes reviewed; **data reviewer required (CODEOWNERS)**
- [ ] Migration applied on a copy of realistic synthetic data

## Evidence
<!-- test output, screenshots, request IDs -->
