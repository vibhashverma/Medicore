import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { api, as, closeDb, futureSlot, grantConsent, resetDb } from './helpers';
import { pool } from '../src/db/pool';
import type { SeedResult } from '../src/db/seed';

let S: SeedResult; let encAlice: string;
beforeAll(async () => {
  S = await resetDb();
  await grantConsent(S.patients.alice, 'treatment');
  const t = futureSlot(3, 15, 0);
  const a = await api().post('/api/v1/appointments').set(await as('reception@medicore.test')).send({ patientId: S.patients.alice, providerId: S.staff.doctor1, startAt: t });
  await api().post(`/api/v1/appointments/${a.body.data.id}/check-in`).set(await as('reception@medicore.test'));
  const e = await api().post('/api/v1/encounters').set(await as('doctor1@medicore.test')).send({ patientId: S.patients.alice, appointmentId: a.body.data.id });
  encAlice = e.body.data.id;
  await pool.query(`UPDATE patients SET medical_history='SYNTHETIC-HISTORY-MARKER' WHERE id=$1`, [S.patients.alice]);
});
afterAll(closeDb);

describe('IDOR / cross-patient access (capstone B)', () => {
  it('a patient cannot read another patient (404, not 403) and the attempt is audited', async () => {
    const r = await api().get(`/api/v1/patients/${S.patients.alice}`).set(await as('bob@patient.test'));
    expect(r.status).toBe(404);
    const log = await pool.query(`SELECT outcome, meta FROM audit_logs WHERE action='ACCESS_DENIED' AND patient_id=$1 ORDER BY id DESC LIMIT 1`, [S.patients.alice]);
    expect(log.rows[0].outcome).toBe('denied'); expect(log.rows[0].meta.reason).toBe('cross_patient');
  });

  it.each([
    ['patient summary', (p: string) => `/api/v1/patients/${p}/summary`],
    ['patient appointments', (p: string) => `/api/v1/patients/${p}/appointments`],
    ['encounters', (p: string) => `/api/v1/encounters?patientId=${p}`],
    ['prescriptions', (p: string) => `/api/v1/prescriptions?patientId=${p}`],
    ['consents', (p: string) => `/api/v1/patients/${p}/consents`],
  ])('bob cannot read alice: %s', async (_n, url) => {
    expect((await api().get(url(S.patients.alice)).set(await as('bob@patient.test'))).status).toBe(404);
  });

  it('a patient cannot read another patient encounter by id, nor book/grant/revoke on their behalf', async () => {
    const bob = await as('bob@patient.test');
    expect((await api().get(`/api/v1/encounters/${encAlice}`).set(bob)).status).toBe(404);
    const bk = await api().post('/api/v1/appointments').set(bob).send({ patientId: S.patients.alice, providerId: S.staff.doctor1, startAt: futureSlot(5, 15, 0) });
    expect(bk.status).toBe(404);
    expect((await api().post(`/api/v1/patients/${S.patients.alice}/consents`).set(bob).send({ scope: 'lab' })).status).toBe(404);
    const c = await pool.query(`SELECT id FROM consents WHERE patient_id=$1 LIMIT 1`, [S.patients.alice]);
    expect((await api().post(`/api/v1/consents/${c.rows[0].id}/revoke`).set(bob)).status).toBe(404);
  });

  it('a doctor with no care relationship gets 404 on clinical data', async () => {
    const d2 = await as('doctor2@medicore.test');
    expect((await api().get(`/api/v1/patients/${S.patients.alice}/summary`).set(d2)).status).toBe(404);
    expect((await api().get(`/api/v1/encounters/${encAlice}`).set(d2)).status).toBe(404);
    expect((await api().post(`/api/v1/encounters/${encAlice}/notes`).set(d2).send({ body: 'x' })).status).toBe(404);
  });

  it('unknown vs unauthorized IDs are indistinguishable', async () => {
    const bob = await as('bob@patient.test');
    const a = await api().get(`/api/v1/patients/${S.patients.alice}`).set(bob);
    const b = await api().get(`/api/v1/patients/00000000-0000-4000-8000-000000000000`).set(bob);
    expect(a.status).toBe(b.status); expect(a.body.error.code).toBe(b.body.error.code);
    expect((await api().get('/api/v1/patients/not-a-uuid').set(bob)).status).toBe(400);
  });
});

