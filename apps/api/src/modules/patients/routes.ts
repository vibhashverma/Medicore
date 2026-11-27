import { Router } from 'express';
import { patientCreateSchema, patientQuery, patientUpdateSchema, pagination, uuid } from '@medicore/shared-validation';
import { z } from 'zod';
import { pool, q, q1, withTx } from '../../db/pool';
import { ah, page, paged, parse } from '../../lib/http';
import { AppError, notFound } from '../../lib/errors';
import { audit } from '../../lib/audit';
import { authorize, hasPermission } from '../../middleware/core';
import { decide, requirePatientAccess } from '../../lib/policy';
import { idempotent } from '../../lib/idempotency';

export const patientsRouter = Router();

const MIN_COLS = `p.id, p.mrn, p.first_name AS "firstName", p.last_name AS "lastName", p.date_of_birth AS "dateOfBirth", p.sex,
  p.phone, p.email, p.address, p.status, p.created_at AS "createdAt"`;

patientsRouter.get('/', authorize('patient.read', 'patient.read_minimal'), ah(async (req, res) => {
  const f = parse(patientQuery, req.query);
  const u = req.user!;
  const clinicalOnly = u.roles.every((r) => r === 'doctor' || r === 'nurse');
  const where: string[] = ['p.deleted_at IS NULL'];
  const args: unknown[] = [];
  if (f.q) { args.push(`%${f.q.toLowerCase()}%`); where.push(`(lower(p.last_name) LIKE $${args.length} OR lower(p.first_name) LIKE $${args.length} OR lower(p.mrn) LIKE $${args.length})`); }
  if (f.status) { args.push(f.status); where.push(`p.status = $${args.length}`); }
  if (clinicalOnly) { args.push(u.staffId); where.push(`EXISTS (SELECT 1 FROM patient_care_assignments a WHERE a.patient_id=p.id AND a.staff_id=$${args.length} AND a.active)`); }
  const w = where.join(' AND ');
  const total = (await q1(pool, `SELECT count(*)::int AS n FROM patients p WHERE ${w}`, args))!.n;
  const { limit, offset } = page(f);
  const rows = await q(pool, `SELECT ${MIN_COLS} FROM patients p WHERE ${w} ORDER BY lower(p.last_name), lower(p.first_name) LIMIT ${limit} OFFSET ${offset}`, args);
  await audit(pool, req, { action: 'PATIENT_SEARCH', resourceType: 'patient', meta: { hasQuery: !!f.q, returned: rows.length } });
  res.json(paged(rows, total, f));
}));

patientsRouter.post('/', authorize('patient.register'), idempotent, ah(async (req, res) => {
  const b = parse(patientCreateSchema, req.body);
  const row = await withTx(async (c) => {
    const p = await q1(c, `INSERT INTO patients (mrn, first_name, last_name, date_of_birth, sex, phone, email, address, medical_history, created_by)
      VALUES ('MRN' || lpad(nextval('mrn_seq')::text, 8, '0'), $1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, mrn`,
      [b.firstName, b.lastName, b.dateOfBirth, b.sex, b.phone ?? null, b.email ?? null, b.address ?? null, b.medicalHistory ?? null, req.user!.id]);
    await audit(c, req, { action: 'PATIENT_CREATED', resourceType: 'patient', resourceId: p.id, patientId: p.id });
    return p;
  });
  res.status(201).json({ data: row });
}));

patientsRouter.get('/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  await requirePatientAccess(req, id, 'minimal', 'PATIENT_VIEWED', { type: 'patient', id });
  const p = await q1(pool, `SELECT ${MIN_COLS}, p.medical_history AS "medicalHistory" FROM patients p WHERE p.id=$1`, [id]);
  if (!p) throw notFound('Patient');
  // Clinical content only when the clinical decision (relationship + consent) or self-access passes.
  const clinical = await decide(pool, req.user!, id, 'clinical');
  if (!clinical.ok) delete p.medicalHistory;
  res.json({ data: p });
}));

