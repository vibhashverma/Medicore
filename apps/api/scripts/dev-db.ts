// Starts a project-local PostgreSQL (no admin rights/password needed). Dev/test convenience only.
import EmbeddedPostgres from 'embedded-postgres';
import path from 'node:path';
import fs from 'node:fs';

const dir = path.resolve(__dirname, '../../../.pgdata');
const port = Number(process.env.DEV_DB_PORT ?? 5440);

async function main() {
  const pg = new EmbeddedPostgres({ databaseDir: dir, user: 'medicore_admin', password: 'dev_only_local', port, persistent: true });
  if (!fs.existsSync(path.join(dir, 'PG_VERSION'))) await pg.initialise();
  await pg.start();
  for (const db of ['medicore', 'medicore_test']) {
    try { await pg.createDatabase(db); } catch { /* exists */ }
  }
  console.log(`Local dev PostgreSQL on port ${port}. Ctrl+C to stop.`);
  const stop = async () => { await pg.stop(); process.exit(0); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
main().catch((e) => { console.error(e); process.exit(1); });
