# Assessment 15 - Healthcare incident simulation

**Status:** Implemented as executable simulations + reports (development system).

## Implemented
- Five scenarios (unauthorized access, appointment conflict, delayed notifications, database outage, wrong lab association), each with reproduction, detection query, root cause, fix/controls, regression tests and prevention - `docs/testing/INCIDENTS.md`; tests in `apps/api/tests/incidents.test.ts` (12).

## Demonstrate
`npm run test -w apps/api -- incidents`

## Evidence in this folder
- `../assessment-12-testing-security/api-test-run.txt` (includes incidents)

## Known limitations / not verified
- Simulated, not real incidents; a genuine PostgreSQL restart under load was not exercised.
