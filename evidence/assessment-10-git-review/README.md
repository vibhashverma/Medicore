# Assessment 10 - Git and clinical change review

**Status:** Policy, templates and automation written; **not exercised on GitHub**.

## Implemented
- `docs/GIT_WORKFLOW.md`, `.github/CODEOWNERS` (access control, migrations, infra), PR template with access-control and clinical-schema checklists, issue template, Dependabot, `scripts/setup-github-protection.sh` (branch protection + environments via `gh`). Local branches `main` and `develop` with scoped commit history.

## Demonstrate
Create the GitHub repo, push `main`+`develop`, run the setup script, open a PR touching `database/migrations` and observe CODEOWNERS review + required checks.

## Evidence in this folder
- (pending) screenshots of branch rules, a reviewed PR, the Environments approval screen

## Known limitations / not verified
- Branch protection, PR reviews, issues and approvals are **not demonstrated** yet; CODEOWNERS handles are placeholders (`@OWNER-*`).
