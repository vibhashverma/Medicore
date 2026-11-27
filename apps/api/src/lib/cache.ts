import Redis from 'ioredis';
import { logger } from './logger';

/** Optional read-through cache. Failure of the cache must never fail a request: every method degrades to a miss. */
export interface Cache { name: string; get(key: string): Promise<string | null>; set(key: string, value: string, ttlSec: number): Promise<void>; ping(): Promise<boolean> }

export class MemoryCache implements Cache {
  name = 'memory';
  private m = new Map<string, { v: string; exp: number }>();
  async get(k: string) { const e = this.m.get(k); if (!e || e.exp < Date.now()) { this.m.delete(k); return null; } return e.v; }
  async set(k: string, v: string, ttl: number) { this.m.set(k, { v, exp: Date.now() + ttl * 1000 }); }
  async ping() { return true; }
  clear() { this.m.clear(); }
}

export class RedisCache implements Cache {
  name = 'redis';
  private r: Redis;
  constructor(url: string) {
    // Fail fast instead of queueing commands while Redis is down.
    this.r = new Redis(url, { lazyConnect: true, maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 1000, commandTimeout: 500, retryStrategy: (n) => Math.min(n * 500, 5000) });
    this.r.on('error', (e) => logger.warn({ err: e.message }, 'redis error (cache degraded)'));
    this.r.connect().catch(() => undefined);
  }
  async get(k: string) { try { return await this.r.get(k); } catch { return null; } }
  async set(k: string, v: string, ttl: number) { try { await this.r.set(k, v, 'EX', ttl); } catch { /* degraded */ } }
  async ping() { try { return (await this.r.ping()) === 'PONG'; } catch { return false; } }
  async close() { this.r.disconnect(); }
}

let cache: Cache | undefined;
export function getCache(): Cache {
  if (!cache) cache = process.env.REDIS_URL ? new RedisCache(process.env.REDIS_URL) : new MemoryCache();
  return cache;
}
export const setCache = (c: Cache) => { cache = c; };
