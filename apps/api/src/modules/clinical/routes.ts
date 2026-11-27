import { Router, type Request } from 'express';
import { z } from 'zod';
import { ENCOUNTER_TRANSITIONS, PRESCRIPTION_TRANSITIONS, canTransition } from '@medicore/shared-types';
import { diagnosisSchema, encounterCreateSchema, noteSchema, observationSchema, pagination, prescriptionSchema, uuid } from '@medicore/shared-validation';
import { pool, q, q1, withTx } from '../../db/pool';
import { ah, page, paged, parse } from '../../lib/http';
import { AppError, conflict, forbidden, notFound } from '../../lib/errors';
import { audit } from '../../lib/audit';
import { authorize } from '../../middleware/core';
import { requirePatientAccess } from '../../lib/policy';
import { idempotent } from '../../lib/idempotency';

export const encountersRouter = Router();
export const prescriptionsRouter = Router();

async function loadEncounter(id: string) {
  const e = await q1(pool, `SELECT id, patient_id, provider_id, appointment_id, status, chief_complaint, started_at, completed_at FROM encounters WHERE id=$1`, [id]);
  if (!e) throw notFound('Encounter');
  return e;
}
const requireOwnProvider = (req: Request, providerId: string) => {
  if (!req.user!.roles.includes('doctor') || req.user!.staffId !== providerId) throw forbidden('Only the encounter\'s doctor may do this');
};

// ---------- encounters ----------
encountersRouter.get('/', authorize('encounter.read'), ah(async (req, res) => {
  const f = parse(pagination.extend({ patientId: uuid }), req.query);
  await requirePatientAccess(req, f.patientId, 'clinical', 'ENCOUNTERS_LISTED', { type: 'encounter' });
  const { limit, offset } = page(f);
  const total = (await q1(pool, `SELECT count(*)::int n FROM encounters WHERE patient_id=$1`, [f.patientId]))!.n;
  const rows = await q(pool, `SELECT e.id, e.status, e.chief_complaint AS "chiefComplaint", e.started_at AS "startedAt", e.completed_at AS "completedAt",
    s.first_name || ' ' || s.last_name AS "providerName" FROM encounters e JOIN staff s ON s.id=e.provider_id WHERE e.patient_id=$1 ORDER BY e.created_at DESC LIMIT ${limit} OFFSET ${offset}`, [f.patientId]);
  res.json(paged(rows, total, f));
}));

// Doctor's worklist (own open/in-progress encounters) — no patient parameter, scoped to the caller.
encountersRouter.get('/mine', authorize('encounter.manage'), ah(async (req, res) => {
  const rows = await q(pool, `SELECT e.id, e.status, e.patient_id AS "patientId", p.first_name || ' ' || p.last_name AS "patientName", p.mrn, e.chief_complaint AS "chiefComplaint", e.started_at AS "startedAt"
    FROM encounters e JOIN patients p ON p.id=e.patient_id WHERE e.provider_id=$1 AND e.status IN ('open','in_progress') ORDER BY e.created_at DESC LIMIT 100`, [req.user!.staffId]);
  res.json({ data: rows });
}));

encountersRouter.post('/', authorize('encounter.manage'), idempotent, ah(async (req, res) => {
  const b = parse(encounterCreateSchema, req.body);
  const staffId = req.user!.staffId!;
  // Starting care requires a care relationship AND active treatment consent.
  await requirePatientAccess(req, b.patientId, 'clinical', 'ENCOUNTER_START_ATTEMPT', { type: 'encounter' });
  const out = await withTx(async (c) => {
    if (b.appointmentId) {
      const a = await q1(c, `SELECT patient_id, provider_id, status FROM appointments WHERE id=$1 FOR UPDATE`, [b.appointmentId]);
      if (!a || a.patient_id !== b.patientId || a.provider_id !== staffId) throw new AppError(422, 'APPOINTMENT_MISMATCH', 'Appointment does not match this patient and doctor');
      if (a.status !== 'checked_in') throw conflict('INVALID_STATE_TRANSITION', `Appointment must be checked in (is ${a.status})`);
    }
    const e = await q1(c, `INSERT INTO encounters (patient_id, provider_id, appointment_id, chief_complaint, status, started_at)
      VALUES ($1,$2,$3,$4,'in_progress', now()) RETURNING id`, [b.patientId, staffId, b.appointmentId ?? null, b.chiefComplaint ?? null]);
    if (b.appointmentId) await c.query(`UPDATE appointments SET status='in_progress', updated_at=now() WHERE id=$1`, [b.appointmentId]);
    await audit(c, req, { action: 'ENCOUNTER_STARTED', resourceType: 'encounter', resourceId: e.id, patientId: b.patientId });
    return e;
  });
  res.status(201).json({ data: { id: out.id, status: 'in_progress' } });
}));

