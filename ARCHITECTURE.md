# MediCore — Architecture

Synthetic data only. This document describes what is **built** (see [PROJECT_STATUS.md](PROJECT_STATUS.md) for verification status).

## 1. System & data flow

```mermaid
flowchart LR
  B[Browser] -->|HTTPS| C[Caddy reverse proxy<br/>deployment only]
  C --> W[Next.js web :3000<br/>UI only, proxies /api/*]
  W -->|REST /api/v1<br/>httpOnly cookies| A[Express API :4000<br/>business rules, authN/authZ, audit]
  A --> PG[(PostgreSQL<br/>system of record)]
  A -.optional cache.-> R[(Redis)]
  A -->|X-Service-Token, 5s timeout, 1 retry| P[FastAPI analytics :8000<br/>read-only]
  P -->|read-only role, de-identified views| PG
  K[Worker<br/>queue consumer] --> PG
  K -->|idempotent PUT| F[FHIR server<br/>MOCK in dev/staging]
  K -->|adapter| N[Notification sandbox<br/>MOCK adapter]
  A -. enqueue in same transaction .-> PG
```

| Component | Why it exists | Owns |
|---|---|---|
| **web** | The only UI; holds no business rules. Same-origin proxy means SameSite cookies work and no CORS is needed. | nothing |
| **api** | The single writer of business data. Every rule (authorization, consent, state machines, conflicts) is enforced here. | **all tables** |
| **worker** | Slow/unreliable work off the request path: notifications, reminders, waiting-list offers, FHIR export. Same codebase as api (shared handlers), separate process. | `jobs`, `notifications`, `fhir_sync_records` rows it processes |
| **analytics** | Bounded responsibility: validate/process datasets and compute operational reports. **Stateless, read-only**, sees only de-identified views (`analytics_*`), authenticated by a service token, never called by browsers. | nothing |
| **PostgreSQL** | System of record; integrity is enforced in the database (FKs, CHECKs, exclusion constraint, append-only triggers). | all data |
| **Redis** | *Optional* response cache (analytics). Failure degrades to a cache miss; never required for correctness. | nothing |

**Entity ownership:** the Express API owns every entity. FastAPI owns none (no duplicated authoritative data). FHIR resources are *derived* from rows on demand; `fhir_sync_records` only tracks sync state.

## 2. Key decisions and trade-offs

| Decision | Alternative | Why this one |
|---|---|---|
| `pg` + hand-written SQL migrations (no ORM) | Prisma | The core guarantees are PostgreSQL features an ORM cannot express (GiST **exclusion constraint**, composite FKs, trigger-enforced append-only audit). Raw SQL keeps them visible and reviewable; Zod gives typed input; transactions are explicit (`withTx`). Cost: more SQL to write/review by hand. |
| Job queue in PostgreSQL (`FOR UPDATE SKIP LOCKED`) instead of BullMQ | BullMQ/Redis | Jobs can be enqueued **in the same transaction** as the business change (no lost/phantom jobs), need no extra infrastructure, and are trivially testable. Retry/backoff, dead-letter (`failed`) and an admin retry endpoint are implemented. Cost: lower throughput than Redis; fine for this workload. Redis remains in the stack as a cache. |
| Overlap prevention in the **database** | Application-level check only | A check-then-insert has a race window. `EXCLUDE USING gist (provider_id =, tstzrange(start,end) &&) WHERE status IN (live)` makes double-booking impossible under concurrency; the API maps `23P01` to `409 APPOINTMENT_CONFLICT`. Proven by an 8-way concurrent booking test. |
| JWT access (15 min) + rotating opaque refresh token in `sessions` | Pure JWT | Immediate revocation: every request checks the session row; refresh reuse revokes the whole family; logout/disable/password-reset kill sessions at once. Cost: one indexed lookup per request. |
| Record-level authz in code (`lib/policy.ts`) + RBAC at route level | RBAC only | RBAC alone cannot express "this doctor, this patient, with consent". See §4. |
| 404 (not 403) when a record belongs to someone else | 403 | Prevents ID enumeration; denial is still audited. |
| Express API proxied by Next (`/api/*`) | Browser → API CORS | Same-origin cookies, smaller attack surface, no CORS config to get wrong. |
| UTC `timestamptz` + provider IANA time zone | Local times | DST-safe; availability computed in the provider's zone, returned in UTC. |

