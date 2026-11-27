#!/bin/sh
# Runs once, when the database volume is first created. Creates the read-only role used by the analytics service.
set -e
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<SQL
CREATE ROLE medicore_ro LOGIN PASSWORD '${ANALYTICS_DB_PASSWORD}' NOSUPERUSER NOCREATEDB NOCREATEROLE;
GRANT CONNECT ON DATABASE ${POSTGRES_DB} TO medicore_ro;
GRANT USAGE ON SCHEMA public TO medicore_ro;
ALTER ROLE medicore_ro SET default_transaction_read_only = on;
SQL
