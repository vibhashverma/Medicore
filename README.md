# MediCore — Hospital, Appointment & Patient Care Management Platform

**Live demo (Render, free plan):** https://medicore-hms-web.onrender.com
> Status on 2026-12-04: the web page loads, but the API is not responding yet, so sign-in does not work. Setup and limits: [docs/deployment/RENDER.md](docs/deployment/RENDER.md).

Educational project (Technical Skills Evaluation Cohort, Project 03). **Synthetic data only. Payments are simulated. Integrations are mocked/sandboxed and labelled as such.** Not a compliance certification — see [Known limitations](#known-limitations).

| Layer | Tech |
|---|---|
| Web | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, TanStack Query, React Hook Form + Zod |
| API (system of record writer) | Node 22, Express 4, TypeScript, `pg` + SQL migrations, Zod, argon2, JWT |
| Analytics | Python 3, FastAPI, Pydantic, pytest + HTTPX |
| Data | PostgreSQL 16+ (constraints, exclusion constraint, triggers), optional Redis cache |
| Jobs | PostgreSQL-backed queue (`FOR UPDATE SKIP LOCKED`), separate worker process |
| Tests | Vitest + Supertest, pytest, React Testing Library, Playwright |
| Delivery | Docker + Compose, GitHub Actions |

Start here: [ARCHITECTURE.md](ARCHITECTURE.md) · [PROJECT_STATUS.md](PROJECT_STATUS.md) (honest status of every assessment) · [docs/](docs/) · [evidence/](evidence/README.md)

## Quick start (Windows PowerShell, **no Docker**)

Prerequisites: Node.js 22+, Python 3.12+, Git, and PostgreSQL 16+ **or** use the zero-setup local database below. Redis is optional.

```powershell
git clone <your-repo-url> MediCore; cd MediCore
Copy-Item .env.example .env          # then edit .env (see "Configuration")
npm install
```

**Database — pick one**

*A. Your own PostgreSQL* (needs the `btree_gist`, `pgcrypto`, `pg_trgm` extensions — they ship with PostgreSQL):
```powershell
psql -U postgres -c "CREATE ROLE medicore_app LOGIN PASSWORD 'your-password'"
psql -U postgres -c "CREATE DATABASE medicore OWNER medicore_app"
psql -U postgres -c "CREATE DATABASE medicore_test OWNER medicore_app"
# put that password in DATABASE_URL / TEST_DATABASE_URL in .env
```
*B. Zero-setup project-local PostgreSQL* (no admin rights/password; data in `.pgdata/`, port 5440):
```powershell
npm run db:dev -w apps/api            # leave running in its own terminal
# .env: DATABASE_URL=postgresql://medicore_admin:dev_only_local@localhost:5440/medicore
#       TEST_DATABASE_URL=postgresql://medicore_admin:dev_only_local@localhost:5440/medicore_test
```

**Migrate, seed, run** (one terminal each):
```powershell
npm run migrate                       # applies database/migrations/*.sql and syncs roles/permissions
npm run seed                          # synthetic users (password = SEED_PASSWORD)
npm run dev:api                       # Express  -> http://localhost:4000   (docs: /api/docs)
npm run dev:worker                    # background jobs (notifications, FHIR export, waiting list)
npm run dev:fhir-mock                 # MOCK FHIR server on :4010
cd apps\analytics; python -m venv .venv; .\.venv\Scripts\Activate.ps1; pip install -r requirements-dev.txt
$env:SERVICE_TOKEN = "<same as .env>"; $env:ANALYTICS_DATABASE_URL = "<DATABASE_URL or read-only role URL>"
uvicorn app.main:app --port 8001      # FastAPI  -> http://localhost:8001/docs
cd ..\..; npm run dev:web             # Next.js  -> http://localhost:3000
```
> Ports 3000/4000/8000 are common; if one is taken, change `API_PORT`, `ANALYTICS_URL` and `API_INTERNAL_URL` consistently.

**Demo accounts** (all synthetic, password = `SEED_PASSWORD`): `admin@`, `reception@`, `doctor1@` (Cardiology, New York time), `doctor2@` (General Medicine, Kolkata time), `nurse@`, `lab1@`, `lab2@` (second technician for result validation), `billing@` — all `@medicore.test`; patients `alice@`, `bob@`, `carol@patient.test`.

## Quick start (Docker)

> **Status:** the Docker files are written and reviewed but were **not built on the author's machine (Docker not installed)**. The CI `docker` job builds them and runs a smoke test; treat Docker as unverified until that job is green.

```powershell
Copy-Item .env.example .env           # set POSTGRES_PASSWORD, REDIS_PASSWORD, ANALYTICS_DB_PASSWORD, JWT_ACCESS_SECRET, SERVICE_TOKEN, WEB_ORIGIN
docker compose --profile demo up --build -d     # web on http://localhost:3000, everything else private
docker compose ps                               # wait for "healthy"
docker compose logs -f api worker               # debug
docker compose down                             # stop (data kept)  |  docker compose down -v  # also delete volumes
docker compose build --no-cache api             # rebuild one image
```
A fresh Docker/production database has **no users**. Migrations run automatically (one-shot `migrate` service). Then:
```powershell
# first administrator (refuses if one exists; password must meet the policy)
docker compose run --rm -e BOOTSTRAP_ADMIN_EMAIL=you@example.test -e BOOTSTRAP_ADMIN_PASSWORD='<strong password>' api node api/dist/db/bootstrap-admin.js
# STAGING/DEMO ONLY: load the synthetic demo users (production refuses unless ALLOW_DEMO_SEED=true)
docker compose run --rm -e ALLOW_DEMO_SEED=true -e SEED_PASSWORD='<demo password>' api node api/dist/db/seed.js
```
The database and Redis sit on an `internal` network with **no published ports**; only `web` is exposed. Containers run as non-root, read-only, with all capabilities dropped.

## Configuration
Every variable is documented in [.env.example](.env.example). Secrets are never committed (`.env` is git-ignored; CI scans for secrets). Local / staging / production differ only by environment values (see [docs/deployment/DEPLOYMENT.md](docs/deployment/DEPLOYMENT.md)).

## Tests
```powershell
npm test                                      # API (Vitest+Supertest, real PostgreSQL) + web unit tests
npm run typecheck ; npm run lint
cd apps\analytics ; .\.venv\Scripts\python -m pytest ; .\.venv\Scripts\python benchmarks\bench_processing.py
cd apps\web ; npx playwright install chromium ; npx playwright test        # E2E in real browsers (own DB: medicore_e2e)
```
Latest local results are in [PROJECT_STATUS.md](PROJECT_STATUS.md) and [evidence/](evidence/README.md). Strategy: [docs/testing/TESTING.md](docs/testing/TESTING.md).

## API
Swagger UI `http://localhost:4000/api/docs/` (API port only; via the web proxy it loops) · OpenAPI [docs/api/openapi.json](docs/api/openapi.json) · Postman [docs/api/medicore.postman_collection.json](docs/api/medicore.postman_collection.json) (generated from one registry; a test fails if docs and routes drift). Regenerate: `npm run docs:generate -w apps/api`.

## Repository layout
```
apps/web        Next.js UI            apps/api       Express API + job handlers
apps/analytics  FastAPI service       apps/worker    queue worker + MOCK FHIR server
packages/       shared types/permissions, Zod schemas, config constants
database/       SQL migrations        docker/ docker-compose*.yml  scripts/  .github/
docs/           architecture, api, security, testing, deployment    evidence/  per-assessment proof
```

## Known limitations
See [PROJECT_STATUS.md](PROJECT_STATUS.md#known-limitations-and-what-is-not-verified) — notably: Docker/CI/deployment have not been executed end-to-end yet, FHIR/notifications are mock/sandbox, Redis is an optional cache (jobs run on PostgreSQL, not BullMQ), no break-glass access, no MFA.
