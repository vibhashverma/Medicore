import { Router } from 'express';
import argon2 from 'argon2';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { departmentSchema, pagination, scheduleSchema, staffCreateSchema, uuid } from '@medicore/shared-validation';
import { pool, q, q1, withTx } from '../../db/pool';
import { ah, page, paged, parse } from '../../lib/http';
import { AppError, notFound } from '../../lib/errors';
import { audit } from '../../lib/audit';
import { authorize } from '../../middleware/core';

export const orgRouter = Router();

// ---------- departments ----------
orgRouter.get('/departments', authorize('department.read'), ah(async (_req, res) => {
  res.json({ data: await q(pool, `SELECT id, code, name, active FROM departments ORDER BY name`) });
}));
orgRouter.post('/departments', authorize('department.manage'), ah(async (req, res) => {
  const b = parse(departmentSchema, req.body);
  const d = await q1(pool, `INSERT INTO departments (code, name) VALUES ($1,$2) RETURNING id, code, name, active`, [b.code, b.name]);
  await audit(pool, req, { action: 'DEPARTMENT_CREATED', resourceType: 'department', resourceId: d.id });
  res.status(201).json({ data: d });
}));
orgRouter.patch('/departments/:id', authorize('department.manage'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const b = parse(departmentSchema.partial().extend({ active: z.boolean().optional() }), req.body);
  const d = await q1(pool, `UPDATE departments SET code=COALESCE($2,code), name=COALESCE($3,name), active=COALESCE($4,active) WHERE id=$1 RETURNING id, code, name, active`, [id, b.code ?? null, b.name ?? null, b.active ?? null]);
  if (!d) throw notFound('Department');
  await audit(pool, req, { action: 'DEPARTMENT_UPDATED', resourceType: 'department', resourceId: id });
  res.json({ data: d });
}));

// ---------- staff (admin) ----------
orgRouter.get('/staff', authorize('staff.manage'), ah(async (req, res) => {
  const f = parse(pagination.extend({ staffType: z.string().optional(), departmentId: uuid.optional() }), req.query);
  const { limit, offset } = page(f);
  const args: unknown[] = []; const where = ['true'];
  if (f.staffType) { args.push(f.staffType); where.push(`s.staff_type=$${args.length}`); }
  if (f.departmentId) { args.push(f.departmentId); where.push(`s.department_id=$${args.length}`); }
  const w = where.join(' AND ');
  const total = (await q1(pool, `SELECT count(*)::int n FROM staff s WHERE ${w}`, args))!.n;
  const rows = await q(pool, `SELECT s.id, s.first_name AS "firstName", s.last_name AS "lastName", s.staff_type AS "staffType", s.active,
    s.department_id AS "departmentId", d.name AS "departmentName", u.email, u.status AS "accountStatus"
    FROM staff s JOIN users u ON u.id=s.user_id LEFT JOIN departments d ON d.id=s.department_id
    WHERE ${w} ORDER BY s.last_name, s.first_name LIMIT ${limit} OFFSET ${offset}`, args);
  res.json(paged(rows, total, f));
}));

