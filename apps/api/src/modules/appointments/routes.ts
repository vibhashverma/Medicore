import { Router, type Request } from 'express';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { APPOINTMENT_TRANSITIONS, canTransition } from '@medicore/shared-types';
import { appointmentCancelSchema, appointmentCreateSchema, appointmentRescheduleSchema, pagination, uuid, waitlistSchema } from '@medicore/shared-validation';
import { pool, q, q1, withTx } from '../../db/pool';
import { ah, page, paged, parse } from '../../lib/http';
import { AppError, conflict, forbidden, notFound, unprocessable } from '../../lib/errors';
import { audit } from '../../lib/audit';
import { authorize, hasPermission } from '../../middleware/core';
import { idempotent } from '../../lib/idempotency';
import { queueNotification } from '../../lib/notify';
import { enqueue } from '../../lib/jobs';
import { withinWorkingHours } from '../org/routes';

export const appointmentsRouter = Router();

const COLS = `a.id, a.patient_id AS "patientId", a.provider_id AS "providerId", a.start_at AS "startAt", a.end_at AS "endAt", a.status, a.reason,
  a.rescheduled_from AS "rescheduledFrom", ps.first_name || ' ' || ps.last_name AS "providerName",
  p.first_name || ' ' || p.last_name AS "patientName", p.mrn AS "patientMrn"`;
const FROM = `FROM appointments a JOIN staff ps ON ps.id=a.provider_id JOIN patients p ON p.id=a.patient_id`;

/** Loads an appointment and enforces who may see/touch it. Cross-patient/other-provider => 404 (no enumeration). */
async function loadAuthorized(req: Request, id: string, c: PoolClient | typeof pool = pool, lock = false) {
  const a = await q1(c, `SELECT a.*, ${COLS.replace(/a\.id, /, '')} ${FROM} WHERE a.id=$1 ${lock ? 'FOR UPDATE OF a' : ''}`, [id]);
  const u = req.user!;
  let ok = !!a;
  if (a) {
    if (u.roles.includes('patient')) ok = u.patientId === a.patient_id;
    else if (u.roles.includes('doctor') && !hasPermission({ ...u, roles: u.roles.filter((r) => r !== 'doctor') }, 'appointment.manage')) ok = u.staffId === a.provider_id;
    else if (u.roles.includes('nurse') && !u.roles.some((r) => ['receptionist', 'admin'].includes(r))) {
      ok = !!(u.staffId && await q1(c, `SELECT 1 FROM patient_care_assignments WHERE patient_id=$1 AND staff_id=$2 AND active`, [a.patient_id, u.staffId]));
    }
  }
  if (!ok) {
    await audit(pool, req, { action: 'ACCESS_DENIED', outcome: 'denied', resourceType: 'appointment', resourceId: id, patientId: a?.patient_id, meta: { attempted: 'APPOINTMENT_ACCESS' } });
    throw notFound('Appointment');
  }
  return a;
}

appointmentsRouter.get('/', authorize('appointment.read', 'appointment.own'), ah(async (req, res) => {
  const f = parse(pagination.extend({ providerId: uuid.optional(), patientId: uuid.optional(), status: z.string().optional(), from: z.string().datetime({ offset: true }).optional(), to: z.string().datetime({ offset: true }).optional() }), req.query);
  const u = req.user!; const args: unknown[] = []; const where = ['true'];
  const add = (sql: string, v: unknown) => { args.push(v); where.push(sql.replace('?', `$${args.length}`)); };
  if (u.roles.includes('patient')) add('a.patient_id = ?', u.patientId);
  else if (u.roles.includes('doctor') && !u.roles.some((r) => ['receptionist', 'admin'].includes(r))) add('a.provider_id = ?', u.staffId);
  else if (u.roles.includes('nurse') && !u.roles.some((r) => ['receptionist', 'admin'].includes(r))) add(`EXISTS (SELECT 1 FROM patient_care_assignments x WHERE x.patient_id=a.patient_id AND x.staff_id=? AND x.active)`, u.staffId);
  if (f.providerId) add('a.provider_id = ?', f.providerId);
  if (f.patientId) add('a.patient_id = ?', f.patientId);
  if (f.status) add('a.status = ?', f.status);
  if (f.from) add('a.end_at >= ?', f.from);
  if (f.to) add('a.start_at <= ?', f.to);
  const w = where.join(' AND ');
  const total = (await q1(pool, `SELECT count(*)::int n ${FROM} WHERE ${w}`, args))!.n;
  const { limit, offset } = page(f);
  const rows = await q(pool, `SELECT ${COLS} ${FROM} WHERE ${w} ORDER BY a.start_at LIMIT ${limit} OFFSET ${offset}`, args);
  res.json(paged(rows, total, f));
}));

