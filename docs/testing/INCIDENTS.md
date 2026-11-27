# Incident simulations (Assessment 15)

Each scenario can be **reproduced** by an automated test (`apps/api/tests/incidents.test.ts`), shows **how to detect it** (log/SQL query), the **root cause**, the **fix**, a **regression test**, and **prevention**. Run: `npm run test -w apps/api -- incidents`. Live walk-through of the same flows: `node scripts/capture-evidence.mjs` (output in `evidence/capstone/live-demo-transcript.md`).

> Honesty note: these are *simulated* incidents on a development system. The "fix" column describes the control that now prevents the failure (some were designed in from the start); where a scenario needed a code change after being found, that is stated.

---
## INC-1 Unauthorized record access
**Scenario.** A doctor with no relationship to a patient probes patient IDs (or a patient edits an ID in the URL).
**Reproduce.** Log in as `doctor2`; `GET /api/v1/patients/{id}/summary` for three patients (test: *INC-1 reproduce*). Or as Bob: `GET /patients/{alice}`.
**Detect.** Audit query (also in the test): `SELECT actor_id, count(*), count(DISTINCT patient_id) FROM audit_logs WHERE outcome='denied' AND created_at > now() - interval '1 hour' GROUP BY actor_id HAVING count(*) >= 3;` · Admin UI → Audit logs → Outcome=denied · `GET /api/v1/audit-logs?outcome=denied`. Each row carries the request ID to correlate with application logs.
**Root cause (what would have gone wrong).** Authorization based on role alone: any doctor could read any patient. IDs are UUIDs but guessable via leaks/logs, so role checks are insufficient.
**Fix.** Record-level policy (`lib/policy.ts`): doctors/nurses need a care relationship **and** active treatment consent; everyone else gets `404`; every denial is audited.
**Regression tests.** `security.test.ts` (7 endpoints × cross-patient, no-relationship doctor, unknown-vs-unauthorized indistinguishable); E2E *cross-patient access*; INC-1 tests.
**Prevention.** Policy function is the only route to PHI (CODEOWNERS requires security review of `policy.ts`/middleware); denial-rate alerting on the query above; PR checklist item for access-control changes.

## INC-2 Appointment conflict
**Scenario.** Two receptionists (or a patient and a receptionist) book the same doctor/time simultaneously.
**Reproduce.** 3–8 parallel `POST /appointments` for one slot (tests *INC-2*, *exactly one of N*).
**Detect.** `SELECT … FROM appointments a JOIN appointments b … WHERE tstzrange overlaps AND both live` must return 0 rows (test asserts it). API returns `409 APPOINTMENT_CONFLICT`; the UI refreshes slots and explains.
**Root cause (the classic bug).** *Check-then-insert* in application code: both requests see the slot free, both insert.
**Fix.** The database refuses: `EXCLUDE USING gist (provider_id WITH =, tstzrange(start_at,end_at) WITH &&) WHERE live` (also for the patient). The app maps SQLSTATE `23P01` to a 409. Reschedule is one transaction so a failed move keeps the original.
**Regression tests.** Concurrency test, partial-overlap test, rollback test, and a **schema guard** test that fails if a migration ever drops the constraints.
**Prevention.** Migration review (CODEOWNERS data owner); CI asserts the constraints exist.

