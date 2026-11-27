# Assessment 09 - Docker healthcare environment

**Status:** Written, **NOT built or run** (Docker is not installed on the development machine). Partially verified natively.

## Implemented
- Dockerfiles (backend/web/analytics/fhir-mock): multi-stage, non-root, healthchecks, tini for graceful shutdown. `docker-compose.yml`: db/redis on an `internal` network with no published ports, named volumes, `service_healthy` / `service_completed_successfully` ordering, one-shot migrate, read-only FS, `cap_drop: ALL`, secrets from env (`:?` required variables), read-only analytics DB role bootstrap script.
- Verified natively: backend and worker bundles build; the production bundle migrates an empty DB, boots, serves docs, protects `/metrics`; the web production build succeeds.

## Demonstrate
`docker compose --profile demo up --build -d` (see README). The CI `docker` job builds all images, starts the stack, checks health, that the DB is not reachable from the host, and non-root UIDs.

## Evidence in this folder
- (none yet) - attach the first green CI `docker` job log and `docker compose ps` output here.

## Known limitations / not verified
- The compose file has not been parsed by Docker; expect small fixes on first run. `medicore_app` is a superuser in the demo stack.
