# Assessment 08 - Healthcare interoperability

**Status:** Implemented against a **MOCK** FHIR server and a **MOCK** notification adapter; not tested against a public FHIR server or a real email/SMS sandbox.

## Implemented
- FHIR R4 subset mappers (Patient, Appointment, Encounter, Observation) with Zod validation; export (consent- and role-gated, idempotent PUT via queued job with backoff, permanent-vs-transient error handling, sync records); import of Patient (validated, idempotent by remote id); pull-from-server import; timeouts. Notification adapters with consent gating, idempotency, retry, dead-letter and admin recovery.
- **Clearly mocked:** `apps/worker/mock/fhir-server.ts` (in-memory) and `MockNotificationAdapter`. The client is a standard HTTP FHIR client, so `FHIR_BASE_URL` can point at a public test server (e.g. HAPI) without code changes - not yet verified.

## Demonstrate
`npm run dev:fhir-mock`, `npm run dev:worker`; Admin -> System & FHIR. Tests: `fhir.test.ts` (10), `workflow.test.ts` (notifications).

## Evidence in this folder
- `../assessment-12-testing-security/api-test-run.txt`

## Known limitations / not verified
- Observations exported are encounter vitals; lab results are not mapped to Observation yet. No FHIR Bundle/search support. No real email/SMS provider.
