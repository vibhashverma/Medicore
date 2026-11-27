import { Router, type Request } from 'express';
import { z } from 'zod';
import { LAB_TRANSITIONS, canTransition } from '@medicore/shared-types';
import { labOrderSchema, labResultSchema, pagination, uuid } from '@medicore/shared-validation';
import { pool, q, q1, withTx } from '../../db/pool';
import { ah, page, paged, parse } from '../../lib/http';
import { AppError, conflict, forbidden, notFound, unprocessable } from '../../lib/errors';
import { audit } from '../../lib/audit';
import { authorize } from '../../middleware/core';
import { requirePatientAccess } from '../../lib/policy';
import { queueNotification } from '../../lib/notify';
import { idempotent } from '../../lib/idempotency';

export const labRouter = Router();

/** Reference metadata for unit validation (synthetic catalog; educational values only, no clinical advice). */
export const ANALYTES: Record<string, { unit: string; low: number; high: number }> = {
  GLU: { unit: 'mg/dL', low: 70, high: 99 }, HGB: { unit: 'g/dL', low: 12, high: 17 }, WBC: { unit: '10^3/uL', low: 4, high: 11 },
  CHOL: { unit: 'mg/dL', low: 0, high: 200 }, K: { unit: 'mmol/L', low: 3.5, high: 5.1 }, NA: { unit: 'mmol/L', low: 135, high: 145 },
  CREAT: { unit: 'mg/dL', low: 0.6, high: 1.3 },
};

const ORDER_COLS = `l.id, l.encounter_id AS "encounterId", l.patient_id AS "patientId", l.test_code AS "testCode", l.test_name AS "testName", l.status,
  l.ordered_at AS "orderedAt", l.collected_at AS "collectedAt", l.resulted_at AS "resultedAt", l.validated_at AS "validatedAt"`;

async function loadOrder(id: string, c: typeof pool | import('pg').PoolClient = pool, lock = false) {
  const o = await q1(c, `SELECT id, encounter_id, patient_id, ordered_by, test_code, status FROM lab_orders WHERE id=$1 ${lock ? 'FOR UPDATE' : ''}`, [id]);
  if (!o) throw notFound('Lab order');
  return o;
}

labRouter.post('/', authorize('lab.order'), idempotent, ah(async (req, res) => {
  const b = parse(labOrderSchema, req.body);
  const enc = await q1(pool, `SELECT id, patient_id, provider_id, status FROM encounters WHERE id=$1`, [b.encounterId]);
  if (!enc) throw notFound('Encounter');
  await requirePatientAccess(req, enc.patient_id, 'clinical', 'LAB_ORDER_CREATED', { type: 'encounter', id: enc.id });
  if (enc.provider_id !== req.user!.staffId) throw forbidden('Only the encounter\'s doctor may order tests');
  if (enc.status !== 'in_progress') throw conflict('ENCOUNTER_NOT_ACTIVE', `Encounter is ${enc.status}`);
  const o = await q1(pool, `INSERT INTO lab_orders (encounter_id, patient_id, ordered_by, test_code, test_name) VALUES ($1,$2,$3,$4,$5) RETURNING id, status`,
    [enc.id, enc.patient_id, req.user!.staffId, b.testCode, b.testName]);
  res.status(201).json({ data: o });
}));

labRouter.get('/', authorize('lab.read'), ah(async (req, res) => {
  const f = parse(pagination.extend({ status: z.string().optional(), patientId: uuid.optional() }), req.query);
  const u = req.user!;
  const processor = u.roles.includes('lab_technician');
  const args: unknown[] = []; const where = ['true'];
  if (u.roles.includes('patient')) { args.push(u.patientId); where.push(`l.patient_id=$${args.length}`); }
  else if (!processor) {
    if (!f.patientId) throw new AppError(400, 'PATIENT_REQUIRED', 'patientId is required');
    await requirePatientAccess(req, f.patientId, 'clinical', 'LAB_ORDERS_LISTED', { type: 'lab_order' });
  }
  if (f.patientId) { args.push(f.patientId); where.push(`l.patient_id=$${args.length}`); }
  if (f.status) { args.push(f.status); where.push(`l.status=$${args.length}`); }
  if (u.roles.includes('patient')) where.push(`l.status='validated'`);
  const w = where.join(' AND ');
  const total = (await q1(pool, `SELECT count(*)::int n FROM lab_orders l WHERE ${w}`, args))!.n;
  const { limit, offset } = page(f);
  const rows = await q(pool, `SELECT ${ORDER_COLS}, p.mrn AS "patientMrn", p.first_name || ' ' || p.last_name AS "patientName" FROM lab_orders l JOIN patients p ON p.id=l.patient_id WHERE ${w} ORDER BY l.ordered_at DESC LIMIT ${limit} OFFSET ${offset}`, args);
  if (processor) await audit(pool, req, { action: 'LAB_QUEUE_VIEWED', resourceType: 'lab_order', meta: { returned: rows.length } });
  res.json(paged(rows, total, f));
}));

