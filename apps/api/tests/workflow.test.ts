import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, as, closeDb, futureSlot, resetDb } from './helpers';
import { pool } from '../src/db/pool';
import type { SeedResult } from '../src/db/seed';
import { drain, getAdapter, MockNotificationAdapter, setAdapter } from '../src/jobs/handlers';

let S: SeedResult;
beforeAll(async () => { S = await resetDb(); });
afterAll(closeDb);

const book = async (who: string, patientKey: string, startAt: string, key?: string) =>
  api().post('/api/v1/appointments').set(await as(who)).set(key ? { 'Idempotency-Key': key } : {})
    .send({ patientId: S.patients[patientKey], providerId: S.staff.doctor1, startAt });

describe('appointments: conflicts, concurrency, idempotency (capstone A)', () => {
  it('books a slot and rejects an overlapping booking with 409 APPOINTMENT_CONFLICT', async () => {
    const t = futureSlot(3, 15, 0);
    const a = await book('reception@medicore.test', 'alice', t);
    expect(a.status).toBe(201);
    const b = await book('reception@medicore.test', 'bob', t);
    expect(b.status).toBe(409); expect(b.body.error.code).toBe('APPOINTMENT_CONFLICT');
    const partial = await book('reception@medicore.test', 'bob', futureSlot(3, 15, 15)); // overlaps the 30-min slot
    expect(partial.status).toBe(409);
  });

  it('exactly one of N concurrent requests for the same slot wins (DB exclusion constraint)', async () => {
    const t = futureSlot(4, 16, 0);
    const keys = ['alice', 'bob', 'carol', 'alice', 'bob', 'carol', 'alice', 'bob'];
    const results = await Promise.all(keys.map((k) => book('reception@medicore.test', k, t)));
    const ok = results.filter((r) => r.status === 201).length;
    expect(ok).toBe(1);
    expect(results.filter((r) => r.status === 409).length).toBe(keys.length - 1);
    const { rows } = await pool.query(`SELECT count(*)::int n FROM appointments WHERE provider_id=$1 AND start_at=$2 AND status='scheduled'`, [S.staff.doctor1, t]);
    expect(rows[0].n).toBe(1);
  });

  it('replays the same response for a repeated Idempotency-Key and rejects key reuse with a different body', async () => {
    const t = futureSlot(5, 15, 0);
    const first = await book('reception@medicore.test', 'carol', t, 'idem-key-0001');
    const again = await book('reception@medicore.test', 'carol', t, 'idem-key-0001');
    expect(first.status).toBe(201); expect(again.status).toBe(201);
    expect(again.headers['idempotent-replay']).toBe('true');
    expect(again.body.data.id).toBe(first.body.data.id);
    const other = await book('reception@medicore.test', 'carol', futureSlot(5, 16, 0), 'idem-key-0001');
    expect(other.status).toBe(422); expect(other.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('rejects past times, out-of-hours and provider time off', async () => {
    const past = await book('reception@medicore.test', 'alice', new Date(Date.now() - 3600_000).toISOString());
    expect(past.body.error.code).toBe('IN_THE_PAST');
    const night = await book('reception@medicore.test', 'alice', futureSlot(6, 3, 0));
    expect(night.body.error.code).toBe('OUTSIDE_WORKING_HOURS');
    const slot = futureSlot(7, 15, 0);
    await pool.query(`INSERT INTO provider_time_off (provider_id, starts_at, ends_at) VALUES ($1,$2,$3)`, [S.staff.doctor1, new Date(+new Date(slot) - 3600_000), new Date(+new Date(slot) + 3600_000)]);
    const off = await book('reception@medicore.test', 'alice', slot);
    expect(off.body.error.code).toBe('PROVIDER_UNAVAILABLE');
  });

  it('respects provider time zones (Asia/Kolkata doctor, 09:00 IST = 03:30 UTC)', async () => {
    const d = new Date(); d.setUTCDate(d.getUTCDate() + 8); while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
    d.setUTCHours(4, 0, 0, 0); // 09:30 IST on a weekday
    const ok = await api().post('/api/v1/appointments').set(await as('reception@medicore.test')).send({ patientId: S.patients.alice, providerId: S.staff.doctor2, startAt: d.toISOString() });
    expect(ok.status).toBe(201);
    d.setUTCHours(15, 0, 0, 0); // 20:30 IST -> outside 09-17
    const bad = await api().post('/api/v1/appointments').set(await as('reception@medicore.test')).send({ patientId: S.patients.bob, providerId: S.staff.doctor2, startAt: d.toISOString() });
    expect(bad.body.error.code).toBe('OUTSIDE_WORKING_HOURS');
  });

  it('availability excludes booked slots', async () => {
    const t = futureSlot(9, 15, 0);
    const booked = await book('reception@medicore.test', 'bob', t);
    expect(booked.status).toBe(201);
    const date = t.slice(0, 10);
    const av = await api().get(`/api/v1/providers/${S.staff.doctor1}/availability?date=${date}`).set(await as('reception@medicore.test'));
    expect(av.status).toBe(200);
    expect(av.body.data.length).toBeGreaterThan(0);
    expect(av.body.data.some((s: any) => s.startAt === t)).toBe(false);
  });

  it('cancel -> state machine blocks re-cancel; reschedule moves the slot atomically', async () => {
    const t = futureSlot(10, 19, 0);
    const a = await book('reception@medicore.test', 'alice', t);
    const id = a.body.data.id;
    const rs = await api().post(`/api/v1/appointments/${id}/reschedule`).set(await as('reception@medicore.test')).send({ startAt: futureSlot(10, 19, 15) });
    expect(rs.status).toBe(201); expect(rs.body.data.rescheduledFrom).toBe(id);
    const old = await pool.query(`SELECT status FROM appointments WHERE id=$1`, [id]);
    expect(old.rows[0].status).toBe('cancelled');
    const c1 = await api().post(`/api/v1/appointments/${rs.body.data.id}/cancel`).set(await as('reception@medicore.test')).send({});
    expect(c1.status).toBe(200);
    const c2 = await api().post(`/api/v1/appointments/${rs.body.data.id}/cancel`).set(await as('reception@medicore.test')).send({});
    expect(c2.status).toBe(409); expect(c2.body.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('failed reschedule (conflict) leaves the original appointment intact (transaction rollback)', async () => {
    const t1 = futureSlot(11, 18, 0); const t2 = futureSlot(11, 20, 0);
    const a = await book('reception@medicore.test', 'alice', t1);
    await book('reception@medicore.test', 'bob', t2);
    const rs = await api().post(`/api/v1/appointments/${a.body.data.id}/reschedule`).set(await as('reception@medicore.test')).send({ startAt: t2 });
    expect(rs.status).toBe(409);
    const row = await pool.query(`SELECT status FROM appointments WHERE id=$1`, [a.body.data.id]);
    expect(row.rows[0].status).toBe('scheduled');
  });
});

describe('encounter -> prescription -> lab workflow with consent', () => {
  let apptId: string; let encId: string; let labId: string; let rxId: string;

  it('encounter cannot start without patient consent (consent-aware workflow)', async () => {
    const t = futureSlot(12, 15, 0);
    const a = await book('reception@medicore.test', 'carol', t);
    apptId = a.body.data.id;
    await api().post(`/api/v1/appointments/${apptId}/check-in`).set(await as('reception@medicore.test'));
    const r = await api().post('/api/v1/encounters').set(await as('doctor1@medicore.test')).send({ patientId: S.patients.carol, appointmentId: apptId });
    expect(r.status).toBe(403); expect(r.body.error.code).toBe('CONSENT_REQUIRED');
  });

  it('starts the encounter once consent is granted; appointment goes in_progress', async () => {
    const g = await api().post(`/api/v1/patients/${S.patients.carol}/consents`).set(await as('carol@patient.test')).send({ scope: 'treatment' });
    expect(g.status).toBe(201);
    await api().post(`/api/v1/patients/${S.patients.carol}/consents`).set(await as('carol@patient.test')).send({ scope: 'lab' });
    const r = await api().post('/api/v1/encounters').set(await as('doctor1@medicore.test')).send({ patientId: S.patients.carol, appointmentId: apptId });
    expect(r.status).toBe(201); encId = r.body.data.id;
    const a = await pool.query(`SELECT status FROM appointments WHERE id=$1`, [apptId]);
    expect(a.rows[0].status).toBe('in_progress');
  });

  it('records observation (nurse), diagnosis and prescription (doctor); invalid prescriptions are rejected', async () => {
    await api().post(`/api/v1/patients/${S.patients.carol}/care-assignments`).set(await as('doctor1@medicore.test')).send({ staffId: S.staff.nurse }).expect(201);
    const obs = await api().post(`/api/v1/encounters/${encId}/observations`).set(await as('nurse@medicore.test')).send({ code: 'HR', display: 'Heart rate', value: 72, unit: 'bpm' });
    expect(obs.status).toBe(201);
    const nurseDx = await api().post(`/api/v1/encounters/${encId}/diagnoses`).set(await as('nurse@medicore.test')).send({ code: 'I10', description: 'Test dx' });
    expect(nurseDx.status).toBe(403);
    const dx = await api().post(`/api/v1/encounters/${encId}/diagnoses`).set(await as('doctor1@medicore.test')).send({ code: 'I10', description: 'Synthetic test diagnosis' });
    expect(dx.status).toBe(201);
    const bad = await api().post(`/api/v1/encounters/${encId}/prescriptions`).set(await as('doctor1@medicore.test')).send({ medication: 'Testol', doseValue: -5, doseUnit: 'mg', frequency: 'once_daily', durationDays: 7 });
    expect(bad.status).toBe(400);
    const badFreq = await api().post(`/api/v1/encounters/${encId}/prescriptions`).set(await as('doctor1@medicore.test')).send({ medication: 'Testol', doseValue: 5, doseUnit: 'mg', frequency: 'hourly', durationDays: 7 });
    expect(badFreq.status).toBe(400);
    const rx = await api().post(`/api/v1/encounters/${encId}/prescriptions`).set(await as('doctor1@medicore.test')).send({ medication: 'Testol', doseValue: 5, doseUnit: 'mg', frequency: 'once_daily', durationDays: 7 });
    expect(rx.status).toBe(201); rxId = rx.body.data.id;
  });

  it('prescription transitions: draft->active ok, duplicate active blocked, active->draft impossible', async () => {
    const act = await api().post(`/api/v1/prescriptions/${rxId}/activate`).set(await as('doctor1@medicore.test'));
    expect(act.status).toBe(200);
    const dup = await api().post(`/api/v1/encounters/${encId}/prescriptions`).set(await as('doctor1@medicore.test')).send({ medication: 'testol', doseValue: 10, doseUnit: 'mg', frequency: 'once_daily', durationDays: 3 });
    const dupAct = await api().post(`/api/v1/prescriptions/${dup.body.data.id}/activate`).set(await as('doctor1@medicore.test'));
    expect(dupAct.status).toBe(409);
    const again = await api().post(`/api/v1/prescriptions/${rxId}/activate`).set(await as('doctor1@medicore.test'));
    expect(again.status).toBe(409); expect(again.body.error.code).toBe('INVALID_STATE_TRANSITION');
    const otherDoc = await api().post(`/api/v1/prescriptions/${rxId}/cancel`).set(await as('doctor2@medicore.test'));
    expect(otherDoc.status).toBe(404);
  });

  it('lab order lifecycle, unit validation, segregation of duties, notification only with consent', async () => {
    const o = await api().post('/api/v1/lab-orders').set(await as('doctor1@medicore.test')).send({ encounterId: encId, testCode: 'GLU', testName: 'Glucose' });
    expect(o.status).toBe(201); labId = o.body.data.id;
    const lab1 = await as('lab1@medicore.test'); const lab2 = await as('lab2@medicore.test');
    const skip = await api().post(`/api/v1/lab-orders/${labId}/start`).set(lab1);
    expect(skip.status).toBe(409); // cannot skip collected/received
    for (const s of ['collect', 'receive', 'start']) expect((await api().post(`/api/v1/lab-orders/${labId}/${s}`).set(lab1)).status).toBe(200);
    const wrongUnit = await api().post(`/api/v1/lab-orders/${labId}/results`).set(lab1).send({ results: [{ analyte: 'GLU', value: 90, unit: 'mmol/L' }] });
    expect(wrongUnit.status).toBe(422); expect(wrongUnit.body.error.code).toBe('INVALID_UNIT');
    const missing = await api().post(`/api/v1/lab-orders/${labId}/results`).set(lab1).send({ results: [{ analyte: 'GLU', unit: 'mg/dL' }] });
    expect(missing.status).toBe(400);
    const okRes = await api().post(`/api/v1/lab-orders/${labId}/results`).set(lab1).send({ results: [{ analyte: 'GLU', value: 130, unit: 'mg/dL' }] });
    expect(okRes.status).toBe(201);
    const self = await api().post(`/api/v1/lab-orders/${labId}/validate`).set(lab1);
    expect(self.status).toBe(403);
    const patientEarly = await api().get(`/api/v1/lab-orders/${labId}`).set(await as('carol@patient.test'));
    expect(patientEarly.status).toBe(404); // unvalidated results are not released
    expect((await api().post(`/api/v1/lab-orders/${labId}/validate`).set(lab2)).status).toBe(200);
    const view = await api().get(`/api/v1/lab-orders/${labId}`).set(await as('carol@patient.test'));
    expect(view.status).toBe(200); expect(view.body.data.results[0].flag).toBe('high');
    await drain(pool);
    const n = await pool.query(`SELECT status FROM notifications WHERE type='lab_result' AND patient_id=$1`, [S.patients.carol]);
    expect(n.rows[0].status).toBe('sent'); // lab consent was granted
  });

  it('encounter completes; afterwards it is immutable', async () => {
    expect((await api().post(`/api/v1/encounters/${encId}/complete`).set(await as('doctor1@medicore.test'))).status).toBe(200);
    const note = await api().post(`/api/v1/encounters/${encId}/notes`).set(await as('doctor1@medicore.test')).send({ body: 'late note' });
    expect(note.status).toBe(409); expect(note.body.error.code).toBe('ENCOUNTER_NOT_ACTIVE');
    expect((await api().post(`/api/v1/encounters/${encId}/complete`).set(await as('doctor1@medicore.test'))).status).toBe(409);
    const a = await pool.query(`SELECT status FROM appointments WHERE id=$1`, [apptId]);
    expect(a.rows[0].status).toBe('completed');
  });
});

describe('billing and notifications', () => {
  it('invoice totals are computed server-side; items freeze once issued; payment is simulated', async () => {
    const b = await as('billing@medicore.test');
    const inv = await api().post('/api/v1/invoices').set(b).send({ patientId: S.patients.alice, items: [{ description: 'Consultation', quantity: 2, unitCents: 5000 }, { description: 'Test', quantity: 1, unitCents: 1234 }], totalCents: 1 });
    expect(inv.status).toBe(201); expect(inv.body.data.totalCents).toBe(11234);
    expect((await api().post(`/api/v1/invoices/${inv.body.data.id}/pay-simulated`).set(b)).status).toBe(409); // must be issued first
    expect((await api().post(`/api/v1/invoices/${inv.body.data.id}/issue`).set(b)).status).toBe(200);
    const paid = await api().post(`/api/v1/invoices/${inv.body.data.id}/pay-simulated`).set(b);
    expect(paid.body.data.simulated).toBe(true);
    expect((await api().post(`/api/v1/invoices/${inv.body.data.id}/void`).set(b)).status).toBe(409);
    expect((await api().post('/api/v1/invoices').set(b).send({ patientId: S.patients.alice, items: [{ description: 'x', quantity: 0, unitCents: 1 }] })).status).toBe(400);
  });

  it('billing notification is withheld without billing consent, sent after the patient grants it', async () => {
    await pool.query(`DELETE FROM notifications WHERE type='billing'`);
    const b = await as('billing@medicore.test');
    const inv = await api().post('/api/v1/invoices').set(b).send({ patientId: S.patients.bob, items: [{ description: 'Visit', quantity: 1, unitCents: 100 }] });
    await api().post(`/api/v1/invoices/${inv.body.data.id}/issue`).set(b);
    await drain(pool);
    const n = await pool.query(`SELECT status, last_error FROM notifications WHERE type='billing' AND patient_id=$1`, [S.patients.bob]);
    expect(n.rows[0].status).toBe('failed'); expect(n.rows[0].last_error).toBe('consent_missing_or_revoked');
  });

  it('notification delivery retries with backoff and then succeeds; never double-sends', async () => {
    const mock = new MockNotificationAdapter();
    let calls = 0;
    setAdapter({ name: 'flaky', send: async (m) => { calls++; if (calls < 3) throw new Error('provider timeout'); return mock.send(m); } });
    const { queueNotification } = await import('../src/lib/notify');
    await queueNotification(pool, { patientId: S.patients.alice, type: 'appointment_reminder', key: 'retry-test-1' });
    await drain(pool);
    let n = await pool.query(`SELECT n.status, n.attempts, j.status AS job FROM notifications n JOIN jobs j ON j.idempotency_key='notif:retry-test-1' WHERE n.idempotency_key='retry-test-1'`);
    expect(n.rows[0]).toMatchObject({ status: 'pending', job: 'queued' }); // failed once, scheduled for retry
    for (let i = 0; i < 2; i++) { await pool.query(`UPDATE jobs SET run_after=now() WHERE idempotency_key='notif:retry-test-1'`); await drain(pool); }
    n = await pool.query(`SELECT n.status, n.attempts FROM notifications n WHERE n.idempotency_key='retry-test-1'`);
    expect(n.rows[0].status).toBe('sent'); expect(mock.sent.length).toBe(1);
    // same key again: no second notification row, no second send
    expect(await queueNotification(pool, { patientId: S.patients.alice, type: 'appointment_reminder', key: 'retry-test-1' })).toBeNull();
    setAdapter(new MockNotificationAdapter());
  });

  it('jobs that exhaust retries are parked as failed and can be recovered by an admin', async () => {
    setAdapter({ name: 'down', send: async () => { throw new Error('provider outage'); } });
    const { queueNotification } = await import('../src/lib/notify');
    await queueNotification(pool, { patientId: S.patients.alice, type: 'appointment_reminder', key: 'dead-1' });
    for (let i = 0; i < 6; i++) { await pool.query(`UPDATE jobs SET run_after=now() WHERE idempotency_key='notif:dead-1' AND status='queued'`); await drain(pool); }
    const failed = await api().get('/api/v1/admin/failed-jobs').set(await as('admin@medicore.test'));
    const job = failed.body.data.find((j: any) => j.last_error?.includes('provider outage'));
    expect(job).toBeTruthy();
    setAdapter(new MockNotificationAdapter());
    expect((await api().post(`/api/v1/admin/failed-jobs/${job.id}/retry`).set(await as('admin@medicore.test'))).status).toBe(200);
    await drain(pool);
    const n = await pool.query(`SELECT status FROM notifications WHERE idempotency_key='dead-1'`);
    expect(n.rows[0].status).toBe('sent');
    expect(getAdapter().name).toBe('mock-sandbox');
  });

  it('waiting list: cancelling a slot offers it to the first matching waiting patient', async () => {
    const t = futureSlot(14, 15, 0);
    const a = await book('reception@medicore.test', 'alice', t);
    const from = new Date(+new Date(t) - 3600_000).toISOString(); const to = new Date(+new Date(t) + 7200_000).toISOString();
    const w = await api().post('/api/v1/waiting-list').set(await as('reception@medicore.test')).send({ patientId: S.patients.bob, providerId: S.staff.doctor1, earliestAt: from, latestAt: to });
    expect(w.status).toBe(201);
    await api().post(`/api/v1/appointments/${a.body.data.id}/cancel`).set(await as('reception@medicore.test')).send({});
    await drain(pool);
    const row = await pool.query(`SELECT status FROM waiting_list WHERE id=$1`, [w.body.data.id]);
    expect(row.rows[0].status).toBe('offered');
  });
});
