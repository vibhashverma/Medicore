# Assessment 14 - Secure hospital deployment

**Status:** Guide, overlay, Caddy config and backup/restore scripts written; **nothing deployed**.

## Implemented
- `docs/deployment/DEPLOYMENT.md` (HTTPS/HSTS via Caddy, DNS, firewall, least-privilege deploy user, secrets via GitHub Environments, private DB, backups, **restore validation**, audit-retention policy, monitoring, rollback runbook, incident contacts template), `docker-compose.deploy.yml`, `docker/Caddyfile`, `scripts/backup.sh`, `scripts/restore-validate.sh`.

## Demonstrate
Follow the guide on a real VM + domain.

## Evidence in this folder
- (pending) HTTPS/DNS/port-scan/backup-restore/monitoring evidence - checklist at the end of DEPLOYMENT.md

## Known limitations / not verified
- Scripts have not been run against PostgreSQL in a container; no live URL; incident contacts are placeholders.
