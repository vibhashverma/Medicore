import request from 'supertest';
import { pool } from '../src/db/pool';
import { runMigrations } from '../src/db/migrate';
import { seedAll, type SeedResult } from '../src/db/seed';
import { createApp } from '../src/app';

export const app = createApp();
export const api = () => request(app);
export const PW = 'Test-Password-123';

export async function resetDb(): Promise<SeedResult> {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await runMigrations(pool);
  clearTokens();
  return seedAll(pool, PW);
}

const tokens = new Map<string, string>();
/** Logs in (cached per email) and returns a Bearer token. */
export async function login(email: string, password = PW): Promise<string> {
  if (tokens.has(email)) return tokens.get(email)!;
  const r = await api().post('/api/v1/auth/login').send({ email, password });
  if (r.status !== 200) throw new Error(`login failed for ${email}: ${r.status} ${JSON.stringify(r.body)}`);
  tokens.set(email, r.body.data.accessToken);
  return r.body.data.accessToken;
}
export const clearTokens = () => tokens.clear();
export const as = async (email: string) => ({ Authorization: `Bearer ${await login(email)}` });

/** A weekday slot N days ahead at the given UTC hour. 15:00 UTC is inside doctor1 working hours (09-17 America/New_York). */
export function futureSlot(daysAhead: number, hourUtc = 15, minute = 0): string {
  const d = new Date(); d.setUTCDate(d.getUTCDate() + daysAhead);
  while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
  d.setUTCHours(hourUtc, minute, 0, 0);
  return d.toISOString();
}

export async function grantConsent(patientId: string, scope = 'treatment') {
  const { rows } = await pool.query(`SELECT user_id FROM patients WHERE id=$1`, [patientId]);
  await pool.query(`INSERT INTO consents (patient_id, scope, recorded_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [patientId, scope, rows[0].user_id]);
}
export const closeDb = () => pool.end();

/** Empty migrated database with reference data only (what a fresh production install looks like). */
export async function runBootstrapReset() {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await runMigrations(pool);
  clearTokens();
}
