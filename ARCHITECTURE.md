# MediCore — Architecture & Phase 0 Plan

Synthetic data only. Educational project; not a compliance certification.

## 1. Requirement breakdown (15 assessments → capability areas)

| Area | Assessments | Key deliverable |
|---|---|---|
| Frontend (role UIs) | 01 | Next.js role dashboards, role-aware nav |
| Core API | 02, 04, 07 | Express modules, RBAC, record authz, consent, workflow engine |
| Database | 03 | Prisma schema + raw SQL migrations (constraints, exclusion) |
| Python | 05, 06 | `analytics` pkg (CSV/JSON processing) + FastAPI endpoints |
| Integration | 08 | FHIR adapter + local FHIR mock, notification adapters (mock) |
| DevOps | 09, 10, 11, 14 | Docker, Git workflow, GH Actions, deployment guide |
| Quality | 12, 13, 15 | Test suites, OpenAPI/Postman, incident scenarios |
| Capstone | — | No overlapping appointments; no unauthorized access; audit + consent |

## 2. Architecture

```mermaid
flowchart LR
  B[Browser] --> W[Next.js web :3000]
  W -->|REST /api/v1, cookies| A[Express API :4000]
  A --> PG[(PostgreSQL)]
  A --> R[(Redis)]
  R --> K[Worker - BullMQ]
  K --> PG
  K --> N[Notification adapter - mock/sandbox]
  K --> F[FHIR adapter -> local FHIR mock]
  A -->|service token, read-only DB role| P[FastAPI analytics :8000]
  P --> PG
```

**Why each component exists**
- **web** – UI only; no business rules.
- **api** – sole writer of business data; owns authN/authZ, workflows, audit.
- **worker** – async notifications + FHIR sync, retry/idempotent (same codebase as api, separate process).
- **analytics (FastAPI)** – bounded: read-only reporting + dataset validation. Reads PG via a read-only role on aggregate views; never writes. Authenticated by service token from api (browser never calls it directly; api proxies and enforces role).
- **fhir-mock** – tiny Express app in `apps/worker/mock` (clearly labelled MOCK).

**Entity ownership**: Express owns every table. FastAPI owns none (stateless; reports computed on demand/cached in Redis). FHIRSyncRecords owned by worker module inside the api codebase.

**Key decisions**
| Decision | Choice | Reason |
|---|---|---|
| ORM | Prisma + hand-written SQL migration additions | Typed; raw SQL for `btree_gist` EXCLUDE constraint |
| Overlap prevention | PG `EXCLUDE USING gist (provider_id WITH =, tstzrange(start,end) WITH &&) WHERE status IN active` + 409 mapping | DB-level guarantee under concurrency; app check only for nicer errors |
| Auth | Short-lived JWT access (15m) in httpOnly cookie + rotating refresh token (hashed, DB-stored, reuse-detection), revocation via DB `sessions` | Revocable, XSS-resistant |
| CSRF | SameSite=Lax cookies + custom header `X-Requested-With` / double-submit token on mutations | Cookie auth |
| Validation | Zod (shared in `packages/shared-validation`) | One contract for web + api |
| Jobs | BullMQ (Redis) w/ jobId = idempotency key, failed-job table + admin retry | Required stack |
| Times | Store UTC `timestamptz`; provider has IANA tz; schedules in local tz | DST-safe |
| Idempotency | `Idempotency-Key` header on POST create (appointments, invoices, orders) stored in `idempotency_keys` | Duplicate request safety |
| Password hashing | argon2id (fallback bcrypt if native build fails on Windows) | |
| Tests | Vitest + Supertest (real PG test DB), pytest+HTTPX, RTL, Playwright | |

## 3. Monorepo structure (npm workspaces)
As specified in the brief, with these deviations: `apps/worker` includes `mock/` (FHIR + notification sandbox); `apps/analytics` is Python (not an npm workspace); `prisma/` lives in `database/` (schema.prisma + migrations).

```
apps/{web,api,analytics,worker}  packages/{shared-types,shared-config,shared-validation}
database/{migrations,seeds,diagrams}  docs/  evidence/assessment-NN-*  docker/  scripts/  .github/workflows
```

API module layout: `apps/api/src/modules/<name>/{routes,controller,service,repo,schema}.ts`; shared `middleware/` (requestId, auth, authorize, audit, rateLimit, errorHandler), `lib/` (db, redis, logger, idempotency).

## 4. Database entities
users, roles, permissions, role_permissions, user_roles, sessions(refresh tokens), password_resets, departments, staff, providers (staff+specialty+timezone), provider_schedules, provider_time_off, patients, patient_care_assignments (nurse/doctor↔patient — the "record relationship"), appointments, waiting_list, encounters, encounter_notes, observations, diagnoses, medication_orders, lab_orders, lab_results, invoices, invoice_items, payments(simulated), consents, consent_history, audit_logs (append-only; trigger blocks UPDATE/DELETE), notifications, fhir_sync_records, idempotency_keys, failed_jobs.

