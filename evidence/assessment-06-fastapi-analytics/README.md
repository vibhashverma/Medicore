# Assessment 06 - FastAPI clinical analytics

**Status:** Implemented and verified locally (including against the real database).

## Implemented
- Separate FastAPI service: appointment utilization, wait times (check-in to encounter start), lab turnaround, synthetic population report (small-cell suppression), dataset processing endpoints. Validated ranges, service-token auth (constant-time compare), read-only DB role + de-identified views, safe 503 on DB outage, request IDs, structured logs. Express proxies with role checks, a 5 s timeout and one retry.

## Demonstrate
`uvicorn app.main:app --port 8001`; `GET /docs`; through the API: `/api/v1/analytics/{utilization|wait-times|lab-turnaround|population}`.

## Evidence in this folder
- `pytest-output.txt` - 20 tests (pytest + HTTPX)
- `live-samples.md` - real responses from the running service
- Cross-service test in `apps/api/tests/analytics.test.ts` (Express -> FastAPI -> PostgreSQL)

## Known limitations / not verified
- Reports are computed on demand (cached 60 s by the optional cache). Utilization ignores provider time-off in the denominator.
