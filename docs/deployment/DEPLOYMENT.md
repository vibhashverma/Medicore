# Deployment guide (Assessment 14)

> **Status: documented and scripted, NOT yet executed.** No cloud VM, domain or DNS is attached to this project, so none of the steps below have been run against real infrastructure. The artifacts (compose overlay, Caddyfile, backup/restore scripts, workflows) exist and are reviewed; the "verification evidence" checklist at the end must be completed on a real host before claiming Assessment 14.

## Target architecture
Single Linux VM (e.g., 2 vCPU/4 GB) → Docker Compose → **Caddy** (80/443, automatic Let's Encrypt HTTPS) → `web` → `api` / `analytics` / `worker` → PostgreSQL + Redis on an **internal-only** Docker network. Only ports 80/443 (and SSH from a restricted source) are open.

Hosting options considered: (1) one VM + Compose (chosen: simplest, fully explainable, cheap); (2) managed containers (ECS/Cloud Run/Azure Container Apps) + managed PostgreSQL (better durability and patching, more services to configure); (3) PaaS (Render/Fly) — fastest but least control over network policy. Moving to (2) later changes only where the same images run and how env vars are injected.

## 1. Prepare the VM (least privilege)
```bash
adduser deploy && usermod -aG docker deploy        # non-root deploy user; no root SSH, key-only auth
# /etc/ssh/sshd_config: PermitRootLogin no, PasswordAuthentication no
ufw default deny incoming && ufw allow 22/tcp && ufw allow 80/tcp && ufw allow 443/tcp && ufw enable   # restrict 22 to your IP if possible
```
Enable unattended security updates and full-disk encryption (provider option). The deploy key is a dedicated key stored only as a GitHub Environment secret.

## 2. DNS + HTTPS
Create an `A` record `medicore.<your-domain>` → VM public IP (and `AAAA` if IPv6). Set `DOMAIN` and `ACME_EMAIL` in `.env`; Caddy obtains and renews the certificate automatically and sends HSTS. Verify: `curl -I https://<domain>` → `strict-transport-security`, and an SSL Labs test.

## 3. Secrets & configuration
Never in git. Staging/production values live in **GitHub Environments** (`staging`, `production`) → secret `ENV_FILE` is written to `~/medicore/.env` (mode 600) on deploy. Generate: `openssl rand -hex 32` for `JWT_ACCESS_SECRET`, `SERVICE_TOKEN`; strong unique `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `ANALYTICS_DB_PASSWORD`. Set `COOKIE_SECURE=true` (the overlay forces it), `NODE_ENV=production`, `WEB_ORIGIN=https://<domain>`. Rotation: change the value in the Environment → redeploy (JWT secret rotation logs everyone out).

| Variable | local | staging | production |
|---|---|---|---|
| `NODE_ENV` | development | production | production |
| `COOKIE_SECURE` | false | true | true |
| demo seed | allowed | `ALLOW_DEMO_SEED=true` once | **never** (`bootstrap-admin` instead) |
| FHIR | mock | mock | mock or a real *test* server |

## 4. First deploy
```bash
cd ~/medicore && docker compose -f docker-compose.yml -f docker-compose.deploy.yml up -d     # migrate runs first, then api/worker/analytics/web/caddy
docker compose run --rm -e BOOTSTRAP_ADMIN_EMAIL=... -e BOOTSTRAP_ADMIN_PASSWORD=... api node api/dist/db/bootstrap-admin.js
docker compose ps && curl -fsS https://<domain>/api/openapi.json >/dev/null && echo OK
```
The database is **not** published: `docker compose port db 5432` returns nothing; from outside, `nc -zv <ip> 5432` must fail.

## 5. Releases (approval-controlled)
`develop` → CI → **staging** auto-deploy (`deploy-staging.yml`). Production: maintainer runs *Release production* with a version tag; the job `verify` checks CI green and tag ∈ `main`; the `backup-and-deploy` job targets the **`production` Environment, which must have required reviewers** (the approval gate); it takes a **pre-release backup**, promotes the exact images CI built (no rebuild), then health-checks. Configure: Settings → Environments → production → *Required reviewers*, *Wait timer*, deployment branch rule `main`/tags only.

## 6. Backups, restore validation, retention
- Nightly: `0 2 * * * cd ~/medicore && ./scripts/backup.sh daily` (custom-format `pg_dump`, sha256, keeps 14). Copy dumps off the VM (object storage with versioning + a *separate* credential that can write but not delete).
- **Restore validation** (do monthly and after any schema change): `./scripts/restore-validate.sh ~/medicore-backups/<file>.dump` restores into a throw-away DB, checks counts, the overlap constraints and audit triggers, then drops it. Record the output in `evidence/assessment-14-deployment/`.
- **Audit retention:** audit rows are kept in the database and in backups; policy proposal: online ≥ 12 months, archived dumps ≥ 6 years (adjust to the applicable regulation). Because the table is append-only (trigger), pruning must be an explicit, reviewed migration — never an ad-hoc `DELETE`.

## 7. Monitoring
Uptime check on `https://<domain>/api/openapi.json` and `/ready` (UptimeRobot/Healthchecks); Docker healthchecks restart nothing automatically beyond `restart: unless-stopped`, so alert on `unhealthy`. Metrics: `/metrics` (Prometheus format; blocked at Caddy; scrape from inside the network). Log inspection: `docker compose logs -f api` (JSON; request IDs). Alert candidates: `/ready` ≠ 200, queue depth/age, failed jobs > 0, `ACCESS_DENIED` spike (see INCIDENTS INC-1), disk > 80 %, certificate expiry < 14 days.

## 8. Rollback runbook
1. Identify the last good tag/SHA. 2. `sed -i 's/^IMAGE_TAG=.*/IMAGE_TAG=<good-sha>/' .env && docker compose -f … up -d`. 3. If a **migration** was the cause: migrations are forward-only; restore from the pre-release backup (`pg_restore` into a fresh volume after stopping api/worker) or ship a corrective migration. 4. Record the incident (below).

## 9. Incident contacts (fill in before go-live)
| Role | Name | Contact | When |
|---|---|---|---|
| Incident commander | _TBD_ | _phone/chat_ | any P1 (outage, suspected data exposure) |
| Engineering on-call | _TBD_ | _phone/chat_ | alerts, failed deploys |
| Security/privacy lead | _TBD_ | _email/phone_ | unauthorized access, consent/audit anomalies — notify within 1 h |
| Hosting/DNS provider support | _TBD_ | _portal/phone_ | VM/network/DNS issues |
Severity guide: **P1** data exposure or full outage; **P2** degraded (queue stuck, analytics down); **P3** cosmetic.

## Verification evidence checklist (not yet done)
- [ ] `curl -I https://<domain>` showing HSTS + valid certificate (screenshot)
- [ ] DNS record screenshot/`dig`
- [ ] external port scan showing only 80/443 (22 restricted), 5432 closed
- [ ] successful staging + approved production workflow runs (links)
- [ ] one backup + `restore-validate.sh` output
- [ ] monitoring screenshot + a test alert
