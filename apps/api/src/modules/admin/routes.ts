import { Router } from 'express';
import { auditQuery, pagination, uuid } from '@medicore/shared-validation';
import { pool, q, q1 } from '../../db/pool';
import { ah, page, paged, parse } from '../../lib/http';
import { notFound } from '../../lib/errors';
import { audit } from '../../lib/audit';
import { authorize } from '../../middleware/core';
import { listFailed, retryFailed } from '../../lib/jobs';

export const adminRouter = Router();

adminRouter.get('/audit-logs', authorize('audit.read'), ah(async (req, res) => {
  const f = parse(auditQuery, req.query);
  const args: unknown[] = []; const where = ['true'];
  const add = (sql: string, v: unknown) => { args.push(v); where.push(sql.replace('?', `$${args.length}`)); };
  if (f.action) add('action = ?', f.action);
  if (f.patientId) add('patient_id = ?', f.patientId);
  if (f.actorId) add('actor_id = ?', f.actorId);
  if (f.outcome) add('outcome = ?', f.outcome);
  const w = where.join(' AND ');
  const total = (await q1(pool, `SELECT count(*)::int n FROM audit_logs WHERE ${w}`, args))!.n;
  const { limit, offset } = page(f);
  const rows = await q(pool, `SELECT id, request_id AS "requestId", actor_id AS "actorId", actor_role AS "actorRole", action, resource_type AS "resourceType", resource_id AS "resourceId",
    patient_id AS "patientId", outcome, ip, meta, created_at AS "createdAt" FROM audit_logs WHERE ${w} ORDER BY id DESC LIMIT ${limit} OFFSET ${offset}`, args);
  await audit(pool, req, { action: 'AUDIT_LOG_VIEWED', resourceType: 'audit_log', meta: { filters: Object.keys(req.query) } });
  res.json(paged(rows, total, f));
}));

// Patients can see who accessed THEIR record (role + action + time, not staff identity).
adminRouter.get('/me/access-history', authorize('audit.read_own'), ah(async (req, res) => {
  const f = parse(pagination, req.query);
  const pid = req.user!.patientId;
  if (!pid) throw notFound('Patient');
  const { limit, offset } = page(f);
  const total = (await q1(pool, `SELECT count(*)::int n FROM audit_logs WHERE patient_id=$1 AND actor_id IS DISTINCT FROM $2`, [pid, req.user!.id]))!.n;
  const rows = await q(pool, `SELECT id, actor_role AS "actorRole", action, outcome, created_at AS "createdAt" FROM audit_logs
    WHERE patient_id=$1 AND actor_id IS DISTINCT FROM $2 ORDER BY id DESC LIMIT ${limit} OFFSET ${offset}`, [pid, req.user!.id]);
  res.json(paged(rows, total, f));
}));

adminRouter.get('/notifications', authorize('notification.read'), ah(async (req, res) => {
  const f = parse(pagination, req.query);
  const u = req.user!; const own = u.roles.includes('patient');
  const { limit, offset } = page(f);
  const args = own ? [u.patientId] : [];
  const w = own ? 'WHERE patient_id=$1' : '';
  const total = (await q1(pool, `SELECT count(*)::int n FROM notifications ${w}`, args))!.n;
  const rows = await q(pool, `SELECT id, type, channel, status, attempts, created_at AS "createdAt", sent_at AS "sentAt" ${own ? '' : ', last_error AS "lastError"'} FROM notifications ${w} ORDER BY created_at DESC LIMIT ${limit} OFFSET ${offset}`, args);
  res.json(paged(rows, total, f));
}));

adminRouter.get('/admin/failed-jobs', authorize('admin.jobs'), ah(async (_req, res) => { res.json({ data: await listFailed(pool) }); }));
adminRouter.post('/admin/failed-jobs/:id/retry', authorize('admin.jobs'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  if (!(await retryFailed(pool, id))) throw notFound('Failed job');
  await audit(pool, req, { action: 'JOB_RETRIED', resourceType: 'job', resourceId: id });
  res.json({ data: { id, status: 'queued' } });
}));

adminRouter.get('/admin/overview', authorize('admin.jobs'), ah(async (_req, res) => {
  const r = await q1(pool, `SELECT
    (SELECT count(*)::int FROM jobs WHERE status='queued') AS "queuedJobs", (SELECT count(*)::int FROM jobs WHERE status='failed') AS "failedJobs",
    (SELECT count(*)::int FROM notifications WHERE status='failed') AS "failedNotifications",
    (SELECT count(*)::int FROM audit_logs WHERE outcome='denied' AND created_at > now() - interval '24 hours') AS "deniedLast24h",
    (SELECT count(*)::int FROM users WHERE status='active') AS "activeUsers"`);
  res.json({ data: r });
}));
