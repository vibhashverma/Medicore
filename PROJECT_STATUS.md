# PROJECT_STATUS

**Last updated:** 2026-11-28 · **Phase:** 0–8 implemented locally; 9–11 (CI, deployment, evidence) written but **not yet executed on real infrastructure**.
Legend: ✅ built and verified on the dev machine · 🟡 built against a mock/sandbox · 🟠 written, not run · ❌ not done

## Assessments
| # | Assessment | Status | Verified by |
|---|---|---|---|
| 01 | Role-based frontend | ✅ | 19 unit + 15 browser E2E tests, screenshots |
| 02 | Backend APIs | ✅ | 103 API tests (86 % line coverage), live transcript |
| 03 | Relational database | ✅ | migrations on 3 DBs, constraints tested, EXPLAIN evidence |
| 04 | Clinical data security | ✅ | RBAC matrix, IDOR, consent, sessions, audit tests |
| 05 | Python data processing | ✅ | pytest, sample I/O, benchmark (≈100k rows/s) |
| 06 | FastAPI analytics | ✅ | 20 pytest + real Express→FastAPI→PostgreSQL test |
| 07 | Workflow engine | ✅ | concurrency, state machines, time zones, waiting list |
| 08 | FHIR + notifications | 🟡 | works vs **mock** FHIR server / **mock** notification adapter |
| 09 | Docker | 🟠 | files written; **Docker not installed here**; native production-bundle boot verified |
| 10 | Git & change review | 🟠 | policy/templates/script written; not on GitHub |
| 11 | CI/CD | 🟠 | workflows written; never run |
| 12 | Privacy & workflow testing | ✅ | see TESTING.md |
| 13 | API documentation | ✅ | generated OpenAPI/Postman + drift test |
| 14 | Secure deployment | 🟠 | guide + scripts; nothing deployed |
| 15 | Incident simulation | ✅ | 12 executable scenarios + report |
| — | Capstone | ✅ | live transcript + E2E |

## Test status (run on this machine, 2026-11-28)
- API (Vitest, real PostgreSQL 18): **103 passed, 1 skipped** (needs real Redis → CI) · coverage 86 % lines / 80 % branches
- Python (pytest): **20 passed** · `ruff` clean
- Web unit (Vitest + RTL): **19 passed**
- Browser E2E (Playwright/Chromium): **15 passed**
- `tsc --noEmit` clean (api, web) · ESLint clean (1 unused-import warning) · `next build` OK · API/worker bundles build and boot

## Known limitations and what is NOT verified
1. **Docker / Compose never built or run** (no Docker locally). First CI run will likely need small fixes.
2. **GitHub Actions never executed**; branch protection, PR reviews, environments/approval gates not demonstrated.
3. **No deployment**: no VM, domain, HTTPS, DNS, monitoring or backup/restore run. `DEPLOYMENT.md` has an evidence checklist.
4. **FHIR and notifications are mocks.** Not tested against a public FHIR server or real email/SMS sandbox.
5. **Jobs run on PostgreSQL, not BullMQ**; Redis is only an optional cache (real-Redis test runs in CI only). This is a documented, justified deviation (ARCHITECTURE §2).
6. Security gaps: no MFA, no break-glass access, doctors can self-assign to a care team (audited), in-process rate limiter, `medicore_app` is a DB superuser in the Docker demo, no field-level encryption.
7. A genuine PostgreSQL restart under load was not exercised (INC-4 simulates at query level).
8. No demo screen recording (schedule a live demo or record one); no automated accessibility audit; no load testing.
9. Local environment uses unusual ports because 3000/4000/4100/8000 were occupied by other software (API 4317, analytics 8001, web 3100/3101); documented defaults are 3000/4000/8001.
10. Next.js 16 / React 19 and Express 4 were used; Express 5 / Prisma were not (justified in ARCHITECTURE.md).

## Next steps (in order)
1. Create the GitHub repo, push `main` + `develop`, run `scripts/setup-github-protection.sh`, fix first CI run, attach evidence to 09/10/11.
2. Provision a VM + domain, follow DEPLOYMENT.md, complete its evidence checklist (HTTPS, port scan, backup+restore validation, monitoring) → 14.
3. Point `FHIR_BASE_URL` at a public HAPI test server; map lab results to Observation.
4. Record a 5–8 min demo (script: `scripts/capture-evidence.mjs` flow + UI).
5. Rehearse the live review: trace *booking an appointment* browser → Next proxy → Express (`appointments/routes.ts`) → exclusion constraint → job → worker → audit.