patientsRouter.patch('/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const b = parse(patientUpdateSchema, req.body);
  const u = req.user!;
  const isSelf = u.roles.includes('patient');
  let allowed: string[];
  if (isSelf) allowed = ['phone', 'email', 'address'];
  else if (hasPermission(u, 'patient.update')) allowed = ['firstName', 'lastName', 'dateOfBirth', 'sex', 'phone', 'email', 'address', 'status'];
  else if (u.roles.includes('doctor')) allowed = ['medicalHistory'];
  else throw new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action');
  const level = u.roles.includes('doctor') ? 'clinical' : 'minimal';
  await requirePatientAccess(req, id, level, 'PATIENT_UPDATED', { type: 'patient', id });
  const cols: Record<string, string> = { firstName: 'first_name', lastName: 'last_name', dateOfBirth: 'date_of_birth', sex: 'sex', phone: 'phone', email: 'email', address: 'address', status: 'status', medicalHistory: 'medical_history' };
  const entries = Object.entries(b).filter(([k]) => allowed.includes(k));
  const rejected = Object.keys(b).filter((k) => !allowed.includes(k));
  if (rejected.length) throw new AppError(403, 'FIELD_NOT_ALLOWED', `Your role cannot change: ${rejected.join(', ')}`);
  const sets = entries.map(([k], i) => `${cols[k]}=$${i + 2}`);
  await pool.query(`UPDATE patients SET ${sets.join(', ')}, updated_at=now() WHERE id=$1`, [id, ...entries.map(([, v]) => v)]);
  await audit(pool, req, { action: 'PATIENT_FIELDS_CHANGED', resourceType: 'patient', resourceId: id, patientId: id, meta: { fields: entries.map(([k]) => k) } });
  res.json({ data: { ok: true } });
}));

// Care team: doctors can add themselves (audited) or a nurse; admin can assign anyone.
patientsRouter.post('/:id/care-assignments', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { staffId } = parse(z.object({ staffId: uuid }), req.body);
  const u = req.user!;
  const isAdmin = u.roles.includes('admin');
  if (!isAdmin && !u.roles.includes('doctor')) throw new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action');
  await requirePatientAccess(req, id, 'minimal', 'CARE_ASSIGNMENT_CHANGED', { type: 'patient', id });
  const target = await q1(pool, `SELECT id, staff_type FROM staff WHERE id=$1 AND active`, [staffId]);
  if (!target || !['doctor', 'nurse'].includes(target.staff_type)) throw new AppError(422, 'INVALID_STAFF', 'Only active doctors or nurses can join a care team');
  if (!isAdmin && staffId !== u.staffId && target.staff_type !== 'nurse') throw new AppError(403, 'FORBIDDEN', 'Doctors may only add themselves or nurses');
  await pool.query(`INSERT INTO patient_care_assignments (patient_id, staff_id) VALUES ($1,$2) ON CONFLICT (patient_id, staff_id) DO UPDATE SET active=true`, [id, staffId]);
  res.status(201).json({ data: { ok: true } });
}));

// Clinical summary — the record most at risk, so the full clinical decision applies.
patientsRouter.get('/:id/summary', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  await requirePatientAccess(req, id, 'clinical', 'CLINICAL_SUMMARY_VIEWED', { type: 'patient', id });
  const isPatient = req.user!.roles.includes('patient');
  const [encounters, diagnoses, medications, labs] = await Promise.all([
    q(pool, `SELECT id, status, chief_complaint AS "chiefComplaint", started_at AS "startedAt", completed_at AS "completedAt" FROM encounters WHERE patient_id=$1 ORDER BY created_at DESC LIMIT 50`, [id]),
    q(pool, `SELECT id, encounter_id AS "encounterId", code, description, created_at AS "createdAt" FROM diagnoses WHERE patient_id=$1 ORDER BY created_at DESC LIMIT 100`, [id]),
    q(pool, `SELECT id, medication, dose_value AS "doseValue", dose_unit AS "doseUnit", frequency, duration_days AS "durationDays", status FROM medication_orders WHERE patient_id=$1 AND status <> 'draft' ORDER BY created_at DESC LIMIT 100`, [id]),
    q(pool, `SELECT id, test_name AS "testName", status, ordered_at AS "orderedAt" FROM lab_orders WHERE patient_id=$1 ${isPatient ? `AND status='validated'` : ''} ORDER BY ordered_at DESC LIMIT 100`, [id]),
  ]);
  res.json({ data: { encounters, diagnoses, medications, labs } });
}));

patientsRouter.get('/:id/appointments', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const f = parse(pagination, req.query);
  await requirePatientAccess(req, id, 'minimal', 'PATIENT_APPOINTMENTS_VIEWED', { type: 'patient', id });
  const { limit, offset } = page(f);
  const total = (await q1(pool, `SELECT count(*)::int n FROM appointments WHERE patient_id=$1`, [id]))!.n;
  const rows = await q(pool, `SELECT a.id, a.start_at AS "startAt", a.end_at AS "endAt", a.status, a.reason, a.provider_id AS "providerId",
    s.first_name || ' ' || s.last_name AS "providerName" FROM appointments a JOIN staff s ON s.id=a.provider_id
    WHERE a.patient_id=$1 ORDER BY a.start_at DESC LIMIT ${limit} OFFSET ${offset}`, [id]);
  res.json(paged(rows, total, f));
}));
