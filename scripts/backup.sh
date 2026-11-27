#!/usr/bin/env bash
# Logical backup of the MediCore database. Usage: scripts/backup.sh [label]
# Run from the deployment directory (where docker-compose.yml lives). Keeps 14 daily dumps by default.
set -euo pipefail
LABEL="${1:-daily}"
DIR="${BACKUP_DIR:-$HOME/medicore-backups}"
KEEP="${BACKUP_KEEP:-14}"
mkdir -p "$DIR"; chmod 700 "$DIR"
FILE="$DIR/medicore-$(date -u +%Y%m%dT%H%M%SZ)-$LABEL.dump"
docker compose exec -T db pg_dump -U medicore_app -d medicore --format=custom --no-owner > "$FILE"
[ -s "$FILE" ] || { echo "backup is empty, aborting" >&2; rm -f "$FILE"; exit 1; }
sha256sum "$FILE" > "$FILE.sha256"
echo "backup written: $FILE ($(du -h "$FILE" | cut -f1))"
# retention (audit logs live in the DB, so they are retained as long as backups are)
ls -1t "$DIR"/medicore-*.dump 2>/dev/null | tail -n +$((KEEP + 1)) | while read -r old; do rm -f "$old" "$old.sha256"; done