appointmentsRouter.post('/', authorize('appointment.book', 'appointment.own'), idempotent, ah(async (req, res) => {
  const b = parse(appointmentCreateSchema, req.body);
  const u = req.user!;
  const patientId = u.roles.includes('patient') ? u.patientId! : b.patientId;
  if (u.roles.includes('patient') && b.patientId !== u.patientId) {
    await audit(pool, req, { action: 'ACCESS_DENIED', outcome: 'denied', patientId: b.patientId, resourceType: 'appointment', meta: { attempted: 'BOOK_FOR_OTHER_PATIENT' } });
    throw notFound('Patient');
  }
  const prov = await q1(pool, `SELECT slot_minutes FROM providers p JOIN staff s ON s.id=p.staff_id WHERE p.staff_id=$1 AND s.active`, [b.providerId]);
  if (!prov) throw notFound('Provider');
  const start = new Date(b.startAt);
  const end = new Date(start.getTime() + (b.durationMinutes ?? prov.slot_minutes) * 60_000);
  if (start.getTime() <= Date.now()) throw unprocessable('IN_THE_PAST', 'Appointments must be in the future');
  if (!(await withinWorkingHours(b.providerId, start, end))) throw unprocessable('OUTSIDE_WORKING_HOURS', 'The provider does not work at that time');
  if (await q1(pool, `SELECT 1 FROM provider_time_off WHERE provider_id=$1 AND starts_at < $3 AND ends_at > $2`, [b.providerId, start, end])) {
    throw unprocessable('PROVIDER_UNAVAILABLE', 'The provider is unavailable at that time');
  }
  if (!(await q1(pool, `SELECT 1 FROM patients WHERE id=$1 AND status='active' AND deleted_at IS NULL`, [patientId]))) throw notFound('Patient');

  const row = await withTx(async (c) => {
    // The exclusion constraint is the real guard against double-booking; it fires even under concurrent requests.
    const a = await q1(c, `INSERT INTO appointments (patient_id, provider_id, start_at, end_at, reason, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, start_at`,
      [patientId, b.providerId, start, end, b.reason ?? null, u.id]);
    await c.query(`INSERT INTO patient_care_assignments (patient_id, staff_id) VALUES ($1,$2) ON CONFLICT (patient_id, staff_id) DO UPDATE SET active=true`, [patientId, b.providerId]);
    await queueNotification(c, { patientId, type: 'appointment_confirmation', key: `appt:${a.id}:confirm`, payload: { appointmentId: a.id } });
    const remindAt = new Date(start.getTime() - 24 * 3600_000);
    if (remindAt.getTime() > Date.now()) await enqueue(c, 'appointment_reminder', `appt:${a.id}:reminder`, { appointmentId: a.id }, remindAt);
    await audit(c, req, { action: 'APPOINTMENT_CREATED', resourceType: 'appointment', resourceId: a.id, patientId });
    return a;
  });
  res.status(201).json({ data: { id: row.id, startAt: row.start_at, endAt: end.toISOString(), status: 'scheduled' } });
}));

