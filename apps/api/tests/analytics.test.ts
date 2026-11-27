import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, as, closeDb, futureSlot, resetDb } from './helpers';
import { config } from '../src/config';

const dir = path.resolve(__dirname, '../../analytics');
const py = process.platform === 'win32' ? path.join(dir, '.venv', 'Scripts', 'python.exe') : path.join(dir, '.venv', 'bin', 'python');
const havePy = fs.existsSync(py);
let child: ChildProcess | undefined;

beforeAll(async () => { await resetDb(); });
afterAll(async () => { child?.kill(); await closeDb(); });

async function waitHealthy() {
  for (let i = 0; i < 40; i++) {
    try { if ((await fetch(`${config.ANALYTICS_URL}/health`)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('analytics did not start');
}

describe('analytics proxy (Express -> FastAPI)', () => {
  it('returns a safe 503 when the analytics service is down (dependency outage)', async () => {
    const r = await api().get('/api/v1/analytics/population').set(await as('admin@medicore.test'));
    expect(r.status).toBe(503); expect(r.body.error.code).toBe('ANALYTICS_UNAVAILABLE');
  });

  it.skipIf(!havePy)('serves real reports from PostgreSQL through the service token', async () => {
    child = spawn(py, ['-m', 'uvicorn', 'app.main:app', '--port', new URL(config.ANALYTICS_URL).port || '8000'], {
      cwd: dir, env: { ...process.env, ANALYTICS_DATABASE_URL: config.DATABASE_URL, SERVICE_TOKEN: config.SERVICE_TOKEN }, stdio: 'ignore',
    });
    await waitHealthy();
    const admin = await as('admin@medicore.test');
    const pop = await api().get('/api/v1/analytics/population').set(admin);
    expect(pop.status).toBe(200);
    expect(pop.body.data.total).toBe(3);
    expect(Object.values(pop.body.data.bySex).every((v) => v === null)).toBe(true); // groups < 5 suppressed

    const t = futureSlot(3, 15, 0);
    await api().post('/api/v1/appointments').set(await as('reception@medicore.test')).send({ patientId: (await import('../src/db/pool')).pool && (await (await import('../src/db/pool')).pool.query(`SELECT id FROM patients LIMIT 1`)).rows[0].id, providerId: (await (await import('../src/db/pool')).pool.query(`SELECT staff_id FROM providers LIMIT 1`)).rows[0].staff_id, startAt: t });
    const start = new Date().toISOString().slice(0, 10);
    const end = new Date(Date.now() + 10 * 86400_000).toISOString().slice(0, 10);
    const util = await api().get(`/api/v1/analytics/utilization?start=${start}&end=${end}`).set(admin);
    expect(util.status).toBe(200);
    expect(util.body.data.length).toBe(2);
    expect(util.body.data.some((p: any) => p.bookedMinutes === 30)).toBe(true);
    const bad = await api().get(`/api/v1/analytics/utilization?start=${end}&end=${start}`).set(admin);
    expect(bad.status).toBe(400); expect(bad.body.error.code).toBe('INVALID_RANGE');
  }, 60000);

  it.skipIf(!havePy)('enforces per-report role access before calling the service', async () => {
    expect((await api().get('/api/v1/analytics/population').set(await as('lab1@medicore.test'))).status).toBe(403);
    expect((await api().get('/api/v1/analytics/population').set(await as('alice@patient.test'))).status).toBe(403);
    expect((await api().get('/api/v1/analytics/nope').set(await as('admin@medicore.test'))).status).toBe(404);
    const direct = await fetch(`${config.ANALYTICS_URL}/v1/reports/population`);
    expect(direct.status).toBe(401); // the service refuses callers without the service token
  });
});