encountersRouter.get('/:id', authorize('encounter.read'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const e = await loadEncounter(id);
  await requirePatientAccess(req, e.patient_id, 'clinical', 'ENCOUNTER_VIEWED', { type: 'encounter', id });
  const isPatient = req.user!.roles.includes('patient');
  const [notes, observations, diagnoses, prescriptions, labs] = await Promise.all([
    isPatient ? Promise.resolve([]) : q(pool, `SELECT n.id, n.body, n.created_at AS "createdAt", s.first_name || ' ' || s.last_name AS author FROM encounter_notes n LEFT JOIN staff s ON s.user_id=n.author_id WHERE n.encounter_id=$1 ORDER BY n.created_at`, [id]),
    q(pool, `SELECT id, code, display, value_num AS value, unit, recorded_at AS "recordedAt" FROM observations WHERE encounter_id=$1 ORDER BY recorded_at`, [id]),
    q(pool, `SELECT id, code, description, created_at AS "createdAt" FROM diagnoses WHERE encounter_id=$1 ORDER BY created_at`, [id]),
    q(pool, `SELECT id, medication, dose_value AS "doseValue", dose_unit AS "doseUnit", frequency, duration_days AS "durationDays", status FROM medication_orders WHERE encounter_id=$1 ${isPatient ? `AND status <> 'draft'` : ''} ORDER BY created_at`, [id]),
    q(pool, `SELECT id, test_code AS "testCode", test_name AS "testName", status FROM lab_orders WHERE encounter_id=$1 ORDER BY ordered_at`, [id]),
  ]);
  res.json({ data: { id: e.id, patientId: e.patient_id, providerId: e.provider_id, status: e.status, chiefComplaint: e.chief_complaint, startedAt: e.started_at, completedAt: e.completed_at, notes, observations, diagnoses, prescriptions, labs } });
}));

/** Order matters: authorize BEFORE revealing state, so outsiders only ever see 404. */
async function requireInProgress(req: Request, id: string, action: string) {
  const e = await loadEncounter(id);
  await requirePatientAccess(req, e.patient_id, 'clinical', action, { type: 'encounter', id });
  if (e.status !== 'in_progress') throw conflict('ENCOUNTER_NOT_ACTIVE', `Encounter is ${e.status}; it can no longer be changed`);
  return e;
}

encountersRouter.post('/:id/notes', authorize('encounter.manage', 'encounter.support'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const b = parse(noteSchema, req.body);
  await requireInProgress(req, id, 'ENCOUNTER_NOTE_ADDED');
  const n = await q1(pool, `INSERT INTO encounter_notes (encounter_id, author_id, body) VALUES ($1,$2,$3) RETURNING id`, [id, req.user!.id, b.body]);
  res.status(201).json({ data: n });
}));

encountersRouter.post('/:id/observations', authorize('encounter.manage', 'encounter.support'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const b = parse(observationSchema, req.body);
  const e = await requireInProgress(req, id, 'OBSERVATION_RECORDED');
  const o = await q1(pool, `INSERT INTO observations (encounter_id, patient_id, code, display, value_num, unit, recorded_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [id, e.patient_id, b.code, b.display, b.value, b.unit, req.user!.id]);
  res.status(201).json({ data: o });
}));

encountersRouter.post('/:id/diagnoses', authorize('diagnosis.write'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const b = parse(diagnosisSchema, req.body);
  const e = await requireInProgress(req, id, 'DIAGNOSIS_ADDED');
  requireOwnProvider(req, e.provider_id);
  const d = await q1(pool, `INSERT INTO diagnoses (encounter_id, patient_id, code, description, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [id, e.patient_id, b.code, b.description, req.user!.id]);
  res.status(201).json({ data: d });
}));