describe('role boundaries (RBAC matrix)', () => {
  const a = S_(() => S);
  type Case = [role: string, method: 'get' | 'post', url: () => string, expected: number, body?: object];
  const cases: Case[] = [
    ['patient', 'get', () => '/api/v1/patients', 403],
    ['patient', 'get', () => '/api/v1/audit-logs', 403],
    ['patient', 'post', () => '/api/v1/invoices', 403, {}],
    ['patient', 'get', () => '/api/v1/staff', 403],
    ['receptionist', 'get', () => '/api/v1/audit-logs', 403],
    ['receptionist', 'get', () => `/api/v1/encounters?patientId=${a().patients.alice}`, 403],
    ['receptionist', 'get', () => `/api/v1/prescriptions?patientId=${a().patients.alice}`, 403],
    ['doctor', 'get', () => '/api/v1/staff', 403],
    ['doctor', 'post', () => '/api/v1/invoices', 403, {}],
    ['nurse', 'post', () => `/api/v1/encounters/${encAlice}/prescriptions`, 403, {}],
    ['nurse', 'post', () => '/api/v1/lab-orders', 403, {}],
    ['lab_technician', 'get', () => `/api/v1/encounters?patientId=${a().patients.alice}`, 403],
    ['lab_technician', 'post', () => '/api/v1/appointments', 403, {}],
    ['billing_officer', 'get', () => `/api/v1/encounters?patientId=${a().patients.alice}`, 403],
    ['billing_officer', 'get', () => '/api/v1/lab-orders', 403],
    ['admin', 'get', () => `/api/v1/encounters?patientId=${a().patients.alice}`, 403],
    ['admin', 'get', () => `/api/v1/patients/${a().patients.alice}/summary`, 403],
    ['admin', 'post', () => '/api/v1/lab-orders', 403, {}],
  ];
  const email: Record<string, string> = { patient: 'bob@patient.test', receptionist: 'reception@medicore.test', doctor: 'doctor2@medicore.test', nurse: 'nurse@medicore.test', lab_technician: 'lab1@medicore.test', billing_officer: 'billing@medicore.test', admin: 'admin@medicore.test' };
  it.each(cases.map((c, i) => [i, c[0], c[1], c[3]] as const))('case %i: %s %s -> %i', async (i) => {
    const [role, method, url, expected, body] = cases[i];
    const r = await (api() as any)[method](url()).set(await as(email[role])).send(body);
    expect(r.status).toBe(expected);
  });

  it('receptionist sees demographics but never medical history; doctor with consent does', async () => {
    const rec = await api().get(`/api/v1/patients/${S.patients.alice}`).set(await as('reception@medicore.test'));
    expect(rec.status).toBe(200); expect(rec.body.data.medicalHistory).toBeUndefined();
    const doc = await api().get(`/api/v1/patients/${S.patients.alice}`).set(await as('doctor1@medicore.test'));
    expect(doc.body.data.medicalHistory).toBe('SYNTHETIC-HISTORY-MARKER');
  });

  it('patients can only edit contact fields, receptionists cannot touch medical history', async () => {
    const p = await api().patch(`/api/v1/patients/${S.patients.bob}`).set(await as('bob@patient.test')).send({ firstName: 'Hacker' });
    expect(p.status).toBe(403); expect(p.body.error.code).toBe('FIELD_NOT_ALLOWED');
    expect((await api().patch(`/api/v1/patients/${S.patients.bob}`).set(await as('bob@patient.test')).send({ phone: '+1 555 0199' })).status).toBe(200);
    expect((await api().patch(`/api/v1/patients/${S.patients.bob}`).set(await as('reception@medicore.test')).send({ medicalHistory: 'x' })).status).toBe(403);
  });

  it('mass-assignment: unknown/privileged fields in bodies are ignored or rejected, never applied', async () => {
    const r = await api().post('/api/v1/patients').set(await as('reception@medicore.test'))
      .send({ firstName: 'Mass', lastName: 'Assign', dateOfBirth: '1990-01-01', sex: 'other', status: 'deceased', id: '11111111-1111-4111-8111-111111111111', mrn: 'HACK' });
    expect(r.status).toBe(201);
    const row = await pool.query(`SELECT status, mrn FROM patients WHERE id=$1`, [r.body.data.id]);
    expect(row.rows[0].status).toBe('active'); expect(row.rows[0].mrn).toMatch(/^MRN/);
  });
});