```mermaid
erDiagram
  users ||--o| staff : is
  users ||--o| patients : is
  users }o--o{ roles : user_roles
  departments ||--o{ staff : has
  staff ||--o| providers : is
  providers ||--o{ provider_schedules : has
  patients ||--o{ appointments : books
  providers ||--o{ appointments : serves
  appointments ||--o| encounters : starts
  patients ||--o{ encounters : has
  encounters ||--o{ diagnoses : has
  encounters ||--o{ observations : has
  encounters ||--o{ medication_orders : has
  encounters ||--o{ lab_orders : has
  lab_orders ||--o{ lab_results : has
  encounters ||--o{ invoices : bills
  invoices ||--o{ invoice_items : has
  patients ||--o{ consents : grants
  consents ||--o{ consent_history : tracks
  patients ||--o{ patient_care_assignments : assigned
  users ||--o{ audit_logs : acts
  appointments ||--o{ notifications : triggers
  patients ||--o{ fhir_sync_records : syncs
```

Constraints highlights: EXCLUDE on appointments; CHECK on state enums, `end>start`, dose/qty > 0; unique (patient MRN), (provider, start) partial; partial unique one active consent per (patient, scope); FK `lab_results.lab_order_id` + denormalised `patient_id` with composite FK to prevent wrong-patient association (Incident 5); indexes on (provider_id,start), (patient_id,start), audit (actor, created_at), (patient_id, created_at).

## 5. Role–permission matrix
✔ = allowed, ◐ = allowed with record relationship/consent, ✖ = denied. Enforced server-side by `authorize(permission)` + `policy.canAccess(user, resource)`.

| Resource / action | Patient | Reception | Doctor | Nurse | Lab | Billing | Admin |
|---|---|---|---|---|---|---|---|
| Own profile read/update | ✔ | – | – | – | – | – | – |
| Patient register / demographics | ✖ | ✔ | ◐ read | ◐ read | ✖ | ◐ minimal | ✔ read |
| Clinical record (dx, notes, rx) | ◐ own | ✖ | ◐ assigned+consent | ◐ assigned+consent | ✖ | ✖ | ✖ (break-glass audited) |
| Appointments book/cancel | ◐ own | ✔ | ◐ own schedule | ◐ read | ✖ | ✖ | ✔ |
| Encounters start/complete | ✖ | ✖ | ✔ own | ◐ notes/vitals | ✖ | ✖ | ✖ |
| Prescriptions create/cancel | ✖ | ✖ | ✔ | read | ✖ | ✖ | ✖ |
| Lab orders create | ✖ | ✖ | ✔ | ✖ | ✖ | ✖ | ✖ |
| Lab specimen/results enter/validate | read own | ✖ | read ordered | ✖ | ✔ | ✖ | ✖ |
| Invoices | ◐ own read | ✖ | ✖ | ✖ | ✖ | ✔ | read |
| Consent grant/revoke | ◐ own | assist-record* | ✖ | ✖ | ✖ | ✖ | ✖ |
| Staff/users/departments/roles | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ | ✔ |
| Audit logs read | own access history | ✖ | ✖ | ✖ | ✖ | ✖ | ✔ |
| Analytics reports | ✖ | utilization | own | ✖ | lab TAT | billing | ✔ |
| FHIR export/import | ✖ | ✖ | ◐ | ✖ | ✖ | ✖ | ✔ |

\*Reception records a consent only on patient's written behalf; flagged `recorded_by`. Non-owner unauthorized lookups return **404** (not 403) to avoid ID enumeration; denial is audited.

**Consent rule**: Non-patient clinical read requires (care relationship OR active encounter) AND active consent for scope (`treatment`, `lab`, `billing`, `fhir_share`). Revoked consent → immediate 403 `CONSENT_REVOKED`.

## 6. Workflows (explicit state machines, enforced in service layer + DB CHECK)
- **Appointment**: `scheduled → confirmed → checked_in → in_progress → completed`; `scheduled|confirmed → cancelled`; `scheduled|confirmed → no_show`; reschedule = transactional cancel+rebook link (`rescheduled_from`). Cancellation of a slot promotes first matching waiting-list entry (job).
- **Encounter**: `open → in_progress → completed` (+ `cancelled`); completed is immutable except addenda.
- **Prescription**: `draft → active → (completed | cancelled | discontinued)`; only doctor of the encounter; validated dosage/frequency/duration ranges; no drug-recommendation logic.
- **Lab order**: `ordered → collected → received → in_analysis → resulted → validated` (+ `rejected`/`cancelled`); results require validated units vs reference metadata; validation by a different tech than entry.
- **Invoice**: `draft → issued → (paid_simulated | void)`; items immutable once issued.
- **Consent**: `granted → revoked` (new grant = new row; history table).

