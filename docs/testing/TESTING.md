# Testing strategy

Principle: **tests run against real dependencies** (a real PostgreSQL with the real migrations; a real FastAPI process for the analytics integration; real browsers for E2E). Only genuinely external services (FHIR server, email/SMS provider) are mocked, and the mocks are labelled.

| Layer | Tooling | Where | What it proves |
|---|---|---|---|
| API / integration | Vitest + Supertest + PostgreSQL | `apps/api/tests/*.test.ts` | validation, RBAC matrix, IDOR, consent, audit, state machines, concurrency, idempotency, retries, FHIR/notification workflows, OpenAPI drift, incidents |
| Python unit + API | pytest + HTTPX (`TestClient`) | `apps/analytics/tests` | dataset validation (units, ranges, malformed/missing values), report maths, auth, outage handling |
| Cross-service | Vitest spawns the real FastAPI | `tests/analytics.test.ts` | Express → FastAPI → PostgreSQL with service token and read-only views |
| Frontend unit | Vitest + React Testing Library | `apps/web/src/**/*.test.ts(x)` | role navigation, API client (CSRF, refresh-once, safe errors), accessible form/dialog/pager behaviour |
| End-to-end | Playwright (Chromium) | `apps/web/e2e` | per-role UI, login errors, booking in the UI, cross-patient denial, consent grant/revoke effect on a doctor, encounter lifecycle, audit visibility |
| Failure paths | included above | | DB outage → `/ready` 503 + safe errors; dependency outage; duplicate requests; notification failure + retry + dead-letter + recovery; transaction rollback |

## Run
```powershell
npm test                                   # API + web unit
npm run test -w apps/api -- --coverage     # coverage
cd apps\analytics; .\.venv\Scripts\python -m pytest
cd apps\web; npx playwright test           # starts API+web on :4318/:3101 against DB medicore_e2e (reset each run)
```
API tests use `TEST_DATABASE_URL`; each file drops/recreates the schema, so they run serially (`fileParallelism: false`).

## Mapping to Assessment 12 (privacy & workflow testing)
| Required scenario | Test |
|---|---|
| Appointment collisions | `workflow.test.ts` (overlap, partial overlap, 8-way concurrent, reschedule rollback), `incidents.test.ts` INC-2 |
| Role boundaries | `security.test.ts` RBAC matrix (18 cases), E2E navigation matrix (7 roles) |
| Consent changes | `security.test.ts` (revoke → immediate 403; re-grant), E2E consent test |
| Invalid prescriptions | `workflow.test.ts` (negative dose, bad frequency, duplicate active, wrong doctor, transitions) |
| Missing lab data | `workflow.test.ts` (missing value 400, wrong unit 422, no results to validate), pytest (missing/malformed rows) |
| Audit generation | `security.test.ts` (rows for reads/writes/denials, no PHI in meta, append-only) |
| Cross-patient access | `security.test.ts` (7 endpoints), E2E, `incidents.test.ts` INC-1 |
| Invalid state transitions | appointment, encounter, prescription, lab, invoice tests |
| Duplicate requests | Idempotency-Key replay/reuse; queue key dedupe; FHIR sync dedupe |
| Database failure | `security.test.ts`, `incidents.test.ts` INC-4 |
| Notification failure | `workflow.test.ts` (retry, dead-letter, admin recovery), INC-3 |

## Latest results (this machine, 2026-11-28)
See `evidence/assessment-12-testing-security/api-test-run.txt` (API: 103 passed, 1 skipped — the skipped test needs a real Redis and runs in CI; line coverage 86%), `evidence/assessment-06-fastapi-analytics/pytest-output.txt`, `evidence/assessment-01-frontend/` (web unit + E2E run logs, screenshots). Numbers are re-measured at the end of each phase; CI is the system of record once the repo is on GitHub.

## What is not covered (known)
Load/soak testing, accessibility automation (axe) — keyboard/semantic behaviour is unit-tested and E2E-exercised but not audited with a tool; visual regression; real Redis locally (CI only); Docker/compose smoke test (CI only).