appointmentsRouter.get('/:id', authorize('appointment.read', 'appointment.own'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const a = await loadAuthorized(req, id);
  await audit(pool, req, { action: 'APPOINTMENT_VIEWED', resourceType: 'appointment', resourceId: id, patientId: a.patient_id });
  const { patient_id, provider_id, start_at, end_at, ...rest } = a;
  res.json({ data: { id: a.id, patientId: patient_id, providerId: provider_id, startAt: start_at, endAt: end_at, status: a.status, reason: a.reason, providerName: a.providerName, patientName: a.patientName, ...(rest.rescheduled_from ? { rescheduledFrom: rest.rescheduled_from } : {}) } });
}));

/** Shared state-machine step: locks the row, validates the transition, applies side effects, audits. */
async function transition(req: Request, id: string, to: string, opts: { reason?: string; patientAllowed?: boolean } = {}) {
  return withTx(async (c) => {
    const a = await loadAuthorized(req, id, c, true);
    const u = req.user!;
    if (u.roles.includes('patient') && !opts.patientAllowed) throw forbidden();
    if (!canTransition(APPOINTMENT_TRANSITIONS, a.status, to)) {
      throw conflict('INVALID_STATE_TRANSITION', `Cannot change an appointment from ${a.status} to ${to}`);
    }
    await c.query(`UPDATE appointments SET status=$2, cancel_reason=COALESCE($3,cancel_reason), checked_in_at = CASE WHEN $2='checked_in' THEN now() ELSE checked_in_at END, updated_at=now() WHERE id=$1`, [id, to, opts.reason ?? null]);
    if (to === 'cancelled') {
      await queueNotification(c, { patientId: a.patient_id, type: 'appointment_cancellation', key: `appt:${id}:cancel`, payload: { appointmentId: id } });
      await enqueue(c, 'waitlist_offer', `waitlist:${id}`, { appointmentId: id });
    }
    await audit(c, req, { action: `APPOINTMENT_${to.toUpperCase()}`, resourceType: 'appointment', resourceId: id, patientId: a.patient_id, meta: { from: a.status } });
    return { id, status: to };
  });
}

appointmentsRouter.post('/:id/cancel', authorize('appointment.manage', 'appointment.own'), ah(async (req, res) => {
  const { reason } = parse(appointmentCancelSchema, req.body ?? {});
  res.json({ data: await transition(req, parse(uuid, req.params.id), 'cancelled', { reason, patientAllowed: true }) });
}));
appointmentsRouter.post('/:id/confirm', authorize('appointment.manage'), ah(async (req, res) => {
  res.json({ data: await transition(req, parse(uuid, req.params.id), 'confirmed') });
}));
appointmentsRouter.post('/:id/check-in', authorize('appointment.manage'), ah(async (req, res) => {
  res.json({ data: await transition(req, parse(uuid, req.params.id), 'checked_in') });
}));
appointmentsRouter.post('/:id/no-show', authorize('appointment.manage'), ah(async (req, res) => {
  res.json({ data: await transition(req, parse(uuid, req.params.id), 'no_show') });
}));

