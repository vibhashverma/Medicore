# Assessment 03 - Clinical relational database

**Status:** Implemented and verified locally (PostgreSQL 18 locally; CI targets 16).

## Implemented
- About 38 tables with PK/FK/unique/CHECK constraints, partial unique indexes, **GiST exclusion constraints** (no overlapping appointments for provider or patient), **composite FKs** (wrong-patient protection), append-only audit triggers, transactions with row locks for state transitions, idempotency + job tables, forward-only SQL migrations, synthetic seed.

## Demonstrate
`npm run migrate && npm run seed`; ER diagram in `docs/architecture/er-diagram.md`.

## Evidence in this folder
- `schema-dump.sql` - exact DDL (`pg_dump -s`)
- `query-plans.txt` - EXPLAIN ANALYZE on 20k patients / 133k appointments (index scans 0.04-2 ms; name search about 15 ms)

## Known limitations / not verified
- Migration `001` was edited before first deployment (pg_trgm, extra columns); from the first deployment on, migrations are immutable. No partitioning of `audit_logs` (needed at large scale). `medicore_app` is a superuser in the Docker demo.