orgRouter.post('/staff', authorize('staff.manage'), ah(async (req, res) => {
  const b = parse(staffCreateSchema, req.body);
  const hash = await argon2.hash(b.password);
  const out = await withTx(async (c) => {
    const u = await q1(c, `INSERT INTO users (email, password_hash) VALUES ($1,$2) RETURNING id`, [b.email, hash]);
    await c.query(`INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE name=$2`, [u.id, b.staffType]);
    const s = await q1(c, `INSERT INTO staff (user_id, department_id, first_name, last_name, staff_type, license_no) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [u.id, b.departmentId ?? null, b.firstName, b.lastName, b.staffType, b.licenseNo ?? null]);
    if (b.staffType === 'doctor') {
      await c.query(`INSERT INTO providers (staff_id, specialty, timezone) VALUES ($1,$2,$3)`, [s.id, b.specialty ?? 'General Medicine', b.timezone ?? 'UTC']);
    }
    await audit(c, req, { action: 'STAFF_CREATED', resourceType: 'staff', resourceId: s.id, meta: { staffType: b.staffType } });
    return { id: s.id, userId: u.id };
  });
  res.status(201).json({ data: out });
}));

orgRouter.patch('/staff/:id', authorize('staff.manage'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const b = parse(z.object({ departmentId: uuid.nullable().optional(), active: z.boolean().optional() }), req.body);
  await withTx(async (c) => {
    const s = await q1(c, `UPDATE staff SET department_id = CASE WHEN $2::boolean THEN $3::uuid ELSE department_id END, active=COALESCE($4,active), updated_at=now() WHERE id=$1 RETURNING user_id`,
      [id, 'departmentId' in b, b.departmentId ?? null, b.active ?? null]);
    if (!s) throw notFound('Staff member');
    if (b.active !== undefined) {
      await c.query(`UPDATE users SET status=$2, updated_at=now() WHERE id=$1`, [s.user_id, b.active ? 'active' : 'disabled']);
      if (!b.active) await c.query(`UPDATE sessions SET revoked_at=COALESCE(revoked_at, now()) WHERE user_id=$1`, [s.user_id]);
    }
    await audit(c, req, { action: 'STAFF_UPDATED', resourceType: 'staff', resourceId: id, meta: { fields: Object.keys(b) } });
  });
  res.json({ data: { ok: true } });
}));

orgRouter.get('/roles', authorize('staff.manage'), ah(async (_req, res) => {
  res.json({ data: await q(pool, `SELECT r.name, COALESCE(array_agg(rp.permission_code ORDER BY rp.permission_code) FILTER (WHERE rp.permission_code IS NOT NULL), '{}') AS permissions
    FROM roles r LEFT JOIN role_permissions rp ON rp.role_id=r.id GROUP BY r.name ORDER BY r.name`) });
}));

// ---------- providers & schedules ----------
orgRouter.get('/providers', authorize('provider.read'), ah(async (req, res) => {
  const f = parse(z.object({ departmentId: uuid.optional() }), req.query);
  const rows = await q(pool, `SELECT p.staff_id AS id, s.first_name AS "firstName", s.last_name AS "lastName", p.specialty, p.timezone, p.slot_minutes AS "slotMinutes",
    s.department_id AS "departmentId", d.name AS "departmentName"
    FROM providers p JOIN staff s ON s.id=p.staff_id LEFT JOIN departments d ON d.id=s.department_id
    WHERE s.active AND ($1::uuid IS NULL OR s.department_id=$1) ORDER BY s.last_name`, [f.departmentId ?? null]);
  res.json({ data: rows });
}));

orgRouter.get('/providers/:id/schedules', authorize('provider.read'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  res.json({ data: await q(pool, `SELECT id, weekday, to_char(start_time,'HH24:MI') AS "startTime", to_char(end_time,'HH24:MI') AS "endTime" FROM provider_schedules WHERE provider_id=$1 ORDER BY weekday, start_time`, [id]) });
}));

orgRouter.put('/providers/:id/schedules', authorize('schedule.manage'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const items = parse(z.object({ schedules: z.array(scheduleSchema).max(50) }), req.body).schedules;
  await withTx(async (c) => {
    if (!(await q1(c, `SELECT 1 FROM providers WHERE staff_id=$1`, [id]))) throw notFound('Provider');
    await c.query(`DELETE FROM provider_schedules WHERE provider_id=$1`, [id]);
    for (const s of items) await c.query(`INSERT INTO provider_schedules (provider_id, weekday, start_time, end_time) VALUES ($1,$2,$3,$4)`, [id, s.weekday, s.startTime, s.endTime]);
    await audit(c, req, { action: 'SCHEDULE_REPLACED', resourceType: 'provider', resourceId: id, meta: { windows: items.length } });
  });
  res.json({ data: { ok: true } });
}));

orgRouter.post('/providers/:id/time-off', authorize('schedule.manage'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const b = parse(z.object({ startsAt: z.string().datetime({ offset: true }), endsAt: z.string().datetime({ offset: true }), reason: z.string().max(200).optional() })
    .refine((t) => t.endsAt > t.startsAt, 'endsAt must be after startsAt'), req.body);
  const r = await q1(pool, `INSERT INTO provider_time_off (provider_id, starts_at, ends_at, reason) VALUES ($1,$2,$3,$4) RETURNING id`, [id, b.startsAt, b.endsAt, b.reason ?? null]);
  await audit(pool, req, { action: 'TIME_OFF_ADDED', resourceType: 'provider', resourceId: id });
  res.status(201).json({ data: r });
}));

/** Free slots for a provider on a calendar date, expressed in the PROVIDER's time zone and returned in UTC. */
orgRouter.get('/providers/:id/availability', authorize('provider.read'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { date } = parse(z.object({ date: z.string().date() }), req.query);
  const slots = await availableSlots(id, date);
  res.json({ data: slots });
}));

export async function availableSlots(providerId: string, date: string) {
  const prov = await q1(pool, `SELECT timezone, slot_minutes FROM providers WHERE staff_id=$1`, [providerId]);
  if (!prov) throw notFound('Provider');
  const day = DateTime.fromISO(date, { zone: prov.timezone });
  if (!day.isValid) throw new AppError(400, 'INVALID_DATE', 'Invalid date');
  const weekday = day.weekday % 7; // Luxon: Mon=1..Sun=7 -> 0=Sun
  const windows = await q(pool, `SELECT to_char(start_time,'HH24:MI') AS s, to_char(end_time,'HH24:MI') AS e FROM provider_schedules WHERE provider_id=$1 AND weekday=$2 ORDER BY start_time`, [providerId, weekday]);
  const dayStart = day.startOf('day').toUTC().toISO()!; const dayEnd = day.endOf('day').toUTC().toISO()!;
  const [busy, off] = await Promise.all([
    q(pool, `SELECT start_at, end_at FROM appointments WHERE provider_id=$1 AND status IN ('scheduled','confirmed','checked_in','in_progress') AND start_at < $3 AND end_at > $2`, [providerId, dayStart, dayEnd]),
    q(pool, `SELECT starts_at, ends_at FROM provider_time_off WHERE provider_id=$1 AND starts_at < $3 AND ends_at > $2`, [providerId, dayStart, dayEnd]),
  ]);
  const blocked = [...busy.map((b) => [+new Date(b.start_at), +new Date(b.end_at)]), ...off.map((b) => [+new Date(b.starts_at), +new Date(b.ends_at)])];
  const now = Date.now();
  const out: { startAt: string; endAt: string }[] = [];
  for (const w of windows) {
    let cur = DateTime.fromISO(`${date}T${w.s}`, { zone: prov.timezone });
    const end = DateTime.fromISO(`${date}T${w.e}`, { zone: prov.timezone });
    while (cur.plus({ minutes: prov.slot_minutes }) <= end) {
      const s = +cur.toMillis(); const e = s + prov.slot_minutes * 60_000;
      if (s > now && !blocked.some(([bs, be]) => s < be && e > bs)) out.push({ startAt: cur.toUTC().toISO()!, endAt: DateTime.fromMillis(e).toUTC().toISO()! });
      cur = cur.plus({ minutes: prov.slot_minutes });
    }
  }
  return out;
}

/** True if [start,end) lies fully inside one of the provider's working windows (provider-local time). */
export async function withinWorkingHours(providerId: string, start: Date, end: Date): Promise<boolean> {
  const prov = await q1(pool, `SELECT timezone FROM providers WHERE staff_id=$1`, [providerId]);
  if (!prov) throw notFound('Provider');
  const s = DateTime.fromJSDate(start, { zone: prov.timezone }); const e = DateTime.fromJSDate(end, { zone: prov.timezone });
  if (s.toISODate() !== e.toISODate()) return false;
  const windows = await q(pool, `SELECT to_char(start_time,'HH24:MI') AS s, to_char(end_time,'HH24:MI') AS e FROM provider_schedules WHERE provider_id=$1 AND weekday=$2`, [providerId, s.weekday % 7]);
  const hm = (d: DateTime) => d.toFormat('HH:mm');
  return windows.some((w) => hm(s) >= w.s && hm(e) <= w.e);
}
