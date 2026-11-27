#!/usr/bin/env bash
# Applies the branch-protection policy from docs/GIT_WORKFLOW.md to a GitHub repo. Requires: gh CLI, authenticated, admin on the repo.
# Usage: scripts/setup-github-protection.sh OWNER/REPO         (NOT yet run: the project is not on GitHub)
set -euo pipefail
REPO="${1:?usage: $0 OWNER/REPO}"
CHECKS='["Lint + type-check (Node)","API tests (Vitest + Supertest, real PostgreSQL/Redis/FastAPI)","Python tests (pytest + HTTPX) + lint + benchmark","Web unit tests + production build","End-to-end (Playwright, real browsers)","Migration check (apply on empty DB, re-apply is a no-op)","Dependency + secret scanning","Container builds + compose smoke test"]'
for BRANCH in main develop; do
  REVIEWS=$([ "$BRANCH" = main ] && echo 2 || echo 1)
  gh api -X PUT "repos/$REPO/branches/$BRANCH/protection" --input - <<JSON
{
  "required_status_checks": { "strict": true, "contexts": $CHECKS },
  "enforce_admins": true,
  "required_pull_request_reviews": { "required_approving_review_count": $REVIEWS, "require_code_owner_reviews": true, "dismiss_stale_reviews": true },
  "restrictions": null,
  "required_linear_history": true,
  "allow_force_pushes": false,
  "allow_deletions": false,
  "required_conversation_resolution": true
}
JSON
  echo "protected $BRANCH"
done
# Environments with approval gates (reviewers must be set in the UI or via the API with real user ids)
gh api -X PUT "repos/$REPO/environments/staging" >/dev/null && echo "environment staging created"
gh api -X PUT "repos/$REPO/environments/production" -f wait_timer=5 >/dev/null && echo "environment production created -> now add Required reviewers in Settings > Environments"
