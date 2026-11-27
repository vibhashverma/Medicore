import { Router } from 'express';
import type { Role } from '@medicore/shared-types';
import { config } from '../../config';
import { ah } from '../../lib/http';
import { AppError, forbidden } from '../../lib/errors';
import { audit } from '../../lib/audit';
import { pool } from '../../db/pool';
import { authorize } from '../../middleware/core';
import { getCache } from '../../lib/cache';

export const analyticsRouter = Router();

// Which roles may see which aggregate report (least privilege). All reports are de-identified aggregates.
const REPORTS: Record<string, { path: string; roles: Role[] }> = {
  utilization: { path: '/v1/reports/utilization', roles: ['admin', 'receptionist', 'doctor'] },
  'wait-times': { path: '/v1/reports/wait-times', roles: ['admin', 'receptionist', 'doctor'] },
  'lab-turnaround': { path: '/v1/reports/lab-turnaround', roles: ['admin', 'lab_technician', 'doctor'] },
  population: { path: '/v1/reports/population', roles: ['admin', 'doctor'] },
};

/** Service-to-service call with timeout + one retry (reports are idempotent GETs, so retrying is safe). */
async function callAnalytics(path: string, qs: string, requestId: string, attempts = 2): Promise<{ status: number; body: any }> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(`${config.ANALYTICS_URL}${path}${qs}`, {
        headers: { 'X-Service-Token': config.SERVICE_TOKEN, 'X-Request-Id': requestId },
        signal: AbortSignal.timeout(5000),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status >= 500 && i < attempts - 1) { lastErr = new Error(`upstream ${res.status}`); continue; }
      return { status: res.status, body };
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

analyticsRouter.get('/:report', authorize('analytics.read'), ah(async (req, res) => {
  const def = REPORTS[req.params.report];
  if (!def) throw new AppError(404, 'NOT_FOUND', 'Unknown report');
  if (!req.user!.roles.some((r) => def.roles.includes(r))) {
    await audit(pool, req, { action: 'ACCESS_DENIED', outcome: 'denied', meta: { attempted: `ANALYTICS_${req.params.report}` } });
    throw forbidden();
  }
  const qs = new URLSearchParams(req.query as Record<string, string>).toString();
  // Reports are de-identified aggregates identical for every permitted role, so the cache key needs no user part.
  // Role checks above ALWAYS run before the cache is consulted.
  const cacheKey = `analytics:${req.params.report}:${qs}`;
  const hit = await getCache().get(cacheKey);
  if (hit) {
    await audit(pool, req, { action: 'ANALYTICS_VIEWED', resourceType: 'report', resourceId: req.params.report, meta: { cached: true } });
    return void res.setHeader('X-Cache', 'HIT').json(JSON.parse(hit));
  }
  try {
    const r = await callAnalytics(def.path, qs ? `?${qs}` : '', String(req.id));
    if (r.status >= 400 && r.status < 500) {
      throw new AppError(r.status === 422 ? 400 : r.status, r.body?.error?.code ?? 'ANALYTICS_REJECTED', r.body?.error?.message ?? 'Analytics request rejected', r.body?.error?.details);
    }
    if (r.status >= 500) throw new AppError(503, 'ANALYTICS_UNAVAILABLE', 'Analytics is temporarily unavailable');
    await audit(pool, req, { action: 'ANALYTICS_VIEWED', resourceType: 'report', resourceId: req.params.report });
    await getCache().set(cacheKey, JSON.stringify(r.body), 60);
    res.setHeader('X-Cache', 'MISS').json(r.body);
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError(503, 'ANALYTICS_UNAVAILABLE', 'Analytics is temporarily unavailable');
  }
}));
