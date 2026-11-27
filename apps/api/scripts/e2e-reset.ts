// Creates/resets the dedicated E2E database (never touches the dev database) and seeds synthetic users.
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { config } from '../src/config';
import { runMigrations } from '../src/db/migrate';
import { seedAll } from '../src/db/seed';

async function main() {
  const base = new URL(process.env.E2E_DATABASE_URL ?? config.DATABASE_URL);
  const dbName = process.env.E2E_DATABASE_URL ? base.pathname.slice(1) : 'medicore_e2e';
  const admin = new Pool({ connectionString: Object.assign(new URL(base), { pathname: '/postgres' }).toString() });
  const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname=$1', [dbName]);
  if (!exists.rowCount) await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  const url = Object.assign(new URL(base), { pathname: `/${dbName}` }).toString();
  const pool = new Pool({ connectionString: url });
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await runMigrations(pool);
  const ids = await seedAll(pool, 'E2e-Password-123');
  fs.writeFileSync(path.resolve(__dirname, '../../web/e2e/.seed.json'), JSON.stringify({ ...ids, url: undefined }, null, 2));
  await pool.end();
  console.log(`E2E database ready (${dbName})`);
}
main().catch((e) => { console.error(e); process.exit(1); });
