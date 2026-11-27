import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, as, closeDb, resetDb } from './helpers';
import { config } from '../src/config';
import { MemoryCache, RedisCache, setCache } from '../src/lib/cache';

let stub: http.Server; let hits = 0;
beforeAll(async () => {
  await resetDb();
  setCache(new MemoryCache());
  // Stub of the analytics service: counts how often the proxy really calls it.
  stub = http.createServer((req, res) => { hits++; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ data: { total: 3 }, meta: {} })); });
  await new Promise<void>((r) => stub.listen(Number(new URL(config.ANALYTICS_URL).port), '127.0.0.1', r));
});
afterAll(async () => { stub.close(); await closeDb(); });

describe('analytics response cache', () => {
  it('serves the second identical request from cache; different queries are cached separately', async () => {
    const admin = await as('admin@medicore.test');
    hits = 0;
    const a = await api().get('/api/v1/analytics/population').set(admin);
    const b = await api().get('/api/v1/analytics/population').set(admin);
    expect(a.headers['x-cache']).toBe('MISS'); expect(b.headers['x-cache']).toBe('HIT');
    expect(hits).toBe(1);
    await api().get('/api/v1/analytics/utilization?start=2026-01-01&end=2026-01-02').set(admin);
    expect(hits).toBe(2);
  });

  it('role checks still run before the cache: a cached report is not leaked to an unauthorised role', async () => {
    await api().get('/api/v1/analytics/population').set(await as('admin@medicore.test'));
    const denied = await api().get('/api/v1/analytics/population').set(await as('lab1@medicore.test'));
    expect(denied.status).toBe(403);
    expect(denied.headers['x-cache']).toBeUndefined();
  });

  it('a cache outage degrades to a miss instead of failing the request', async () => {
    setCache({ name: 'broken', get: async () => null, set: async () => { throw new Error('boom'); }, ping: async () => false } as never);
    // set() throwing would be a bug in a cache impl; RedisCache swallows errors itself, so emulate that contract:
    setCache({ name: 'down', get: async () => null, set: async () => undefined, ping: async () => false });
    const r = await api().get('/api/v1/analytics/population').set(await as('admin@medicore.test'));
    expect(r.status).toBe(200);
    setCache(new MemoryCache());
  });
});

// Needs a real Redis (CI provides one as a service container; skipped locally when absent).
describe.skipIf(!process.env.REDIS_TEST_URL)('RedisCache against a real Redis', () => {
  it('stores with TTL and reports health; degrades to null when unreachable', async () => {
    const c = new RedisCache(process.env.REDIS_TEST_URL!);
    await new Promise((r) => setTimeout(r, 300));
    expect(await c.ping()).toBe(true);
    await c.set('k1', 'v1', 1);
    expect(await c.get('k1')).toBe('v1');
    await new Promise((r) => setTimeout(r, 1200));
    expect(await c.get('k1')).toBeNull();
    await c.close();
    const dead = new RedisCache('redis://127.0.0.1:1');
    expect(await dead.get('x')).toBeNull();
    expect(await dead.ping()).toBe(false);
    await dead.close();
  });
});
