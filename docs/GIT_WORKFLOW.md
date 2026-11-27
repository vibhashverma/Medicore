# Git & clinical change review workflow (Assessment 10)

> **Status:** the policy, templates, CODEOWNERS and a one-command setup script exist. The project is not on GitHub yet, so protected branches, real PRs/reviews and issues have **not** been exercised; the evidence folder tracks what remains.

## Branching
```
main      production-ready, tagged releases (vX.Y.Z). Protected.
develop   integration branch; auto-deploys to staging. Protected.
feature/<issue>-<slug>   fix/<issue>-<slug>   chore/…   branch from develop, PR back into develop
hotfix/<slug>            branch from main, PR into main, then merge back into develop
```
Rules: no direct pushes to `main`/`develop`; linear history (squash-merge); every change links an issue; commits are small with imperative messages (`feat(api): …`, `fix(web): …`, `docs: …`).

## Protection (script: `scripts/setup-github-protection.sh OWNER/REPO`)
| Rule | `develop` | `main` |
|---|---|---|
| Pull request required | ✔ | ✔ |
| Approvals | 1 | 2 |
| Code-owner review required | ✔ | ✔ |
| All 8 CI jobs green + branch up to date | ✔ | ✔ |
| Conversations resolved, no force-push/delete, admins included | ✔ | ✔ |

## Explicit review for sensitive changes
`.github/CODEOWNERS` routes these paths to named owners, and the PR template adds checklists:
- **Access control** — `apps/api/src/lib/policy.ts`, `middleware/`, `modules/auth/`, `modules/consent/`, `packages/shared-types` (permissions). Reviewer must see **negative tests** (cross-patient, wrong role, revoked consent).
- **Clinical data structures** — `database/migrations/`, `apps/api/src/db/`. Reviewer checks: additive/rollback story, constraints and indexes, effect on audit/consent, run on realistic synthetic data. After first deployment, migrations are immutable.
- **Pipeline / infra** — `.github/`, `docker/`, compose files.

## Example flow (what a reviewer would see)
1. Issue #14 "Prevent double-booking of patients". 2. `git switch -c feature/14-patient-overlap develop`. 3. Add migration `003_…sql` + tests; `npm test`; commit. 4. PR to `develop`: template filled, *Clinical data / migration change* ticked → CODEOWNERS requests the data owner; CI runs the migration job (applies on an empty DB twice, asserts constraints). 5. Review comments addressed, squash-merge. 6. Staging deploys automatically. 7. Release PR `develop → main`, tag `v1.1.0`, **Release production** workflow waits for the environment approval.

## Local history
`git log --oneline` shows meaningful, scoped commits; `develop` exists locally. When the GitHub repo is created: push both branches, run the protection script, add collaborators, then capture screenshots (branch rules, a reviewed PR with a CODEOWNERS request, the Environments approval screen) into `evidence/assessment-10-git-review/`.
