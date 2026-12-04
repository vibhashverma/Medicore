#!/bin/sh
# Render free tier only: it has no pre-deploy step or free background workers, so one container migrates, then runs worker + API.
set -e
node api/dist/db/migrate.js
if [ "$ALLOW_DEMO_SEED" = "true" ]; then
  : "${SEED_PASSWORD:?set SEED_PASSWORD (the instance is public)}"
  node api/dist/db/seed.js
fi
# restart the worker if it exits, so queued jobs keep draining
(while true; do node worker/dist/index.js || true; sleep 5; done) &
exec node api/dist/server.js
