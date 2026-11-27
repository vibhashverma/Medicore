#!/usr/bin/env bash
# Proves a backup is restorable: restores it into a THROW-AWAY database and checks row counts + critical constraints.
# Usage: scripts/restore-validate.sh /path/to/backup.dump     (never touches the live database)
set -euo pipefail
FILE="${1:?usage: restore-validate.sh <backup.dump>}"
sha256sum -c "$FILE.sha256"
TMPDB="restore_check_$(date +%s)"
docker compose exec -T db psql -U medicore_app -d postgres -qc "CREATE DATABASE $TMPDB"
trap 'docker compose exec -T db psql -U medicore_app -d postgres -qc "DROP DATABASE IF EXISTS $TMPDB"' EXIT
docker compose exec -T db pg_restore -U medicore_app -d "$TMPDB" --no-owner < "$FILE"
q() { docker compose exec -T db psql -U medicore_app -d "$TMPDB" -tAc "$1"; }
echo "patients=$(q 'select count(*) from patients') appointments=$(q 'select count(*) from appointments') audit_logs=$(q 'select count(*) from audit_logs')"
[ "$(q "select count(*) from pg_constraint where conname like 'appt_no_%_overlap'")" = "2" ] || { echo "overlap constraints missing after restore" >&2; exit 1; }
[ "$(q "select count(*) from pg_trigger where tgname like 'audit_logs_no_%'")" = "2" ] || { echo "audit immutability triggers missing" >&2; exit 1; }
echo "RESTORE VALIDATION PASSED for $FILE"
