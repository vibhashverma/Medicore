import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { api, as, closeDb, futureSlot, grantConsent, resetDb } from './helpers';
import { pool } from '../src/db/pool';
import type { SeedResult } from '../src/db/seed';
import { drain } from '../src/jobs/handlers';
import { HttpFhirClient, setFhirClient } from '../src/modules/fhir/client';
import { createFhirMock } from '../../worker/mock/fhir-server';

let S: SeedResult; let mock: ReturnType<typeof createFhirMock>; let server: Server; let encId: string; let obsId: string; let apptId: string;
const ctl = (b: object) => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/__control`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });

beforeAll(async () => {
  S = await resetDb();
  mock = createFhirMock();
  server = mock.app.listen(0);
  const port = (server.address() as AddressInfo).port;
  setFhirClient(new HttpFhirClient(`http://127.0.0.1:${port}/fhir`, 300));
  mock.store.set('Patient/remote-001', { resourceType: 'Patient', id: 'remote-001', name: [{ family: 'Remote', given: ['Rita'] }], gender: 'female', birthDate: '1991-02-03' });

  await grantConsent(S.patients.alice, 'treatment');
  const a = await api().post('/api/v1/appointments').set(await as('reception@medicore.test')).send({ patientId: S.patients.alice, providerId: S.staff.doctor1, startAt: futureSlot(3, 15, 0) });
  apptId = a.body.data.id;
  await api().post(`/api/v1/appointments/${apptId}/check-in`).set(await as('reception@medicore.test'));
  const e = await api().post('/api/v1/encounters').set(await as('doctor1@medicore.test')).send({ patientId: S.patients.alice, appointmentId: apptId });
  encId = e.body.data.id;
  const o = await api().post(`/api/v1/encounters/${encId}/observations`).set(await as('doctor1@medicore.test')).send({ code: 'HR', display: 'Heart rate', value: 72, unit: 'bpm' });
  obsId = o.body.data.id;
});
beforeEach(async () => { await ctl({ failNext: 0, delayMs: 0, failStatus: 503 }); });
afterAll(async () => { server.close(); await closeDb(); });

const doc = () => as('doctor1@medicore.test');
const admin = () => as('admin@medicore.test');

describe('FHIR export (consent + role aware)', () => {
  it('refuses to export without fhir_share consent, audits the denial', async () => {
    const r = await api().get(`/api/v1/fhir/Patient/${S.patients.alice}`).set(await doc());
    expect(r.status).toBe(403); expect(r.body.error.code).toBe('CONSENT_REQUIRED');
    const log = await pool.query(`SELECT meta FROM audit_logs WHERE action='ACCESS_DENIED' AND meta->>'reason'='fhir_share_consent_missing'`);
    expect(log.rowCount).toBeGreaterThan(0);
  });

  it('exports valid FHIR resources once the patient consents', async () => {
    await grantConsent(S.patients.alice, 'fhir_share');
    const p = await api().get(`/api/v1/fhir/Patient/${S.patients.alice}`).set(await doc());
    expect(p.status).toBe(200);
    expect(p.headers['content-type']).toMatch(/fhir\+json/);
    expect(p.body).toMatchObject({ resourceType: 'Patient', id: S.patients.alice, gender: 'female', birthDate: '1985-04-12', name: [{ family: 'Example', given: ['Alice'] }] });
    expect(p.body.identifier[0].value).toMatch(/^MRN/);
    const e = await api().get(`/api/v1/fhir/Encounter/${encId}`).set(await doc());
    expect(e.body).toMatchObject({ resourceType: 'Encounter', status: 'in-progress', subject: { reference: `Patient/${S.patients.alice}` } });
    const o = await api().get(`/api/v1/fhir/Observation/${obsId}`).set(await doc());
    expect(o.body).toMatchObject({ resourceType: 'Observation', status: 'final', valueQuantity: { value: 72, unit: 'bpm' } });
    const a = await api().get(`/api/v1/fhir/Appointment/${apptId}`).set(await doc());
    expect(a.body).toMatchObject({ resourceType: 'Appointment', status: 'arrived' });
  });

  it('role boundaries: nurse/patient denied, admin may export Patient but not clinical resources', async () => {
    expect((await api().get(`/api/v1/fhir/Patient/${S.patients.alice}`).set(await as('nurse@medicore.test'))).status).toBe(403);
    expect((await api().get(`/api/v1/fhir/Patient/${S.patients.alice}`).set(await as('alice@patient.test'))).status).toBe(403);
    expect((await api().get(`/api/v1/fhir/Patient/${S.patients.alice}`).set(await admin())).status).toBe(200);
    expect((await api().get(`/api/v1/fhir/Encounter/${encId}`).set(await admin())).status).toBe(403);
    expect((await api().get(`/api/v1/fhir/Patient/${S.patients.alice}`).set(await as('doctor2@medicore.test'))).status).toBe(404); // no care relationship
    expect((await api().get(`/api/v1/fhir/Bogus/${S.patients.alice}`).set(await admin())).status).toBe(400);
  });
});

