-- For non-Docker environments: run once as a superuser, replacing the password. Migration 002 grants SELECT on the analytics_* views.
CREATE ROLE medicore_ro LOGIN PASSWORD 'CHANGE_ME' NOSUPERUSER NOCREATEDB NOCREATEROLE;
GRANT CONNECT ON DATABASE medicore TO medicore_ro;
GRANT USAGE ON SCHEMA public TO medicore_ro;
ALTER ROLE medicore_ro SET default_transaction_read_only = on;
