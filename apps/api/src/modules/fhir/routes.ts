import { Router, type Request } from 'express';
import { ZodError, z } from 'zod';
import { pool, q, q1, withTx } from '../../db/pool';
import { ah, parse } from '../../lib/http';
import { AppError, forbidden, unprocessable } from '../../lib/errors';
import { audit } from '../../lib/audit';
import { authorize } from '../../middleware/core';
import { hasActiveConsent, requirePatientAccess } from '../../lib/policy';
import { enqueue } from '../../lib/jobs';
import { uuid } from '@medicore/shared-validation';
import { FhirError, getFhirClient } from './client';
import { fromFhirPatient, SUPPORTED_TYPES, type ResourceType } from './mappers';
import { loadResource } from './service';

export const fhirRouter = Router();
const typeSchema = z.enum(SUPPORTED_TYPES);

/**
 * Who may exchange what:
 *  - doctors: any supported type for patients they treat (clinical decision) + active 'fhir_share' consent
 *  - admins:  Patient demographics and Appointments only (no clinical content) + 'fhir_share' consent
 */
async function authorizeExchange(req: Request, type: ResourceType, patientId: string, action: string) {
  const isDoctor = req.user!.roles.includes('doctor');
  const clinical = type === 'Encounter' || type === 'Observation';
  if (clinical && !isDoctor) throw forbidden('Clinical resources can only be exchanged by the treating doctor');
  await requirePatientAccess(req, patientId, isDoctor ? 'clinical' : 'minimal', action, { type: `fhir_${type.toLowerCase()}` });
  if (!(await hasActiveConsent(pool, patientId, 'fhir_share'))) {
    await audit(pool, req, { action: 'ACCESS_DENIED', outcome: 'denied', patientId, meta: { attempted: action, reason: 'fhir_share_consent_missing' } });
    throw new AppError(403, 'CONSENT_REQUIRED', 'Patient has not consented to data sharing');
  }
}

fhirRouter.get('/:type/:id', authorize('fhir.exchange'), ah(async (req, res) => {
  const type = parse(typeSchema, req.params.type); const id = parse(uuid, req.params.id);
  const { resource, patientId } = await loadResource(pool, type, id);
  await authorizeExchange(req, type, patientId, 'FHIR_EXPORT_READ');
  res.type('application/fhir+json').json(resource);
}));

// Queue an export to the configured FHIR server; processed by the worker with retry/backoff.
fhirRouter.post('/sync', authorize('fhir.exchange'), ah(async (req, res) => {
  const b = parse(z.object({ resourceType: typeSchema, id: uuid }), req.body);
  const { patientId } = await loadResource(pool, b.resourceType, b.id);
  await authorizeExchange(req, b.resourceType, patientId, 'FHIR_EXPORT_QUEUED');
  // key includes a minute bucket: repeated clicks collapse into one job, but later changes can be re-synced
  const key = `fhir:${b.resourceType}:${b.id}:${Math.floor(Date.now() / 60000)}`;
  const queued = await enqueue(pool, 'fhir_export', key, { resourceType: b.resourceType, localId: b.id });
  res.status(202).json({ data: { queued, deduplicated: !queued } });
}));

fhirRouter.get('/sync-status/:type/:id', authorize('fhir.exchange'), ah(async (req, res) => {
  const type = parse(typeSchema, req.params.type); const id = parse(uuid, req.params.id);
  const { patientId } = await loadResource(pool, type, id);
  await authorizeExchange(req, type, patientId, 'FHIR_SYNC_STATUS_VIEWED');
  const rows = await q(pool, `SELECT direction, status, attempts, last_error AS "lastError", updated_at AS "updatedAt" FROM fhir_sync_records WHERE resource_type=$1 AND local_id=$2`, [type, id]);
  res.json({ data: rows });
}));

async function importPatient(req: Request, input: unknown) {
  let p;
  try { p = fromFhirPatient(input); } catch (e) {
    if (e instanceof ZodError) throw unprocessable('INVALID_FHIR_RESOURCE', 'Resource is not a valid FHIR Patient', e.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
    throw e;
  }
  if (!p.remoteId) throw unprocessable('INVALID_FHIR_RESOURCE', 'Patient needs an id or identifier');
  return withTx(async (c) => {
    const dup = await q1(c, `SELECT local_id FROM fhir_sync_records WHERE resource_type='Patient' AND remote_id=$1 AND direction='import'`, [p.remoteId]);
    if (dup) return { id: dup.local_id, created: false };
    const row = await q1(c, `INSERT INTO patients (mrn, first_name, last_name, date_of_birth, sex, phone, email, created_by)
      VALUES ('MRN' || lpad(nextval('mrn_seq')::text, 8, '0'), $1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [p.firstName, p.lastName, p.dateOfBirth, p.sex, p.phone, p.email, req.user!.id]);
    await c.query(`INSERT INTO fhir_sync_records (resource_type, local_id, remote_id, direction, status, attempts) VALUES ('Patient',$1,$2,'import','synced',1)`, [row.id, p.remoteId]);
    await audit(c, req, { action: 'FHIR_PATIENT_IMPORTED', resourceType: 'patient', resourceId: row.id, patientId: row.id, meta: { source: 'fhir' } });
    return { id: row.id, created: true };
  });
}

// Import a Patient resource supplied directly (e.g. file upload / test data).
fhirRouter.post('/import', authorize('fhir.exchange'), ah(async (req, res) => {
  if (!req.user!.roles.includes('admin')) throw forbidden('Only administrators can import patients');
  const out = await importPatient(req, req.body);
  res.status(out.created ? 201 : 200).json({ data: out });
}));

// Pull a Patient from the configured FHIR server and import it.
fhirRouter.post('/import-remote', authorize('fhir.exchange'), ah(async (req, res) => {
  if (!req.user!.roles.includes('admin')) throw forbidden('Only administrators can import patients');
  const { remoteId } = parse(z.object({ remoteId: z.string().regex(/^[\w.-]{1,64}$/) }), req.body);
  let resource: unknown;
  try { resource = await getFhirClient().get('Patient', remoteId); } catch (e) {
    if (e instanceof FhirError) throw new AppError(e.status === 404 ? 404 : 502, e.status === 404 ? 'REMOTE_NOT_FOUND' : 'FHIR_UNAVAILABLE', e.status === 404 ? 'Patient not found on FHIR server' : 'FHIR server is unavailable');
    throw e;
  }
  const out = await importPatient(req, resource);
  res.status(out.created ? 201 : 200).json({ data: out });
}));
