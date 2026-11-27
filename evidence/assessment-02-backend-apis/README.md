# Assessment 02 - Hospital backend APIs

**Status:** Implemented and verified locally.

## Implemented
- About 90 REST endpoints under `/api/v1`: patients, staff/departments/providers/schedules/availability, appointments + waiting list, encounters/notes/observations/diagnoses, prescriptions, lab orders/results, invoices, consent, audit logs, notifications, analytics proxy, FHIR.
- Zod validation on all inputs, pagination + filters, consistent error envelope with request IDs, versioned path, idempotency keys, audit hooks on PHI access, rate limiting, Helmet/CORS.

## Demonstrate
Swagger UI at `/api/docs`; Postman collection; `node scripts/capture-evidence.mjs` runs a real end-to-end sequence.

## Evidence in this folder
- `../capstone/live-demo-transcript.md` - real requests/responses from the running stack
- `../assessment-12-testing-security/api-test-run.txt` - API test run with coverage

## Known limitations / not verified
- Free-text search is contains-match on name/MRN only. No bulk endpoints/export beyond FHIR. Staff password changes only via the reset flow.
