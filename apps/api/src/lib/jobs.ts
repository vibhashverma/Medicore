import { Db, q, q1 } from '../db/pool';

export interface Job { id: string; type: string; idempotency_key: string; payload: any; attempts: number; max_attempts: number }

/** Enqueue once per idempotency key. Re-enqueuing the same key is a no-op (returns false). */
export async function enqueue(db: Db, type: string, key: string, payload: object, runAfter?: Date): Promise<boolean> {
  const r = await db.query(
    `INSERT INTO jobs (type, idempotency_key, payload, run_after) VALUES ($1,$2,$3,COALESCE($4, now()))
     ON CONFLICT (idempotency_key) DO NOTHING`, [type, key, JSON.stringify(payload), runAfter ?? null]);
  return (r.rowCount ?? 0) > 0;
}

/** Claim one ready job. SKIP LOCKED makes concurrent workers safe; stale 'running' jobs (crashed worker) are reclaimed. */
export async function claim(db: Db): Promise<Job | undefined> {
  return q1<Job>(db,
    `UPDATE jobs SET status='running', locked_at=now(), attempts=attempts+1, updated_at=now()
     WHERE id = (
       SELECT id FROM jobs
       WHERE (status='queued' AND run_after <= now()) OR (status='running' AND locked_at < now() - interval '5 minutes')
       ORDER BY run_after FOR UPDATE SKIP LOCKED LIMIT 1)
     RETURNING id, type, idempotency_key, payload, attempts, max_attempts`);
}

export async function complete(db: Db, id: string) {
  await db.query(`UPDATE jobs SET status='done', locked_at=NULL, last_error=NULL, updated_at=now() WHERE id=$1`, [id]);
}

/** Exponential backoff; after max_attempts the job is parked as 'failed' for operator recovery. */
export async function fail(db: Db, job: Job, error: string) {
  const dead = job.attempts >= job.max_attempts;
  const delaySec = Math.min(3600, 5 * 2 ** job.attempts);
  await db.query(
    `UPDATE jobs SET status=$2, locked_at=NULL, last_error=$3, run_after=now() + ($4 || ' seconds')::interval, updated_at=now() WHERE id=$1`,
    [job.id, dead ? 'failed' : 'queued', error.slice(0, 500), String(delaySec)]);
}

export const listFailed = (db: Db) => q(db, `SELECT id, type, attempts, last_error, updated_at FROM jobs WHERE status='failed' ORDER BY updated_at DESC LIMIT 100`);

export async function retryFailed(db: Db, id: string): Promise<boolean> {
  const r = await db.query(`UPDATE jobs SET status='queued', attempts=0, run_after=now(), updated_at=now() WHERE id=$1 AND status='failed'`, [id]);
  return (r.rowCount ?? 0) > 0;
}