describe('FHIR sync worker: retries, timeouts, idempotency', () => {
  const sync = async () => api().post('/api/v1/fhir/sync').set(await doc()).send({ resourceType: 'Patient', id: S.patients.alice });
  const rec = async () => (await pool.query(`SELECT status, attempts, last_error FROM fhir_sync_records WHERE local_id=$1 AND direction='export'`, [S.patients.alice])).rows[0];
  const retryNow = () => pool.query(`UPDATE jobs SET run_after=now() WHERE type='fhir_export' AND status='queued'`);

  it('survives transient 503s with backoff, then succeeds; repeated requests do not duplicate the job', async () => {
    await ctl({ failNext: 2, failStatus: 503 });
    const first = await sync(); const dup = await sync();
    expect(first.status).toBe(202); expect(first.body.data.queued).toBe(true); expect(dup.body.data.deduplicated).toBe(true);
    await drain(pool);
    expect(await rec()).toMatchObject({ status: 'pending', attempts: 1 });
    await retryNow(); await drain(pool);
    await retryNow(); await drain(pool);
    expect(await rec()).toMatchObject({ status: 'synced', attempts: 3, last_error: null });
    expect(mock.store.get(`Patient/${S.patients.alice}`).name[0].family).toBe('Example');
  });

  it('treats a slow server as a timeout (retryable) rather than hanging', async () => {
    await pool.query(`DELETE FROM jobs; DELETE FROM fhir_sync_records`);
    await ctl({ delayMs: 800 });
    await sync();
    await drain(pool);
    const r = await rec();
    expect(r.status).toBe('pending'); expect(r.last_error).toMatch(/timed out|unreachable/);
    await ctl({ delayMs: 0 }); await retryNow(); await drain(pool);
    expect((await rec()).status).toBe('synced');
  });

  it('does not retry permanent (4xx) failures: marks the record failed and completes the job', async () => {
    await pool.query(`DELETE FROM jobs; DELETE FROM fhir_sync_records`);
    await ctl({ failNext: 1, failStatus: 400 });
    await sync(); await drain(pool);
    expect((await rec()).status).toBe('failed');
    const j = await pool.query(`SELECT status FROM jobs WHERE type='fhir_export'`);
    expect(j.rows[0].status).toBe('done');
  });

  it('exports are idempotent: re-running does not create a second remote resource', async () => {
    const before = mock.store.size;
    await pool.query(`DELETE FROM jobs`);
    await sync(); await drain(pool);
    expect(mock.store.size).toBe(before);
  });
});

describe('FHIR import', () => {
  const patient = (id: string) => ({ resourceType: 'Patient', id, name: [{ family: 'Imported', given: ['Ivy'] }], gender: 'other', birthDate: '2000-05-05', telecom: [{ system: 'phone', value: '+1 555 0123' }] });

  it('imports a valid Patient once; a duplicate remote id is a no-op', async () => {
    const a = await api().post('/api/v1/fhir/import').set(await admin()).send(patient('ext-1'));
    expect(a.status).toBe(201);
    const b = await api().post('/api/v1/fhir/import').set(await admin()).send(patient('ext-1'));
    expect(b.status).toBe(200); expect(b.body.data).toMatchObject({ id: a.body.data.id, created: false });
    const n = await pool.query(`SELECT count(*)::int n FROM patients WHERE last_name='Imported'`);
    expect(n.rows[0].n).toBe(1);
  });

  it('rejects invalid FHIR (422 with field details) and non-admins', async () => {
    const bad = await api().post('/api/v1/fhir/import').set(await admin()).send({ resourceType: 'Patient', id: 'x', gender: 'robot', birthDate: '05/05/2000', name: [] });
    expect(bad.status).toBe(422); expect(bad.body.error.code).toBe('INVALID_FHIR_RESOURCE'); expect(bad.body.error.details.length).toBeGreaterThan(1);
    expect((await api().post('/api/v1/fhir/import').set(await doc()).send(patient('ext-2'))).status).toBe(403);
    expect((await api().post('/api/v1/fhir/import').set(await admin()).send({ resourceType: 'Observation' })).status).toBe(422);
  });

  it('pulls a Patient from the FHIR server; maps 404 and outages to safe errors', async () => {
    const ok = await api().post('/api/v1/fhir/import-remote').set(await admin()).send({ remoteId: 'remote-001' });
    expect(ok.status).toBe(201);
    expect((await api().post('/api/v1/fhir/import-remote').set(await admin()).send({ remoteId: 'missing' })).body.error.code).toBe('REMOTE_NOT_FOUND');
    await ctl({ failNext: 1, failStatus: 503 });
    const down = await api().post('/api/v1/fhir/import-remote').set(await admin()).send({ remoteId: 'remote-001' });
    expect(down.status).toBe(502); expect(down.body.error.code).toBe('FHIR_UNAVAILABLE');
    expect((await api().post('/api/v1/fhir/import-remote').set(await admin()).send({ remoteId: '../etc/passwd' })).status).toBe(400);
  });
});
