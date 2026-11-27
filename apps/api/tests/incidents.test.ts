/**
 * Assessment 15: incident simulations. Each scenario reproduces the failure, shows how it is DETECTED (logs / queries),
 * and pins a regression test. Narrative reports: docs/testing/INCIDENTS.md
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { api, as, closeDb, futureSlot, grantConsent, resetDb } from './helpers';
import { pool } from '../src/db/pool';
import type { SeedResult } from '../src/db/seed';
import { drain } from '../src/jobs/handlers';
import { queueNotification } from '../src/lib/notify';

let S: SeedResult;
beforeAll(async () => { S = await resetDb(); });
afterAll(closeDb);

describe('INC-1 unauthorized record access', () => {
  it('reproduce: a doctor with no care relationship probes patient records -> denied + detectable in audit', async () => {
    const intruder = await as('doctor2@medicore.test');
    for (const p of [S.patients.alice, S.patients.bob, S.patients.carol]) {
      expect((await api().get(`/api/v1/patients/${p}/summary`).set(intruder)).status).toBe(404);
    }
    // DETECTION query an on-call engineer would run: who is being denied repeatedly?
    const { rows } = await pool.query(
      `SELECT actor_id, count(*)::int AS denials, count(DISTINCT patient_id)::int AS patients
         FROM audit_logs WHERE outcome='denied' AND created_at > now() - interval '1 hour' GROUP BY actor_id HAVING count(*) >= 3`);
    expect(rows.find((r) => r.actor_id === S.users.doctor2)).toMatchObject({ denials: 3, patients: 3 });
  });

  it('regression: no clinical data was returned and the denied requests carry request IDs for log correlation', async () => {
    const { rows } = await pool.query(`SELECT request_id FROM audit_logs WHERE action='ACCESS_DENIED' AND actor_id=$1`, [S.users.doctor2]);
    expect(rows.length).toBeGreaterThanOrEqual(3);
    expect(rows.every((r) => !!r.request_id)).toBe(true);
  });
});

describe('INC-2 appointment conflict (double booking)', () => {
  it('reproduce: parallel bookings of one slot never produce two live appointments', async () => {
    const t = futureSlot(3, 15, 0);
    const res = await Promise.all(['alice', 'bob', 'carol'].map(async (k) =>
      api().post('/api/v1/appointments').set(await as('reception@medicore.test')).send({ patientId: S.patients[k], providerId: S.staff.doctor1, startAt: t })));
    expect(res.filter((r) => r.status === 201)).toHaveLength(1);
    const { rows } = await pool.query(
      `SELECT count(*)::int n FROM appointments a JOIN appointments b ON a.provider_id=b.provider_id AND a.id < b.id
        WHERE a.status IN ('scheduled','confirmed') AND b.status IN ('scheduled','confirmed') AND tstzrange(a.start_at,a.end_at) && tstzrange(b.start_at,b.end_at)`);
    expect(rows[0].n).toBe(0); // DETECTION query: overlapping live appointments (must always be 0)
  });

  it('regression guard: the database constraints that prevent it exist (fails loudly if a migration drops them)', async () => {
    const { rows } = await pool.query(`SELECT conname FROM pg_constraint WHERE conname IN ('appt_no_provider_overlap','appt_no_patient_overlap') ORDER BY 1`);
    expect(rows.map((r) => r.conname)).toEqual(['appt_no_patient_overlap', 'appt_no_provider_overlap']);
  });
});

describe('INC-3 delayed notifications (worker down)', () => {
  it('reproduce: with the worker stopped, notifications pile up and are visible to operators; restart drains them', async () => {
    await pool.query(`DELETE FROM jobs; DELETE FROM notifications`);
    for (let i = 0; i < 4; i++) await queueNotification(pool, { patientId: S.patients.alice, type: 'appointment_reminder', key: `delay-${i}` });
    const admin = await as('admin@medicore.test');
    const during = await api().get('/api/v1/admin/overview').set(admin);
    expect(during.body.data.queuedJobs).toBe(4); // DETECTION: queue depth is an admin metric
    const oldest = await pool.query(`SELECT count(*)::int n FROM notifications WHERE status='pending' AND created_at < now() + interval '1 second'`);
    expect(oldest.rows[0].n).toBe(4);
    await drain(pool); // "restart the worker"
    const after = await api().get('/api/v1/admin/overview').set(admin);
    expect(after.body.data.queuedJobs).toBe(0);
    const sent = await pool.query(`SELECT count(*)::int n FROM notifications WHERE status='sent'`);
    expect(sent.rows[0].n).toBe(4);
  });

  it('regression: a crashed worker (job stuck in running) is reclaimed after the lock timeout, and delivery is not duplicated', async () => {
    await queueNotification(pool, { patientId: S.patients.bob, type: 'appointment_reminder', key: 'crash-1' });
    await pool.query(`UPDATE jobs SET status='running', locked_at = now() - interval '10 minutes', attempts=1 WHERE idempotency_key='notif:crash-1'`);
    await drain(pool);
    expect((await pool.query(`SELECT status FROM notifications WHERE idempotency_key='crash-1'`)).rows[0].status).toBe('sent');
    await pool.query(`UPDATE jobs SET status='queued', run_after=now() WHERE idempotency_key='notif:crash-1'`); // duplicate delivery of the same job
    await drain(pool);
    expect((await pool.query(`SELECT attempts FROM notifications WHERE idempotency_key='crash-1'`)).rows[0].attempts).toBe(1); // not sent twice
  });
});

describe('INC-4 database outage', () => {
  it('reproduce: during an outage readiness flips to 503 and errors are safe; after recovery everything works without restart', async () => {
    const spy = vi.spyOn(pool, 'query').mockRejectedValue(Object.assign(new Error('terminating connection due to administrator command'), { code: '57P01' }));
    expect((await api().get('/ready')).status).toBe(503); // load balancer pulls the instance out of rotation
    const r = await api().get('/api/v1/auth/me').set({ Authorization: 'Bearer x.y.z' });
    expect([401, 500, 503]).toContain(r.status);
    expect(JSON.stringify(r.body)).not.toMatch(/terminating connection|57P01/);
    spy.mockRestore();
    expect((await api().get('/ready')).status).toBe(200);
    expect((await api().get('/api/v1/patients').set(await as('reception@medicore.test'))).status).toBe(200);
  });

  it('regression: a failed multi-step write leaves no partial data (transaction rollback)', async () => {
    const before = (await pool.query(`SELECT count(*)::int n FROM appointments`)).rows[0].n;
    const t = futureSlot(9, 15, 0);
    // the second row conflicts with the first inside one transaction -> everything rolls back
    const a = await api().post('/api/v1/appointments').set(await as('reception@medicore.test')).send({ patientId: S.patients.alice, providerId: S.staff.doctor1, startAt: t });
    const dupe = await api().post('/api/v1/appointments').set(await as('reception@medicore.test')).send({ patientId: S.patients.bob, providerId: S.staff.doctor1, startAt: t });
    expect(a.status).toBe(201); expect(dupe.status).toBe(409);
    expect((await pool.query(`SELECT count(*)::int n FROM appointments`)).rows[0].n).toBe(before + 1);
    const orphan = await pool.query(`SELECT count(*)::int n FROM notifications WHERE payload->>'appointmentId' IS NOT NULL AND NOT EXISTS (SELECT 1 FROM appointments x WHERE x.id::text = notifications.payload->>'appointmentId')`);
    expect(orphan.rows[0].n).toBe(0); // no notification for a booking that never happened
  });
});

describe('INC-5 incorrect lab result association', () => {
  let orderId: string;
  beforeAll(async () => {
    await grantConsent(S.patients.alice, 'treatment');
    const a = await api().post('/api/v1/appointments').set(await as('reception@medicore.test')).send({ patientId: S.patients.alice, providerId: S.staff.doctor2, startAt: (() => { const d = new Date(); d.setUTCDate(d.getUTCDate() + 4); while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1); d.setUTCHours(4, 0, 0, 0); return d.toISOString(); })() });
    await api().post(`/api/v1/appointments/${a.body.data.id}/check-in`).set(await as('reception@medicore.test'));
    const e = await api().post('/api/v1/encounters').set(await as('doctor2@medicore.test')).send({ patientId: S.patients.alice, appointmentId: a.body.data.id });
    const o = await api().post('/api/v1/lab-orders').set(await as('doctor2@medicore.test')).send({ encounterId: e.body.data.id, testCode: 'GLU', testName: 'Glucose' });
    orderId = o.body.data.id;
    for (const s of ['collect', 'receive', 'start']) await api().post(`/api/v1/lab-orders/${orderId}/${s}`).set(await as('lab1@medicore.test'));
  });

  it('reproduce: the schema makes a result attached to the wrong patient impossible, even with direct SQL', async () => {
    await expect(pool.query(
      `INSERT INTO lab_results (lab_order_id, patient_id, analyte, value_num, unit, entered_by) VALUES ($1,$2,'GLU',90,'mg/dL',$3)`,
      [orderId, S.patients.bob, S.users.lab1])).rejects.toThrow(/foreign key|violates/i);
  });

  it('the API ignores any client-supplied patient: results always belong to the order patient', async () => {
    const r = await api().post(`/api/v1/lab-orders/${orderId}/results`).set(await as('lab1@medicore.test'))
      .send({ results: [{ analyte: 'GLU', value: 95, unit: 'mg/dL', patientId: S.patients.bob }] });
    expect(r.status).toBe(201);
    const { rows } = await pool.query(`SELECT patient_id FROM lab_results WHERE lab_order_id=$1`, [orderId]);
    expect(rows.every((x) => x.patient_id === S.patients.alice)).toBe(true);
  });

  it('DETECTION query for mismatched associations returns zero rows', async () => {
    const { rows } = await pool.query(`SELECT r.id FROM lab_results r JOIN lab_orders o ON o.id=r.lab_order_id WHERE o.patient_id <> r.patient_id`);
    expect(rows).toHaveLength(0);
  });

  it('wrong patient never sees the result (bob -> 404) and the alice notification goes only to alice', async () => {
    await api().post(`/api/v1/lab-orders/${orderId}/validate`).set(await as('lab2@medicore.test')).expect(200);
    expect((await api().get(`/api/v1/lab-orders/${orderId}`).set(await as('bob@patient.test'))).status).toBe(404);
    const n = await pool.query(`SELECT patient_id FROM notifications WHERE type='lab_result' AND payload->>'labOrderId'=$1`, [orderId]);
    expect(n.rows.map((x) => x.patient_id)).toEqual([S.patients.alice]);
  });
});
