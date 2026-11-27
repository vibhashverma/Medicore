import { Db, q1 } from '../../db/pool';
import { notFound } from '../../lib/errors';
import { getFhirClient, FhirError } from './client';
import { toFhirAppointment, toFhirEncounter, toFhirObservation, toFhirPatient, type ResourceType } from './mappers';

/** Loads a local record and maps it to FHIR. Returns the owning patientId so callers can authorize + consent-check. */
export async function loadResource(db: Db, type: ResourceType, id: string): Promise<{ resource: any; patientId: string }> {
  let row: any;
  switch (type) {
    case 'Patient':
      row = await q1(db, `SELECT * FROM patients WHERE id=$1 AND deleted_at IS NULL`, [id]);
      if (!row) throw notFound('Patient');
      return { resource: toFhirPatient(row), patientId: row.id };
    case 'Appointment':
      row = await q1(db, `SELECT * FROM appointments WHERE id=$1`, [id]);
      if (!row) throw notFound('Appointment');
      return { resource: toFhirAppointment(row), patientId: row.patient_id };
    case 'Encounter':
      row = await q1(db, `SELECT * FROM encounters WHERE id=$1`, [id]);
      if (!row) throw notFound('Encounter');
      return { resource: toFhirEncounter(row), patientId: row.patient_id };
    case 'Observation':
      row = await q1(db, `SELECT * FROM observations WHERE id=$1`, [id]);
      if (!row) throw notFound('Observation');
      return { resource: toFhirObservation(row), patientId: row.patient_id };
  }
}

/**
 * Exports one resource. Safe to run repeatedly (idempotent PUT + upserted sync record).
 * Retryable failures throw so the job layer backs off; permanent failures are recorded and NOT retried.
 */
export async function exportResource(db: Db, type: ResourceType, localId: string): Promise<void> {
  const { resource } = await loadResource(db, type, localId);
  await db.query(`INSERT INTO fhir_sync_records (resource_type, local_id, direction, status) VALUES ($1,$2,'export','pending') ON CONFLICT (resource_type, local_id, direction) DO NOTHING`, [type, localId]);
  try {
    const r = await getFhirClient().put(type, localId, resource);
    await db.query(`UPDATE fhir_sync_records SET status='synced', remote_id=$3, attempts=attempts+1, last_error=NULL, updated_at=now() WHERE resource_type=$1 AND local_id=$2 AND direction='export'`, [type, localId, r.id]);
  } catch (e) {
    const retryable = e instanceof FhirError ? e.retryable : true;
    await db.query(`UPDATE fhir_sync_records SET status=$3, attempts=attempts+1, last_error=$4, updated_at=now() WHERE resource_type=$1 AND local_id=$2 AND direction='export'`,
      [type, localId, retryable ? 'pending' : 'failed', (e as Error).message.slice(0, 200)]);
    if (retryable) throw e;
  }
}
