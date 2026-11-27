import { Pool, PoolClient, QueryResultRow, types } from 'pg';
import { config } from '../config';

// DATE columns (e.g. date_of_birth) stay 'YYYY-MM-DD' strings. The default parser builds a local-time Date, which shifts the day in non-UTC zones.
types.setTypeParser(1082, (v: string) => v);

export type Db = Pool | PoolClient;

export const pool = new Pool({
  connectionString: config.DATABASE_URL,
  max: 10,
  connectionTimeoutMillis: 5000,
  statement_timeout: 15000,
});

export async function q<T extends QueryResultRow = any>(db: Db, text: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(text, params)).rows;
}

export async function q1<T extends QueryResultRow = any>(db: Db, text: string, params: unknown[] = []): Promise<T | undefined> {
  return (await db.query<T>(text, params)).rows[0];
}

/** Run fn in one transaction. Rolls back on any error. */
export async function withTx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}
