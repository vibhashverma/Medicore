# API documentation (Assessment 13)

| Artifact | Location |
|---|---|
| Swagger UI (live) | `GET /api/docs/` on the API origin (e.g. `http://localhost:4000/api/docs/`). Known issue: not reachable through the web proxy (redirect loop); `/api/openapi.json` does work through it |
| OpenAPI 3 spec | [openapi.json](openapi.json) (also `GET /api/openapi.json`) |
| Postman collection | [medicore.postman_collection.json](medicore.postman_collection.json) — run **POST /auth/login** first (stores `{{accessToken}}`), set `{{baseUrl}}` |
| Real request/response samples | [evidence/capstone/live-demo-transcript.md](../../evidence/capstone/live-demo-transcript.md) (captured from the running stack) |
| FastAPI service docs | `http://localhost:8001/docs` (needs `X-Service-Token`; internal, called by Express) |

**One source of truth:** `apps/api/src/docs/spec.ts` (endpoint registry: method, path, purpose, required role(s) derived from the permission matrix, request schema from the same Zod schemas the server validates with, success + error responses, examples). `npm run docs:generate -w apps/api` rebuilds both files; `tests/openapi.test.ts` fails if a real route is missing from the docs or a documented route does not exist; CI fails if the committed files are stale.

## Conventions (apply to every endpoint)
- Base path `/api/v1`. JSON only. Auth: cookie `mc_at` (browser) or `Authorization: Bearer <accessToken>` (tools). Cookie-authenticated mutations need header `X-CSRF-Token` = cookie `mc_csrf`.
- Success: `{ "data": … }`; lists: `{ "data": [...], "meta": { "page", "pageSize", "total" } }` with `?page=&pageSize=` (max 100) and endpoint-specific filters.
- Error: `{ "error": { "code", "message", "requestId", "details?" } }`. Every response has `X-Request-Id`.
- Creates that must be repeat-safe accept `Idempotency-Key` (8–100 chars).

## Error codes
| HTTP | code | Meaning |
|---|---|---|
| 400 | `VALIDATION_ERROR` (details per field), `INVALID_JSON`, `BAD_IDEMPOTENCY_KEY`, `PATIENT_REQUIRED` | bad input |
| 401 | `UNAUTHENTICATED`, `INVALID_TOKEN`, `SESSION_REVOKED`, `INVALID_CREDENTIALS`, `REFRESH_REUSE_DETECTED` | not signed in / session ended |
| 403 | `FORBIDDEN`, `CONSENT_REQUIRED`, `CSRF_FAILED`, `FIELD_NOT_ALLOWED` | role/consent/field not allowed |
| 404 | `NOT_FOUND` | missing **or not yours** (indistinguishable by design) |
| 409 | `APPOINTMENT_CONFLICT`, `INVALID_STATE_TRANSITION`, `DUPLICATE`, `REQUEST_IN_PROGRESS`, `ENCOUNTER_NOT_ACTIVE`, `ALREADY_REVOKED`, `EMAIL_TAKEN` | state conflict |
| 413 | `PAYLOAD_TOO_LARGE` | body > 200 KB |
| 422 | `IN_THE_PAST`, `OUTSIDE_WORKING_HOURS`, `PROVIDER_UNAVAILABLE`, `INVALID_UNIT`, `UNKNOWN_ANALYTE`, `NO_RESULTS`, `INVALID_FHIR_RESOURCE`, `IDEMPOTENCY_KEY_REUSED`, `CONSTRAINT_VIOLATION` | business rule |
| 429 | `RATE_LIMITED` | too many attempts |
| 502/503 | `FHIR_UNAVAILABLE`, `ANALYTICS_UNAVAILABLE`, `DB_TIMEOUT` | dependency down |
| 500 | `INTERNAL_ERROR` | quote the `requestId` |
