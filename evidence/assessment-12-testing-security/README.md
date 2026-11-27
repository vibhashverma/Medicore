# Assessment 12 - Privacy and workflow testing

**Status:** Implemented and verified locally.

## Implemented
- See `docs/testing/TESTING.md` for the scenario -> test mapping: appointment collisions, role boundaries, consent changes, invalid prescriptions, missing lab data, audit generation, cross-patient access, invalid transitions, duplicates, database failure, notification failure.

## Demonstrate
`npm test`, `pytest`, `npx playwright test`.

## Evidence in this folder
- `api-test-run.txt` - API tests with coverage (1 test skipped: needs a real Redis, runs in CI)
- `e2e-run.txt` - 15 passed

## Known limitations / not verified
- No load/soak or mutation testing; no automated accessibility scan.
