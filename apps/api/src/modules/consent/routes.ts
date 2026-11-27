import { Router } from 'express';
import { consentSchema, uuid } from '@medicore/shared-validation';
import { pool, q, q1, withTx } from '../../db/pool';
import { ah, parse } from '../../lib/http';
import { AppError, notFound } from '../../lib/errors';
import { audit } from '../../lib/audit';
import { authorize } from '../../middleware/core';
import { requirePatientAccess } from '../../lib/policy';

export const consentRouter = Router();

const COLS = `id, scope, status, granted_at AS "grantedAt", revoked_at AS "revokedAt"`;

// Patients manage their own consent; receptionists may record it on the patient's behalf (recorded_by is always stored).
consentRouter.get('/patients/:id/consents', authorize('consent.self', 'consent.record'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  await requirePatientAccess(req, id, 'minimal', 'CONSENT_VIEWED', { type: 'consent' });
  const [current, history] = await Promise.all([
    q(pool, `SELECT ${COLS} FROM consents WHERE patient_id=$1 ORDER BY granted_at DESC`, [id]),
    q(pool, `SELECT h.id, h.action, h.at, h.consent_id AS "consentId", c.scope FROM consent_history h JOIN consents c ON c.id=h.consent_id WHERE h.patient_id=$1 ORDER BY h.at DESC LIMIT 100`, [id]),
  ]);
  res.json({ data: { consents: current, history } });
}));

consentRouter.post('/patients/:id/consents', authorize('consent.self', 'consent.record'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { scope } = parse(consentSchema, req.body);
  await requirePatientAccess(req, id, 'minimal', 'CONSENT_GRANT_ATTEMPT', { type: 'consent' });
  const out = await withTx(async (c) => {
    // unique partial index consents_one_active makes a double grant impossible even under races
    const row = await q1(c, `INSERT INTO consents (patient_id, scope, recorded_by) VALUES ($1,$2,$3) RETURNING id`, [id, scope, req.user!.id]);
    await c.query(`INSERT INTO consent_history (consent_id, patient_id, action, actor_id) VALUES ($1,$2,'granted',$3)`, [row.id, id, req.user!.id]);
    await audit(c, req, { action: 'CONSENT_GRANTED', resourceType: 'consent', resourceId: row.id, patientId: id, meta: { scope, onBehalf: !req.user!.roles.includes('patient') } });
    return row;
  });
  res.status(201).json({ data: { id: out.id, scope, status: 'active' } });
}));

consentRouter.post('/consents/:id/revoke', authorize('consent.self', 'consent.record'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const c0 = await q1(pool, `SELECT patient_id FROM consents WHERE id=$1`, [id]);
  if (!c0) throw notFound('Consent');
  await requirePatientAccess(req, c0.patient_id, 'minimal', 'CONSENT_REVOKE_ATTEMPT', { type: 'consent', id });
  await withTx(async (c) => {
    const r = await q1(c, `UPDATE consents SET status='revoked', revoked_at=now() WHERE id=$1 AND status='active' RETURNING scope`, [id]);
    if (!r) throw new AppError(409, 'ALREADY_REVOKED', 'Consent is already revoked');
    await c.query(`INSERT INTO consent_history (consent_id, patient_id, action, actor_id) VALUES ($1,$2,'revoked',$3)`, [id, c0.patient_id, req.user!.id]);
    await audit(c, req, { action: 'CONSENT_REVOKED', resourceType: 'consent', resourceId: id, patientId: c0.patient_id, meta: { scope: r.scope } });
  });
  res.json({ data: { id, status: 'revoked' } });
}));
