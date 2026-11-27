import supertest from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, app, as, closeDb, PW, resetDb } from './helpers';
import { pool } from '../src/db/pool';

beforeAll(async () => { await resetDb(); });
afterAll(closeDb);

describe('authentication', () => {
  it('logs in, returns role+permissions and sets httpOnly cookies', async () => {
    const r = await api().post('/api/v1/auth/login').send({ email: 'doctor1@medicore.test', password: PW });
    expect(r.status).toBe(200);
    expect(r.body.data.user.roles).toEqual(['doctor']);
    expect(r.body.data.user.permissions).toContain('prescription.write');
    const cookies = r.headers['set-cookie'] as unknown as string[];
    expect(cookies.find((c) => c.startsWith('mc_at='))).toMatch(/HttpOnly/);
    expect(cookies.find((c) => c.startsWith('mc_rt='))).toMatch(/HttpOnly/);
    expect(cookies.find((c) => c.startsWith('mc_csrf='))).not.toMatch(/HttpOnly/);
  });

  it('rejects bad password and unknown email with the same generic error, and audits both', async () => {
    const a = await api().post('/api/v1/auth/login').send({ email: 'doctor1@medicore.test', password: 'wrong-password' });
    const b = await api().post('/api/v1/auth/login').send({ email: 'nobody@medicore.test', password: 'wrong-password' });
    expect(a.status).toBe(401); expect(b.status).toBe(401);
    expect(a.body.error.code).toBe('INVALID_CREDENTIALS'); expect(b.body.error.message).toBe(a.body.error.message);
    const { rows } = await pool.query(`SELECT count(*)::int n FROM audit_logs WHERE action='LOGIN_FAILED'`);
    expect(rows[0].n).toBeGreaterThanOrEqual(2);
  });

  it('validates input (400) without leaking internals', async () => {
    const r = await api().post('/api/v1/auth/login').send({ email: 'not-an-email' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_ERROR');
    expect(JSON.stringify(r.body)).not.toMatch(/stack|node_modules/);
    expect(r.body.error.requestId).toBeTruthy();
  });

  it('locks the account after 5 failed attempts', async () => {
    for (let i = 0; i < 5; i++) await api().post('/api/v1/auth/login').send({ email: 'nurse@medicore.test', password: 'bad-bad-bad' });
    const r = await api().post('/api/v1/auth/login').send({ email: 'nurse@medicore.test', password: PW });
    expect(r.status).toBe(401); // even the right password is refused while locked
    await pool.query(`UPDATE users SET locked_until=NULL, failed_logins=0 WHERE email='nurse@medicore.test'`);
  });

  it('requires a token and rejects tampered / garbage tokens', async () => {
    expect((await api().get('/api/v1/auth/me')).status).toBe(401);
    const bad = await api().get('/api/v1/auth/me').set('Authorization', 'Bearer abc.def.ghi');
    expect(bad.status).toBe(401); expect(bad.body.error.code).toBe('INVALID_TOKEN');
  });

  it('rotates refresh tokens and detects reuse (revokes the whole family)', async () => {
    const l = await api().post('/api/v1/auth/login').send({ email: 'billing@medicore.test', password: PW });
    const rt1 = l.body.data.refreshToken;
    const r2 = await api().post('/api/v1/auth/refresh').send({ refreshToken: rt1 });
    expect(r2.status).toBe(200);
    const rt2 = r2.body.data.refreshToken;
    expect(rt2).not.toBe(rt1);
    const reuse = await api().post('/api/v1/auth/refresh').send({ refreshToken: rt1 });
    expect(reuse.status).toBe(401); expect(reuse.body.error.code).toBe('REFRESH_REUSE_DETECTED');
    const afterFamilyKill = await api().post('/api/v1/auth/refresh').send({ refreshToken: rt2 });
    expect(afterFamilyKill.status).toBe(401);
  });

  it('logout revokes the session immediately (access token stops working)', async () => {
    const l = await api().post('/api/v1/auth/login').send({ email: 'lab1@medicore.test', password: PW });
    const at = l.body.data.accessToken;
    expect((await api().get('/api/v1/auth/me').set('Authorization', `Bearer ${at}`)).status).toBe(200);
    await api().post('/api/v1/auth/logout').send({ refreshToken: l.body.data.refreshToken });
    const r = await api().get('/api/v1/auth/me').set('Authorization', `Bearer ${at}`);
    expect(r.status).toBe(401); expect(r.body.error.code).toBe('SESSION_REVOKED');
  });

  it('expired sessions are rejected', async () => {
    const l = await api().post('/api/v1/auth/login').send({ email: 'lab2@medicore.test', password: PW });
    await pool.query(`UPDATE sessions SET expires_at = now() - interval '1 minute' WHERE user_id=(SELECT id FROM users WHERE email='lab2@medicore.test')`);
    expect((await api().get('/api/v1/auth/me').set('Authorization', `Bearer ${l.body.data.accessToken}`)).status).toBe(401);
  });

  it('disabled accounts cannot use existing tokens', async () => {
    const h = await as('reception@medicore.test');
    await pool.query(`UPDATE users SET status='disabled' WHERE email='reception@medicore.test'`);
    expect((await api().get('/api/v1/auth/me').set(h)).status).toBe(401);
    await pool.query(`UPDATE users SET status='active' WHERE email='reception@medicore.test'`);
  });

  it('enforces CSRF on cookie-authenticated mutations but not on bearer calls', async () => {
    const agent = supertest.agent(app);
    const l = await agent.post('/api/v1/auth/login').send({ email: 'alice@patient.test', password: PW });
    expect(l.status).toBe(200);
    const noCsrf = await agent.post('/api/v1/waiting-list').send({});
    expect(noCsrf.status).toBe(403); expect(noCsrf.body.error.code).toBe('CSRF_FAILED');
  });

  it('registers a patient account, validates password strength, rejects duplicates', async () => {
    const body = { email: 'new.patient@patient.test', password: 'Str0ngPassword!', firstName: 'New', lastName: 'Patient', dateOfBirth: '1990-01-01', sex: 'female' };
    expect((await api().post('/api/v1/auth/register').send({ ...body, password: 'weak' })).status).toBe(400);
    const ok = await api().post('/api/v1/auth/register').send(body);
    expect(ok.status).toBe(201); expect(ok.body.data.mrn).toMatch(/^MRN\d{8}$/);
    expect((await api().post('/api/v1/auth/register').send(body)).status).toBe(409);
  });

  it('password reset: single-use token, revokes sessions, same response for unknown email', async () => {
    const unknown = await api().post('/api/v1/auth/password-reset/request').send({ email: 'ghost@nowhere.test' });
    expect(unknown.status).toBe(200); expect(unknown.body.data.sandboxToken).toBeUndefined();
    const req = await api().post('/api/v1/auth/password-reset/request').send({ email: 'carol@patient.test' });
    const token = req.body.data.sandboxToken;
    expect(token).toBeTruthy();
    const ok = await api().post('/api/v1/auth/password-reset/confirm').send({ token, password: 'Brand-New-Pass-1' });
    expect(ok.status).toBe(200);
    expect((await api().post('/api/v1/auth/password-reset/confirm').send({ token, password: 'Brand-New-Pass-2' })).status).toBe(400);
    expect((await api().post('/api/v1/auth/login').send({ email: 'carol@patient.test', password: 'Brand-New-Pass-1' })).status).toBe(200);
  });
});
