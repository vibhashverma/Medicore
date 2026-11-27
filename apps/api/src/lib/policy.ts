import type { Request } from 'express';
import type { ConsentScope } from '@medicore/shared-types';
import { Db, pool, q1 } from '../db/pool';
import { audit } from './audit';
import { AppError, notFound } from './errors';
import type { AuthUser } from '../types';

/**
 * Record-level authorization. Answers: may THIS user touch THIS patient's record?
 *  - patient:            only their own record
 *  - doctor / nurse:     clinical access needs a care relationship AND active 'treatment' consent
 *  - receptionist/lab/billing/admin: demographics only ('minimal'), never clinical content
 * Denials for people with no relationship return 404 (not 403) so IDs cannot be enumerated.
 */
export type AccessLevel = 'minimal' | 'clinical';

export async function hasActiveConsent(db: Db, patientId: string, scope: ConsentScope): Promise<boolean> {
  return !!(await q1(db, `SELECT 1 FROM consents WHERE patient_id=$1 AND scope=$2 AND status='active'`, [patientId, scope]));
}

export async function hasCareRelationship(db: Db, staffId: string, patientId: string): Promise<boolean> {
  return !!(await q1(db,
    `SELECT 1 FROM patient_care_assignments WHERE patient_id=$1 AND staff_id=$2 AND active
     UNION ALL SELECT 1 FROM encounters WHERE patient_id=$1 AND provider_id=$2 AND status IN ('open','in_progress')
     LIMIT 1`, [patientId, staffId]));
}

export type Decision = { ok: true } | { ok: false; status: 403 | 404; code: string; reason: string };

export async function decide(db: Db, user: AuthUser, patientId: string, level: AccessLevel): Promise<Decision> {
  const exists = await q1(db, `SELECT 1 FROM patients WHERE id=$1 AND deleted_at IS NULL`, [patientId]);
  if (!exists) return { ok: false, status: 404, code: 'NOT_FOUND', reason: 'no_such_patient' };

  if (user.roles.includes('patient')) {
    return user.patientId === patientId ? { ok: true } : { ok: false, status: 404, code: 'NOT_FOUND', reason: 'cross_patient' };
  }
  if (level === 'minimal') {
    const allowed = user.roles.some((r) => ['receptionist', 'doctor', 'nurse', 'lab_technician', 'billing_officer', 'admin'].includes(r));
    return allowed ? { ok: true } : { ok: false, status: 403, code: 'FORBIDDEN', reason: 'role' };
  }
  // clinical
  if (!user.roles.some((r) => r === 'doctor' || r === 'nurse') || !user.staffId) {
    return { ok: false, status: 403, code: 'FORBIDDEN', reason: 'role_not_clinical' };
  }
  if (!(await hasCareRelationship(db, user.staffId, patientId))) return { ok: false, status: 404, code: 'NOT_FOUND', reason: 'no_care_relationship' };
  if (!(await hasActiveConsent(db, patientId, 'treatment'))) return { ok: false, status: 403, code: 'CONSENT_REQUIRED', reason: 'consent_missing_or_revoked' };
  return { ok: true };
}

/** Throws (and audits the denial) unless access is allowed. Audits successful PHI access too. */
export async function requirePatientAccess(req: Request, patientId: string, level: AccessLevel, action: string, resource?: { type: string; id?: string }) {
  const db = pool;
  const user = req.user!;
  const d = await decide(db, user, patientId, level);
  if (!d.ok) {
    await audit(db, req, { action: 'ACCESS_DENIED', outcome: 'denied', patientId: d.reason === 'no_such_patient' ? null : patientId,
      resourceType: resource?.type, resourceId: resource?.id, meta: { attempted: action, reason: d.reason } });
    throw d.status === 404 ? notFound() : new AppError(403, d.code, d.code === 'CONSENT_REQUIRED' ? 'Patient consent is required for this access' : 'You do not have permission to perform this action');
  }
  await audit(db, req, { action, patientId, resourceType: resource?.type, resourceId: resource?.id });
}