appointmentsRouter.post('/:id/reschedule', authorize('appointment.manage', 'appointment.own'), idempotent, ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const b = parse(appointmentRescheduleSchema, req.body);
  const start = new Date(b.startAt);
  if (start.getTime() <= Date.now()) throw unprocessable('IN_THE_PAST', 'Appointments must be in the future');
  const out = await withTx(async (c) => {
    const a = await loadAuthorized(req, id, c, true);
    if (!['scheduled', 'confirmed'].includes(a.status)) throw conflict('INVALID_STATE_TRANSITION', `Cannot reschedule a ${a.status} appointment`);
    const minutes = b.durationMinutes ?? Math.round((+new Date(a.end_at) - +new Date(a.start_at)) / 60_000);
    const end = new Date(start.getTime() + minutes * 60_000);
    if (!(await withinWorkingHours(a.provider_id, start, end))) throw unprocessable('OUTSIDE_WORKING_HOURS', 'The provider does not work at that time');
    // Free the old slot first (same tx) so a small shift does not collide with itself; a conflict rolls everything back.
    await c.query(`UPDATE appointments SET status='cancelled', cancel_reason='rescheduled', updated_at=now() WHERE id=$1`, [id]);
    const n = await q1(c, `INSERT INTO appointments (patient_id, provider_id, start_at, end_at, reason, rescheduled_from, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [a.patient_id, a.provider_id, start, end, a.reason, id, req.user!.id]);
    await queueNotification(c, { patientId: a.patient_id, type: 'appointment_confirmation', key: `appt:${n.id}:confirm`, payload: { appointmentId: n.id, rescheduled: true } });
    await enqueue(c, 'waitlist_offer', `waitlist:${id}`, { appointmentId: id });
    await audit(c, req, { action: 'APPOINTMENT_RESCHEDULED', resourceType: 'appointment', resourceId: n.id, patientId: a.patient_id, meta: { from: id } });
    return { id: n.id, startAt: start.toISOString(), endAt: end.toISOString(), status: 'scheduled', rescheduledFrom: id };
  });
  res.status(201).json({ data: out });
}));

// ---------- waiting list ----------
export const waitlistRouter = Router();
waitlistRouter.get('/', authorize('waitlist.manage', 'appointment.own'), ah(async (req, res) => {
  const f = parse(pagination.extend({ providerId: uuid.optional(), status: z.string().optional() }), req.query);
  const u = req.user!; const args: unknown[] = []; const where = ['true'];
  if (u.roles.includes('patient')) { args.push(u.patientId); where.push(`w.patient_id=$${args.length}`); }
  if (f.providerId) { args.push(f.providerId); where.push(`w.provider_id=$${args.length}`); }
  if (f.status) { args.push(f.status); where.push(`w.status=$${args.length}`); }
  const w = where.join(' AND ');
  const total = (await q1(pool, `SELECT count(*)::int n FROM waiting_list w WHERE ${w}`, args))!.n;
  const { limit, offset } = page(f);
  const rows = await q(pool, `SELECT w.id, w.patient_id AS "patientId", w.provider_id AS "providerId", w.earliest_at AS "earliestAt", w.latest_at AS "latestAt", w.status,
    p.first_name || ' ' || p.last_name AS "patientName", s.first_name || ' ' || s.last_name AS "providerName"
    FROM waiting_list w JOIN patients p ON p.id=w.patient_id JOIN staff s ON s.id=w.provider_id WHERE ${w} ORDER BY w.created_at LIMIT ${limit} OFFSET ${offset}`, args);
  res.json(paged(rows, total, f));
}));
waitlistRouter.post('/', authorize('waitlist.manage', 'appointment.own'), ah(async (req, res) => {
  const b = parse(waitlistSchema, req.body);
  const u = req.user!;
  if (u.roles.includes('patient') && b.patientId !== u.patientId) throw notFound('Patient');
  const r = await q1(pool, `INSERT INTO waiting_list (patient_id, provider_id, earliest_at, latest_at) VALUES ($1,$2,$3,$4) RETURNING id`, [b.patientId, b.providerId, b.earliestAt, b.latestAt]);
  await audit(pool, req, { action: 'WAITLIST_JOINED', resourceType: 'waiting_list', resourceId: r.id, patientId: b.patientId });
  res.status(201).json({ data: r });
}));
waitlistRouter.delete('/:id', authorize('waitlist.manage', 'appointment.own'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const u = req.user!;
  const r = await q1(pool, `UPDATE waiting_list SET status='removed' WHERE id=$1 AND status IN ('waiting','offered') AND ($2::uuid IS NULL OR patient_id=$2) RETURNING patient_id`, [id, u.roles.includes('patient') ? u.patientId : null]);
  if (!r) throw notFound('Waiting list entry');
  await audit(pool, req, { action: 'WAITLIST_REMOVED', resourceType: 'waiting_list', resourceId: id, patientId: r.patient_id });
  res.json({ data: { ok: true } });
}));

export { AppError };
