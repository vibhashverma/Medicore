# Security design & controls

Scope: educational platform, synthetic data. Not a HIPAA/GDPR certification; real use needs a legal/compliance review.

## Role × capability matrix (what the API enforces)
Source of truth: `packages/shared-types/src/index.ts` (`ROLE_PERMISSIONS`), synced to the `role_permissions` table on migrate.
✔ allowed · ◐ allowed only with record relationship and/or consent · ✖ denied

| Capability | Patient | Reception | Doctor | Nurse | Lab tech | Billing | Admin |
|---|---|---|---|---|---|---|---|
| Own profile / contact edit | ✔ | – | – | – | – | – | – |
| Register / search patients (demographics) | ✖ | ✔ | ◐ care team | ◐ care team | ◐ minimal | ◐ minimal | ✔ minimal |
| Medical history, diagnoses, prescriptions, notes | ◐ own | ✖ | ◐ relationship + consent | ◐ relationship + consent | ✖ | ✖ | ✖ |
| Book / cancel / reschedule | ◐ own | ✔ | ◐ own schedule | ◐ read | ✖ | ✖ | ✔ |
| Start/complete encounter, diagnose, prescribe, order labs | ✖ | ✖ | ◐ own patients | ✖ (observations, notes only) | ✖ | ✖ | ✖ |
| Process / validate lab results | ✖ | ✖ | ✖ | ✖ | ✔ (≠ same person) | ✖ | ✖ |
| View released lab results | ◐ validated only | ✖ | ◐ | ◐ | ✔ | ✖ | ✖ |
| Invoices | ◐ own, non-draft | ✖ | ✖ | ✖ | ✖ | ✔ | read |
| Consent grant/revoke | ✔ own | ◐ on behalf (recorded) | ✖ | ✖ | ✖ | ✖ | ✖ |
| Audit logs | own access history | ✖ | ✖ | ✖ | ✖ | ✖ | ✔ |
| Reports (aggregate) | ✖ | ops | ops, lab, population | ✖ | lab | ✖ | all |
| FHIR export / import | ✖ | ✖ | ◐ + `fhir_share` consent | ✖ | ✖ | ✖ | ◐ Patient/Appointment only + consent; import |
| Users, staff, departments, failed jobs | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ | ✔ |

## Controls by concern
| Concern | Implementation | Verified by |
|---|---|---|
| Broken access control / IDOR | RBAC (`authorize`) + record policy (`lib/policy.ts`) on every PHI route; 404 for others' records; mass-assignment blocked by Zod (unknown keys dropped) and per-role field allow-lists | `security.test.ts` (cross-patient ×7 resources, 18-case RBAC matrix, mass assignment), E2E cross-patient |
| Consent | Clinical access needs active `treatment` consent; revoke is immediate (checked per request, no caching); lab/billing notifications need `lab`/`billing` consent; FHIR needs `fhir_share` | `security.test.ts` consent suite, `workflow.test.ts`, E2E consent revoke |
| Authentication | argon2id, lockout, rate limit, generic errors, constant-time-ish unknown-user path, password policy, single-use reset tokens | `auth.test.ts` |
| Sessions | httpOnly+SameSite cookies, 15-min access, rotating refresh with reuse detection, DB-checked revocation (logout, disable, reset) | `auth.test.ts` |
| CSRF | double-submit token on cookie-authenticated mutations | `auth.test.ts`, API client unit test |
| Input validation | Zod on every body/query/param on the server; DB CHECKs as a second line | all API tests |
| Injection | parameterised queries only; no string-built values (only whitelisted column names) | code review; lint |
| Audit | every PHI read/write + login/logout/failure/denial; append-only; no clinical values in meta | `security.test.ts` audit suite |
| Secrets | env only, `.env.example` placeholders, CI gitleaks, no secrets in logs (pino redaction) | CI, log review |
| Transport / headers | HTTPS + HSTS at Caddy (deployment), helmet, strict CORS, `X-Frame-Options`, no `x-powered-by` | `security.test.ts` headers |
| Service-to-service | analytics requires `X-Service-Token` (constant-time compare), is not exposed publicly, uses a read-only DB role on de-identified views | `analytics.test.ts`, pytest |
| Privacy in reporting | aggregates only; groups < 5 suppressed | pytest, API test |
| Error handling | safe generic 500s, request IDs, no stack/SQL/host details | `security.test.ts` failure paths, UI tests |
| Container hardening | non-root, read-only FS, cap_drop ALL, no-new-privileges, private DB network | CI docker job (to be run) |

## Known gaps (honest list)
- **No MFA**, no account-recovery by email (sandbox token shown in non-production only).
- **No break-glass / emergency access** workflow (admins and unrelated clinicians are simply denied).
- Doctors can *self-assign* to a patient's care team (audited, still requires consent for clinical data). A stricter model would require referral/appointment.
- `medicore_app` is a PostgreSQL superuser in the Docker demo (official image); production should use separate migration and runtime roles (documented in DEPLOYMENT).
- Rate limiting uses an in-process store (per instance); use a shared store when scaling out.
- No field-level encryption at rest; rely on disk/volume encryption and TLS.
- Audit retention policy is documented, not automated.