## INC-3 Delayed notifications
**Scenario.** The worker is down (or the provider times out); patients stop receiving confirmations/reminders.
**Reproduce.** Queue notifications without running the worker (test *INC-3*). Also: provider outage adapter that throws.
**Detect.** Admin **System** page / `GET /admin/overview` → `queuedJobs` rising, `failedJobs`/`failedNotifications`; worker `/` health endpoint returns 503 if the loop is stale; SQL: `SELECT count(*) FROM notifications WHERE status='pending' AND created_at < now() - interval '10 minutes'`.
**Root cause.** Delivery was asynchronous (correct) but a stopped consumer was invisible.
**Fix / controls.** Jobs persist in PostgreSQL in the **same transaction** as the booking (nothing is lost while the worker is down); on restart they drain. Crashed workers' `running` jobs are reclaimed after 5 minutes; retries use exponential backoff; after 5 attempts a job is parked as `failed` and an admin can **retry** it (`POST /admin/failed-jobs/{id}/retry`). Delivery is idempotent by key, so recovery cannot double-send.
**Regression tests.** *INC-3* tests (pile-up → drain, crash reclaim, no duplicate send); `workflow.test.ts` (flaky provider retry, dead-letter + admin recovery).
**Prevention.** Alert on queue depth/age and worker health check (Docker healthcheck + uptime monitor); a queue-age metric (not implemented yet — today the dashboard shows queue depth and failed counts only).

## INC-4 Database outage
**Scenario.** PostgreSQL restarts or the network drops.
**Reproduce.** Test mocks the pool to fail (*INC-4*); manually: `docker compose stop db`.
**Detect.** `/ready` → `503 {db:"down"}` (load balancer pulls the instance), Docker healthcheck, error logs with request IDs; analytics `/ready` and proxied reports → `503 ANALYTICS_UNAVAILABLE`.
**Root cause / risks addressed.** Leaking driver errors (hostnames, SQL) to users; partial writes; instances that never recover.
**Fix / controls.** Safe error envelope (`INTERNAL_ERROR` + request ID, no internals); every multi-step write is a transaction; statement and connection timeouts (15 s / 5 s); the `pg` pool discards broken connections and opens new ones, so the API should recover **without a restart**. The test simulates failure and recovery at the query level (`/ready` goes 503 → 200 and real queries succeed again); a genuine PostgreSQL restart/network drop has **not** been exercised yet — do that during deployment verification (`docker compose restart db` while sending requests). Backups + restore validation (`scripts/backup.sh`, `scripts/restore-validate.sh`) cover data loss.
**Regression tests.** *INC-4* tests (outage → safe errors → recovery; rollback leaves no partial booking/notification).
**Prevention.** Managed/replicated DB in real deployments, tested restores, readiness-based routing.

## INC-5 Incorrect lab result association
**Scenario.** A result lands on the wrong patient (e.g., ID mix-up, or a client sends another patient's ID).
**Reproduce.** Direct SQL insert of a result with another patient's ID, and an API call that includes a foreign `patientId` in the payload (tests *INC-5*).
**Detect.** `SELECT r.id FROM lab_results r JOIN lab_orders o ON o.id=r.lab_order_id WHERE o.patient_id <> r.patient_id;` must be empty (test asserts it). Audit rows `LAB_RESULT_ENTERED/VALIDATED` tie actor ↔ order ↔ patient.
**Root cause (what would cause it).** A result row that stores a free-form patient reference alongside the order reference — nothing forces them to agree.
**Fix.** `lab_results.patient_id` is *derived from the order on the server* and constrained by a **composite foreign key** `(lab_order_id, patient_id) → lab_orders(id, patient_id)`; clients cannot supply a patient. Segregation of duties (`validated_by <> entered_by`) and unit/reference validation reduce wrong-value risk. Patients only see **validated** results; the notification goes only to the order's patient.
**Regression tests.** *INC-5* (FK rejects mismatch even via SQL; API ignores supplied patient; detection query empty; wrong patient gets 404; notification recipient).
**Prevention.** Constraint lives in the schema (migration review); detection query can be run as a scheduled integrity check.

---
## Capstone: evaluator-introduced failure — procedure
1. **Reproduce** with the matching test or `scripts/capture-evidence.mjs` flow. 2. **Inspect logs**: find the request ID in the error body → `docker compose logs api | grep <id>` (JSON logs) → audit rows (`audit_logs.request_id`). 3. **Inspect data** with the detection SQL above. 4. **Root cause** (compare with the table). 5. **Fix** in the owning layer (constraint/policy/service), 6. **add a regression test** next to the others, 7. **explain prevention** (constraint in schema, CODEOWNERS review, CI guard).
