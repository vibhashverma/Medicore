# Assessment 04 - Clinical data security

**Status:** Implemented and verified locally.

## Implemented
- Least-privilege RBAC (permission matrix in code and DB), **record-level authorization** (care relationship + treatment consent), consent checks (immediate revocation), secure sessions (httpOnly cookies, rotating refresh with reuse detection, DB-checked revocation, lockout, CSRF), IDOR protection (404), audit logging (append-only, no PHI), safe errors.

## Demonstrate
`npm run test -w apps/api -- security auth`; see `docs/security/SECURITY.md` for the matrix and controls table.

## Evidence in this folder
- `../assessment-12-testing-security/api-test-run.txt`
- `../capstone/live-demo-transcript.md` (IDOR, consent block/unblock, audit views)

## Known limitations / not verified
- No MFA, no break-glass access, doctors can self-assign to a care team (audited). In-process rate limiter. No external penetration test.
