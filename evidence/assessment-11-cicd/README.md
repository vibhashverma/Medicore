# Assessment 11 - Healthcare CI/CD

**Status:** Workflows written, **never executed** (repository is not on GitHub).

## Implemented
- `ci.yml`: lint, type-check, docs-drift check, API tests (real Postgres+Redis+FastAPI), pytest+ruff+benchmark, web tests+build, Playwright E2E, migration check (empty DB twice + constraints), dependency/secret scanning (npm audit, pip-audit, gitleaks, dependency review), container builds + compose smoke test. `deploy-staging.yml` (after CI on `develop`), `release-production.yml` (manual, verifies CI, **Environment approval gate**, pre-release backup, promotes tested images).

## Demonstrate
Push to GitHub; Actions tab. Configure the `production` Environment with required reviewers.

## Evidence in this folder
- (pending) links/screenshots of green runs and an approval-gated release

## Known limitations / not verified
- Untested YAML: expect first-run fixes. Staging/production workflows need a VM, SSH key and secrets.