## 7. API route plan (`/api/v1`, JSON `{data, meta}` / `{error:{code,message,requestId,details}}`)
auth: `POST login, logout, refresh, register(patient), password-reset/request, password-reset/confirm`, `GET me`
patients: `GET/POST /patients`, `GET/PATCH /patients/:id`, `GET /patients/:id/{appointments,encounters,history}`
staff, departments, providers (+`/schedules`, `/availability?date=`) CRUD (admin)
appointments: `GET/POST`, `GET/PATCH :id`, `POST :id/{cancel,reschedule,check-in}`, `GET/POST /waiting-list`
encounters: `POST /encounters`, `GET :id`, `POST :id/{complete,notes,observations}`; diagnoses `POST /encounters/:id/diagnoses`
prescriptions: `POST /encounters/:id/prescriptions`, `GET`, `POST :id/{activate,cancel}`
lab: `POST /lab-orders`, `GET`, `POST :id/{collect,receive,start}`, `POST :id/results`, `POST /lab-results/:id/validate`
billing: `GET/POST /invoices`, `POST :id/{items,issue,pay-simulated,void}`
consents: `GET/POST /patients/:id/consents`, `POST /consents/:id/revoke`
audit-logs: `GET /audit-logs` (filters), `GET /me/access-history`
notifications: `GET /notifications`, admin `GET /admin/failed-jobs`, `POST /admin/failed-jobs/:id/retry`
analytics (proxy): `GET /analytics/{utilization,wait-times,lab-turnaround,population}`
fhir: `GET /fhir/{Patient,Appointment,Encounter,Observation}/:id` (export), `POST /fhir/import`, `POST /fhir/sync/:patientId`
ops: `GET /health`, `/ready`, `/metrics`; docs `/api/docs`, `/api/openapi.json`

## 8. Security plan
Argon2id; JWT in httpOnly+Secure+SameSite cookies; refresh rotation + reuse detection → revoke family; login rate limit + lockout; helmet, strict CORS allow-list; Zod on all inputs; Prisma parameterized queries; IDOR guarded by central policy functions with tests per resource; audit middleware on every PHI read/write (log IDs + action, never PHI bodies; pino redaction list); secrets only via env; `.env.example` placeholders; service-to-service token for FastAPI; dependency audit in CI; analytics DB role read-only.

## 9. Testing strategy
Unit (policies, state machines, FHIR mappers, Python processors) → API (Supertest vs real test PG, per-module authz matrix table-driven) → integration (concurrent booking with `Promise.all`, worker retry/idempotency, FHIR mock outage) → pytest+HTTPX → RTL → Playwright (login per role, booking conflict, cross-patient denial). Coverage reports to `evidence/`. Claims only after execution.

## 10. Phases (from brief §26) — order & dependencies
P1 scaffold → P2 DB+auth+audit → P3 backend modules → P4 frontend → P5 analytics → P6 FHIR+notifications → P7 tests/security → P8 Docker/local → P9 CI → P10 deploy docs → P11 evidence → P12 review. Frontend (P4) depends on P3; worker on P2+Redis; analytics depends on schema.

## 11. Risks
| Risk | Mitigation |
|---|---|
| **Docker not installed on this machine** | Write Dockerfiles/Compose but mark *unverified* until run; verify in CI / on a VM |
| **Redis not installed (Windows)** | Use Memurai or WSL Redis for local; tests use ioredis-mock/or skip queue integration; documented |
| Scope is huge | Vertical slices; shared helpers; PROJECT_STATUS.md tracks truth |
| Deployment (A14) needs cloud VM/domain | Prepare guide + scripts; cannot verify without your VM/domain — will state so |
| GitHub evidence (A10/A11: PRs, protected branches, CI runs) | Need your GitHub repo; local git started, push/PR steps are yours |
| Native deps on Windows (argon2) | Fall back to bcryptjs |
| Concurrency correctness | DB EXCLUDE constraint + concurrent test |

## 12. Local setup (no Docker)
Present: Node 22, npm 10, Python 3.13, PostgreSQL 18, git. Missing: Redis, Docker. Steps (detailed in README at P8): `createdb medicore`, `copy .env.example .env`, `npm i`, `npx prisma migrate deploy`, `npm run seed`, run `web`/`api`/`worker` via `npm run dev -w apps/...`, `python -m venv`, `uvicorn app.main:app`. Redis via Memurai/WSL.

## 13. Docker strategy
Multi-stage, non-root (`USER node` / unprivileged uid), healthchecks, `db` on internal-only network (no published port), named volumes for pg/redis, secrets via `.env`/env_file, `depends_on: condition: service_healthy`, `stop_grace_period` + SIGTERM handlers. Optional `caddy` reverse proxy profile for HTTPS.

## 14. Deployment strategy
Single cloud VM (e.g., small VPS) running Compose behind Caddy (auto-HTTPS via Let's Encrypt), DNS A record, firewall 80/443/22 only, SSH key-only + non-root deploy user, managed secrets via GH Actions environment secrets → `.env` on host, nightly `pg_dump` + restore-validation script, audit retention policy, uptime monitoring + `/metrics` (Prometheus optional), incident contacts doc. Staging auto from `develop`; production via GitHub Environment with required reviewers.
