# Capstone - overlapping appointments, unauthorized access, auditing, consent-aware workflows

**Status:** Demonstrated locally on the live stack and by automated tests.

## Implemented
- **A. No overlapping appointments:** DB exclusion constraint; 8-way concurrent test; UI conflict message.
- **B. No unauthorized record access:** role + relationship + consent policy; 404 for others; E2E + API tests.
- **C. Auditing + consent-aware workflows:** encounters/labs/FHIR/notifications honour consent; revoke is immediate; patients can see who accessed them; admins can query denials.
- **Evaluator-introduced failure procedure:** reproduce -> logs (request ID) -> data (SQL) -> root cause -> fix -> regression test -> prevention: `docs/testing/INCIDENTS.md` (last section).

## Demonstrate
`node scripts/capture-evidence.mjs` against a running seeded stack; or the E2E suite.

## Evidence in this folder
- `live-demo-transcript.md` - 23 real request/response steps

## Known limitations / not verified
- No screen recording yet.