labRouter.get('/:id', authorize('lab.read'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const o = await loadOrder(id);
  const u = req.user!;
  const level = u.roles.includes('lab_technician') ? 'minimal' : 'clinical';
  await requirePatientAccess(req, o.patient_id, level, 'LAB_ORDER_VIEWED', { type: 'lab_order', id });
  const patientView = u.roles.includes('patient');
  if (patientView && o.status !== 'validated') throw notFound('Lab order'); // unvalidated results are not released to patients
  const [order, results] = await Promise.all([
    q1(pool, `SELECT ${ORDER_COLS} FROM lab_orders l WHERE l.id=$1`, [id]),
    q(pool, `SELECT id, analyte, value_num AS value, unit, ref_low AS "refLow", ref_high AS "refHigh", flag, validated_at AS "validatedAt" FROM lab_results WHERE lab_order_id=$1 ${patientView ? 'AND validated_at IS NOT NULL' : ''} ORDER BY created_at`, [id]),
  ]);
  res.json({ data: { ...order, results } });
}));

/** Generic workflow step. Technicians drive collected→received→in_analysis; doctors may cancel their own order. */
async function step(req: Request, to: string, who: 'lab' | 'doctor') {
  const id = parse(uuid, req.params.id);
  return withTx(async (c) => {
    const o = await loadOrder(id, c, true);
    if (who === 'doctor') {
      await requirePatientAccess(req, o.patient_id, 'clinical', `LAB_ORDER_${to.toUpperCase()}`, { type: 'lab_order', id });
      if (o.ordered_by !== req.user!.staffId) throw forbidden();
    } else await requirePatientAccess(req, o.patient_id, 'minimal', `LAB_ORDER_${to.toUpperCase()}`, { type: 'lab_order', id });
    if (!canTransition(LAB_TRANSITIONS, o.status, to)) throw conflict('INVALID_STATE_TRANSITION', `Cannot change a lab order from ${o.status} to ${to}`);
    await c.query(`UPDATE lab_orders SET status=$2, collected_at = CASE WHEN $2='collected' THEN now() ELSE collected_at END, updated_at=now() WHERE id=$1`, [id, to]);
    return { id, status: to };
  });
}
for (const [path, to] of [['collect', 'collected'], ['receive', 'received'], ['start', 'in_analysis'], ['reject', 'rejected']] as const) {
  labRouter.post(`/:id/${path}`, authorize('lab.process'), ah(async (req, res) => { res.json({ data: await step(req, to, 'lab') }); }));
}
labRouter.post('/:id/cancel', authorize('lab.order'), ah(async (req, res) => { res.json({ data: await step(req, 'cancelled', 'doctor') }); }));

labRouter.post('/:id/results', authorize('lab.process'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const b = parse(z.object({ results: z.array(labResultSchema).min(1).max(30) }), req.body);
  // Validate each analyte against reference metadata BEFORE touching the DB.
  const prepared = b.results.map((r) => {
    const meta = ANALYTES[r.analyte.toUpperCase()];
    if (!meta) throw unprocessable('UNKNOWN_ANALYTE', `Unknown analyte ${r.analyte}`);
    if (r.unit !== meta.unit) throw unprocessable('INVALID_UNIT', `${r.analyte} must be reported in ${meta.unit}`);
    const low = r.refLow ?? meta.low; const high = r.refHigh ?? meta.high;
    return { analyte: r.analyte.toUpperCase(), value: r.value, unit: r.unit, low, high, flag: r.value < low ? 'low' : r.value > high ? 'high' : 'normal' };
  });
  const out = await withTx(async (c) => {
    const o = await loadOrder(id, c, true);
    await requirePatientAccess(req, o.patient_id, 'minimal', 'LAB_RESULT_ENTERED', { type: 'lab_order', id });
    if (o.status !== 'in_analysis') throw conflict('INVALID_STATE_TRANSITION', `Results can only be entered while in analysis (is ${o.status})`);
    for (const r of prepared) {
      // composite FK (lab_order_id, patient_id) guarantees the result is attached to this order's patient
      await c.query(`INSERT INTO lab_results (lab_order_id, patient_id, analyte, value_num, unit, ref_low, ref_high, flag, entered_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [id, o.patient_id, r.analyte, r.value, r.unit, r.low, r.high, r.flag, req.user!.id]);
    }
    await c.query(`UPDATE lab_orders SET status='resulted', resulted_at=now(), updated_at=now() WHERE id=$1`, [id]);
    return { id, status: 'resulted', results: prepared.length };
  });
  res.status(201).json({ data: out });
}));

labRouter.post('/:id/validate', authorize('lab.validate'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const out = await withTx(async (c) => {
    const o = await loadOrder(id, c, true);
    await requirePatientAccess(req, o.patient_id, 'minimal', 'LAB_RESULT_VALIDATED', { type: 'lab_order', id });
    if (!canTransition(LAB_TRANSITIONS, o.status, 'validated')) throw conflict('INVALID_STATE_TRANSITION', `Cannot validate a lab order that is ${o.status}`);
    const rs = await q(c, `SELECT entered_by FROM lab_results WHERE lab_order_id=$1`, [id]);
    if (rs.length === 0) throw unprocessable('NO_RESULTS', 'There are no results to validate');
    if (rs.some((r) => r.entered_by === req.user!.id)) throw forbidden('A different technician must validate results you entered');
    await c.query(`UPDATE lab_results SET validated_by=$2, validated_at=now() WHERE lab_order_id=$1`, [id, req.user!.id]);
    await c.query(`UPDATE lab_orders SET status='validated', validated_at=now(), updated_at=now() WHERE id=$1`, [id]);
    await queueNotification(c, { patientId: o.patient_id, type: 'lab_result', key: `lab:${id}:validated`, payload: { labOrderId: id } });
    return { id, status: 'validated' };
  });
  res.json({ data: out });
}));
