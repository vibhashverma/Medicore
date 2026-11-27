import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';

const DIR = process.env.MIGRATIONS_DIR ?? path.resolve(__dirname, '../../../../database/migrations');

/** Applies pending *.sql files in name order, each in its own transaction. Idempotent. */
export async function runMigrations(pool: Pool, dir = DIR): Promise<string[]> {
  await pool.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const done = new Set((await pool.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const applied: string[] = [];
  for (const f of files) {
    if (done.has(f)) continue;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(fs.readFileSync(path.join(dir, f), 'utf8'));
      await client.query('INSERT INTO schema_migrations(name) VALUES ($1)', [f]);
      await client.query('COMMIT');
      applied.push(f);
    } catch (e) {
      await client.query('ROLLBACK');
      throw new Error(`Migration ${f} failed: ${(e as Error).message}`);
    } finally {
      client.release();
    }
  }
  return applied;
}

if (require.main === module) {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { pool } = require('./pool') as typeof import('./pool');
  runMigrations(pool)
    .then(async (a) => { await require('./reference').syncReferenceData(pool); return a; })
    .then((a) => console.log(a.length ? `Applied: ${a.join(', ')}` : 'No pending migrations'))
    .catch((e) => { console.error(e.message); process.exitCode = 1; })
    .finally(() => pool.end());
}
