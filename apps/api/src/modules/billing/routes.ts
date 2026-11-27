import { Router } from 'express';
import { z } from 'zod';
import { INVOICE_TRANSITIONS, canTransition } from '@medicore/shared-types';
import { invoiceCreateSchema, pagination, uuid } from '@medicore/shared-validation';
import { pool, q, q1, withTx } from '../../db/pool';
import { ah, page, paged, parse } from '../../lib/http';
import { conflict, notFound } from '../../lib/errors';
import { audit } from '../../lib/audit';
import { authorize } from '../../middleware/core';
import { requirePatientAccess } from '../../lib/policy';
import { queueNotification } from '../../lib/notify';
import { idempotent } from '../../lib/idempotency';

export const billingRouter = Router();

const COLS = `i.id, i.number, i.patient_id AS "patientId", i.encounter_id AS "encounterId", i.status, i.total_cents AS "totalCents", i.currency,
  i.issued_at AS "issuedAt", i.paid_at AS "paidAt", i.created_at AS "createdAt"`;

billingRouter.get('/', authorize('billing.read'), ah(async (req, res) => {
  const f = parse(pagination.extend({ status: z.string().optional(), patientId: uuid.optional() }), req.query);
  const u = req.user!; const args: unknown[] = []; const where = ['true'];
  if (u.roles.includes('patient')) { args.push(u.patientId); where.push(`i.patient_id=$${args.length}`); where.push(`i.status <> 'draft'`); }
  if (f.patientId) { args.push(f.patientId); where.push(`i.patient_id=$${args.length}`); }
  if (f.status) { args.push(f.status); where.push(`i.status=$${args.length}`); }
  const w = where.join(' AND ');
  const total = (await q1(pool, `SELECT count(*)::int n FROM invoices i WHERE ${w}`, args))!.n;
  const { limit, offset } = page(f);
  const rows = await q(pool, `SELECT ${COLS}, p.first_name || ' ' || p.last_name AS "patientName" FROM invoices i JOIN patients p ON p.id=i.patient_id WHERE ${w} ORDER BY i.created_at DESC LIMIT ${limit} OFFSET ${offset}`, args);
  await audit(pool, req, { action: 'INVOICES_LISTED', resourceType: 'invoice', meta: { returned: rows.length } });
  res.json(paged(rows, total, f));
}));

billingRouter.post('/', authorize('billing.manage'), idempotent, ah(async (req, res) => {
  const b = parse(invoiceCreateSchema, req.body);
  await requirePatientAccess(req, b.patientId, 'minimal', 'INVOICE_CREATED', { type: 'invoice' });
  const out = await withTx(async (c) => {
    if (b.encounterId && !(await q1(c, `SELECT 1 FROM encounters WHERE id=$1 AND patient_id=$2`, [b.encounterId, b.patientId]))) throw notFound('Encounter');
    const total = b.items.reduce((s, i) => s + i.quantity * i.unitCents, 0); // totals are computed server-side only
    const inv = await q1(c, `INSERT INTO invoices (number, patient_id, encounter_id, total_cents, created_by) VALUES ('INV-' || lpad(nextval('invoice_seq')::text, 8, '0'), $1,$2,$3,$4) RETURNING id, number`,
      [b.patientId, b.encounterId ?? null, total, req.user!.id]);
    for (const i of b.items) await c.query(`INSERT INTO invoice_items (invoice_id, description, quantity, unit_cents) VALUES ($1,$2,$3,$4)`, [inv.id, i.description, i.quantity, i.unitCents]);
    await audit(c, req, { action: 'INVOICE_CREATED', resourceType: 'invoice', resourceId: inv.id, patientId: b.patientId, meta: { items: b.items.length } });
    return { id: inv.id, number: inv.number, totalCents: total, status: 'draft' };
  });
  res.status(201).json({ data: out });
}));

billingRouter.get('/:id', authorize('billing.read'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const inv = await q1(pool, `SELECT ${COLS} FROM invoices i WHERE i.id=$1`, [id]);
  if (!inv) throw notFound('Invoice');
  await requirePatientAccess(req, inv.patientId, 'minimal', 'INVOICE_VIEWED', { type: 'invoice', id });
  if (req.user!.roles.includes('patient') && inv.status === 'draft') throw notFound('Invoice');
  const items = await q(pool, `SELECT id, description, quantity, unit_cents AS "unitCents" FROM invoice_items WHERE invoice_id=$1 ORDER BY id`, [id]);
  res.json({ data: { ...inv, items } });
}));

async function invStep(req: import('express').Request, to: string) {
  const id = parse(uuid, req.params.id);
  return withTx(async (c) => {
    const inv = await q1(c, `SELECT id, patient_id, status, number FROM invoices WHERE id=$1 FOR UPDATE`, [id]);
    if (!inv) throw notFound('Invoice');
    await requirePatientAccess(req, inv.patient_id, 'minimal', `INVOICE_${to.toUpperCase()}`, { type: 'invoice', id });
    if (!canTransition(INVOICE_TRANSITIONS, inv.status, to)) throw conflict('INVALID_STATE_TRANSITION', `Cannot change an invoice from ${inv.status} to ${to}`);
    await c.query(`UPDATE invoices SET status=$2, issued_at = CASE WHEN $2='issued' THEN now() ELSE issued_at END, paid_at = CASE WHEN $2='paid_simulated' THEN now() ELSE paid_at END, updated_at=now() WHERE id=$1`, [id, to]);
    if (to === 'issued') await queueNotification(c, { patientId: inv.patient_id, type: 'billing', key: `invoice:${id}:issued`, payload: { invoiceId: id, number: inv.number } });
    return { id, status: to, ...(to === 'paid_simulated' ? { simulated: true } : {}) };
  });
}
billingRouter.post('/:id/issue', authorize('billing.manage'), ah(async (req, res) => { res.json({ data: await invStep(req, 'issued') }); }));
billingRouter.post('/:id/pay-simulated', authorize('billing.manage'), ah(async (req, res) => { res.json({ data: await invStep(req, 'paid_simulated') }); }));
billingRouter.post('/:id/void', authorize('billing.manage'), ah(async (req, res) => { res.json({ data: await invStep(req, 'void') }); }));