## 3. Authentication flow
```mermaid
sequenceDiagram
  participant U as Browser
  participant A as Express
  participant D as PostgreSQL
  U->>A: POST /auth/login (email, password)
  A->>D: user by lower(email); argon2 verify (dummy hash if unknown)
  A->>D: INSERT session(family, sha256(refresh))
  A-->>U: Set-Cookie mc_at (15m, HttpOnly), mc_rt (7d, HttpOnly, path /auth), mc_csrf
  U->>A: any request (cookie) + X-CSRF-Token on mutations
  A->>D: session live? user active? (revocation check)
  U->>A: POST /auth/refresh (mc_rt)
  A->>D: revoke used row, insert new in same family (atomic)
  Note over A,D: presenting an already-rotated token => whole family revoked + audit REFRESH_REUSE_DETECTED
```
Lockout after 5 failures (15 min), per-IP rate limit on login/refresh/reset/register, generic error + dummy hash (no user enumeration), single-use 30-min reset tokens that revoke all sessions.

## 4. Authorization (two layers, always server-side)
```mermaid
flowchart TD
  R[Request] --> AU[authenticate: live session + active user]
  AU --> RB{authorize permission?<br/>role -> permissions}
  RB -- no --> D1[403 + audit ACCESS_DENIED]
  RB -- yes --> RL{record-level policy<br/>decide(user, patient, level)}
  RL --> P{patient role?}
  P -- own record --> OK
  P -- other --> NF[404 + audit]
  RL --> S{staff}
  S -- minimal: demographics --> OK2[allowed for front-desk/clinical/lab/billing/admin]
  S -- clinical --> C1{doctor/nurse with<br/>care relationship?}
  C1 -- no --> NF
  C1 -- yes --> C2{active treatment consent?}
  C2 -- no --> CR[403 CONSENT_REQUIRED + audit]
  C2 -- yes --> OK3[allowed + audit access]
```
Permission matrix (source of truth: `packages/shared-types`): see [docs/security/SECURITY.md](docs/security/SECURITY.md).

## 5. Workflows (explicit state machines, shared by API and UI)
```mermaid
stateDiagram-v2
  [*] --> scheduled
  scheduled --> confirmed
  scheduled --> checked_in
  confirmed --> checked_in
  checked_in --> in_progress: encounter started
  in_progress --> completed: encounter completed
  scheduled --> cancelled
  confirmed --> cancelled
  checked_in --> cancelled
  scheduled --> no_show
  confirmed --> no_show
```
Lab: `ordered → collected → received → in_analysis → resulted → validated` (+`rejected`/`cancelled`); results need unit validation and a **different** technician to validate. Prescription: `draft → active → completed|discontinued|cancelled` (one active order per patient+medication, DB-enforced). Encounter: `open → in_progress → completed|cancelled` (completed is immutable). Invoice: `draft → issued → paid_simulated|void`. Every transition runs inside a transaction holding a row lock (`FOR UPDATE`) and is audited.

## 6. Concurrency & integrity controls
- Appointment overlap: DB exclusion constraints (provider **and** patient). Reschedule = cancel old + insert new in one transaction (a conflict rolls the original back).
- Idempotency: `Idempotency-Key` on creates (same key+body replays; different body → 422); queue keys (`notif:*`, `fhir:*`, `waitlist:*`) make job enqueue a no-op on duplicates; notification delivery is de-duplicated by key; FHIR export is an idempotent `PUT`.
- Wrong-patient protection: `lab_results (lab_order_id, patient_id)` has a **composite FK** to `lab_orders (id, patient_id)`; clinical child tables FK to `encounters (id, patient_id)`.
- Audit: append-only (UPDATE/DELETE/TRUNCATE blocked by triggers); ids and field names only, never clinical values.
- Retry safety: exponential backoff, stale-lock reclaim (crashed worker), dead-letter + admin retry; permanent (4xx) FHIR failures are not retried.

## 7. Observability
Structured JSON logs (pino) with request IDs propagated to FastAPI (`X-Request-Id`) and returned in every error; redaction of credentials/PII fields; `/health` (liveness), `/ready` (DB + cache state; 503 while shutting down or DB down), `/metrics` (Prometheus; token-protected in production), worker liveness endpoint, graceful shutdown (SIGTERM drains).

## 8. Diagrams
ER diagram: [docs/architecture/er-diagram.md](docs/architecture/er-diagram.md) · schema dump: `evidence/assessment-03-database/schema-dump.sql` · query plans: `evidence/assessment-03-database/query-plans.txt`.