describe('consent changes take effect immediately', () => {
  it('revoking treatment consent blocks the treating doctor at once (403 CONSENT_REQUIRED); re-granting restores access', async () => {
    const doc = await as('doctor1@medicore.test');
    expect((await api().get(`/api/v1/encounters/${encAlice}`).set(doc)).status).toBe(200);
    const list = await api().get(`/api/v1/patients/${S.patients.alice}/consents`).set(await as('alice@patient.test'));
    const cid = list.body.data.consents.find((c: any) => c.scope === 'treatment' && c.status === 'active').id;
    expect((await api().post(`/api/v1/consents/${cid}/revoke`).set(await as('alice@patient.test'))).status).toBe(200);
    const blocked = await api().get(`/api/v1/encounters/${encAlice}`).set(doc);
    expect(blocked.status).toBe(403); expect(blocked.body.error.code).toBe('CONSENT_REQUIRED');
    expect((await api().post(`/api/v1/consents/${cid}/revoke`).set(await as('alice@patient.test'))).status).toBe(409);
    // patient still sees their own record without consent
    expect((await api().get(`/api/v1/encounters/${encAlice}`).set(await as('alice@patient.test'))).status).toBe(200);
    expect((await api().post(`/api/v1/patients/${S.patients.alice}/consents`).set(await as('alice@patient.test')).send({ scope: 'treatment' })).status).toBe(201);
    expect((await api().post(`/api/v1/patients/${S.patients.alice}/consents`).set(await as('alice@patient.test')).send({ scope: 'treatment' })).status).toBe(409);
    expect((await api().get(`/api/v1/encounters/${encAlice}`).set(doc)).status).toBe(200);
  });

  it('consent history records grant and revoke', async () => {
    const r = await api().get(`/api/v1/patients/${S.patients.alice}/consents`).set(await as('alice@patient.test'));
    const actions = r.body.data.history.map((h: any) => h.action);
    expect(actions).toContain('granted'); expect(actions).toContain('revoked');
  });
});

describe('audit logging (capstone C)', () => {
  it('PHI reads and writes generate audit rows with actor, role, patient and request id', async () => {
    await api().get(`/api/v1/encounters/${encAlice}`).set(await as('doctor1@medicore.test'));
    const r = await pool.query(`SELECT actor_role, request_id, patient_id FROM audit_logs WHERE action='ENCOUNTER_VIEWED' ORDER BY id DESC LIMIT 1`);
    expect(r.rows[0]).toMatchObject({ actor_role: 'doctor', patient_id: S.patients.alice }); expect(r.rows[0].request_id).toBeTruthy();
  });

  it('audit rows never contain clinical text, contact data or credentials', async () => {
    const { rows } = await pool.query(`SELECT meta::text AS m, resource_id, action FROM audit_logs`);
    const blob = JSON.stringify(rows);
    expect(blob).not.toMatch(/SYNTHETIC-HISTORY-MARKER|alice@patient\.test|Test-Password|555 0199/);
  });

  it('audit_logs is append-only at the database level', async () => {
    await expect(pool.query(`UPDATE audit_logs SET action='x'`)).rejects.toThrow(/append-only/);
    await expect(pool.query(`DELETE FROM audit_logs`)).rejects.toThrow(/append-only/);
    await expect(pool.query(`TRUNCATE audit_logs`)).rejects.toThrow(/append-only/);
  });

  it('only admins read audit logs; patients see who accessed them without staff identity', async () => {
    const admin = await api().get('/api/v1/audit-logs?outcome=denied').set(await as('admin@medicore.test'));
    expect(admin.status).toBe(200); expect(admin.body.data.length).toBeGreaterThan(0);
    const mine = await api().get('/api/v1/me/access-history').set(await as('alice@patient.test'));
    expect(mine.status).toBe(200); expect(mine.body.data.length).toBeGreaterThan(0);
    expect(Object.keys(mine.body.data[0])).not.toContain('actorId');
  });
});

describe('failure paths', () => {
  it('/ready reports 503 when the database is unreachable, and API errors are safe (no stack/SQL leaked)', async () => {
    const spy = vi.spyOn(pool, 'query').mockRejectedValue(Object.assign(new Error('connect ECONNREFUSED 10.0.0.5:5432 password=secret'), { code: 'ECONNREFUSED' }));
    const ready = await api().get('/ready');
    expect(ready.status).toBe(503);
    const login = await api().post('/api/v1/auth/login').send({ email: 'a@b.test', password: 'x' });
    spy.mockRestore();
    expect(login.status).toBe(500);
    expect(JSON.stringify(login.body)).not.toMatch(/ECONNREFUSED|10\.0\.0\.5|secret|at .*\.ts/);
    expect(login.body.error.code).toBe('INTERNAL_ERROR');
  });

  it('malformed JSON and oversized bodies return clean 4xx', async () => {
    const bad = await api().post('/api/v1/auth/login').set('Content-Type', 'application/json').send('{"email": ');
    expect(bad.status).toBe(400); expect(bad.body.error.code).toBe('INVALID_JSON');
    const big = await api().post('/api/v1/auth/login').send({ email: 'a@b.test', password: 'x'.repeat(300_000) });
    expect(big.status).toBe(413);
  });

  it('security headers are present and CORS is limited to the web origin', async () => {
    const r = await api().get('/health').set('Origin', 'http://evil.example');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['x-powered-by']).toBeUndefined();
    expect(r.headers['access-control-allow-origin']).not.toBe('http://evil.example');
  });
});

function S_<T>(f: () => T) { return f; }