encountersRouter.post('/:id/complete', authorize('encounter.manage'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const out = await withTx(async (c) => {
    const e = await q1(c, `SELECT id, patient_id, provider_id, appointment_id, status FROM encounters WHERE id=$1 FOR UPDATE`, [id]);
    if (!e) throw notFound('Encounter');
    requireOwnProvider(req, e.provider_id);
    if (!canTransition(ENCOUNTER_TRANSITIONS, e.status, 'completed')) throw conflict('INVALID_STATE_TRANSITION', `Cannot complete an encounter that is ${e.status}`);
    await c.query(`UPDATE encounters SET status='completed', completed_at=now(), updated_at=now() WHERE id=$1`, [id]);
    if (e.appointment_id) await c.query(`UPDATE appointments SET status='completed', updated_at=now() WHERE id=$1 AND status='in_progress'`, [e.appointment_id]);
    await audit(c, req, { action: 'ENCOUNTER_COMPLETED', resourceType: 'encounter', resourceId: id, patientId: e.patient_id });
    return { id, status: 'completed' };
  });
  res.json({ data: out });
}));

// ---------- prescriptions ----------
const RX_COLS = `m.id, m.encounter_id AS "encounterId", m.patient_id AS "patientId", m.medication, m.dose_value AS "doseValue", m.dose_unit AS "doseUnit", m.frequency, m.duration_days AS "durationDays", m.status, m.created_at AS "createdAt"`;

encountersRouter.post('/:id/prescriptions', authorize('prescription.write'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const b = parse(prescriptionSchema, req.body);
  const e = await requireInProgress(req, id, 'PRESCRIPTION_CREATED');
  requireOwnProvider(req, e.provider_id);
  const r = await q1(pool, `INSERT INTO medication_orders (encounter_id, patient_id, prescriber_id, medication, dose_value, dose_unit, frequency, duration_days)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, status`, [id, e.patient_id, req.user!.staffId, b.medication, b.doseValue, b.doseUnit, b.frequency, b.durationDays]);
  res.status(201).json({ data: r });
}));

prescriptionsRouter.get('/', authorize('prescription.read'), ah(async (req, res) => {
  const f = parse(pagination.extend({ patientId: uuid }), req.query);
  await requirePatientAccess(req, f.patientId, 'clinical', 'PRESCRIPTIONS_LISTED', { type: 'prescription' });
  const hideDraft = req.user!.roles.includes('patient') || req.user!.roles.includes('nurse');
  const { limit, offset } = page(f);
  const total = (await q1(pool, `SELECT count(*)::int n FROM medication_orders m WHERE m.patient_id=$1 ${hideDraft ? `AND m.status<>'draft'` : ''}`, [f.patientId]))!.n;
  const rows = await q(pool, `SELECT ${RX_COLS} FROM medication_orders m WHERE m.patient_id=$1 ${hideDraft ? `AND m.status<>'draft'` : ''} ORDER BY m.created_at DESC LIMIT ${limit} OFFSET ${offset}`, [f.patientId]);
  res.json(paged(rows, total, f));
}));

async function rxTransition(req: Request, to: string) {
  const id = parse(uuid, req.params.id);
  return withTx(async (c) => {
    const m = await q1(c, `SELECT id, patient_id, prescriber_id, status FROM medication_orders WHERE id=$1 FOR UPDATE`, [id]);
    if (!m) throw notFound('Prescription');
    await requirePatientAccess(req, m.patient_id, 'clinical', `PRESCRIPTION_${to.toUpperCase()}`, { type: 'prescription', id });
    requireOwnProvider(req, m.prescriber_id);
    if (!canTransition(PRESCRIPTION_TRANSITIONS, m.status, to)) throw conflict('INVALID_STATE_TRANSITION', `Cannot change a prescription from ${m.status} to ${to}`);
    // unique partial index rx_one_active rejects a second active order for the same medication (-> 409 DUPLICATE)
    await c.query(`UPDATE medication_orders SET status=$2, updated_at=now() WHERE id=$1`, [id, to]);
    return { id, status: to };
  });
}
for (const [path, to] of [['activate', 'active'], ['cancel', 'cancelled'], ['discontinue', 'discontinued'], ['complete', 'completed']] as const) {
  prescriptionsRouter.post(`/:id/${path}`, authorize('prescription.write'), ah(async (req, res) => { res.json({ data: await rxTransition(req, to) }); }));
}

export { z };
