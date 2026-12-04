import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import argon2 from 'argon2';
import rateLimit from 'express-rate-limit';
import { ACCESS_COOKIE, CSRF_COOKIE, REFRESH_COOKIE, API_PREFIX } from '@medicore/shared-config';
import { loginSchema, passwordResetConfirmSchema, passwordResetRequestSchema, registerPatientAccountSchema } from '@medicore/shared-validation';
import { config } from '../../config';
import { pool, q1, withTx } from '../../db/pool';
import { ah, parse } from '../../lib/http';
import { AppError, unauthorized } from '../../lib/errors';
import { audit } from '../../lib/audit';
import { authenticate } from '../../middleware/core';
import { hashToken, newOpaqueToken, signAccessToken } from './tokens';
import { ROLE_PERMISSIONS } from '@medicore/shared-types';

export const authRouter = Router();

const MAX_FAILS = 5;
const LOCK_MIN = 15;
// Pre-computed hash so unknown emails cost the same time as wrong passwords (no user enumeration by timing).
let dummyHash: Promise<string> | undefined;
const getDummy = () => (dummyHash ??= argon2.hash('dummy-password-for-timing'));

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: config.LOGIN_RATE_MAX, standardHeaders: true, legacyHeaders: false,
  handler: (_req, res) => void res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many attempts. Try again later.' } }),
});

const cookieOpts = { secure: config.COOKIE_SECURE === 'true', sameSite: 'lax' as const };

function setAuthCookies(res: Response, access: string, refresh: string) {
  res.cookie(ACCESS_COOKIE, access, { ...cookieOpts, httpOnly: true, path: '/', maxAge: config.ACCESS_TTL_MIN * 60_000 });
  res.cookie(REFRESH_COOKIE, refresh, { ...cookieOpts, httpOnly: true, path: `${API_PREFIX}/auth`, maxAge: config.REFRESH_TTL_DAYS * 86_400_000 });
  res.cookie(CSRF_COOKIE, crypto.randomBytes(24).toString('base64url'), { ...cookieOpts, httpOnly: false, path: '/', maxAge: config.REFRESH_TTL_DAYS * 86_400_000 });
}
const clearAuthCookies = (res: Response) => {
  res.clearCookie(ACCESS_COOKIE, { path: '/' });
  res.clearCookie(REFRESH_COOKIE, { path: `${API_PREFIX}/auth` });
  res.clearCookie(CSRF_COOKIE, { path: '/' });
};

async function issueSession(userId: string, familyId: string | undefined, ua?: string) {
  const refresh = newOpaqueToken();
  const s = await q1(pool,
    `INSERT INTO sessions (user_id, family_id, token_hash, expires_at, user_agent)
     VALUES ($1, COALESCE($2, gen_random_uuid()), $3, now() + ($4 || ' days')::interval, $5) RETURNING id, family_id`,
    [userId, familyId ?? null, hashToken(refresh), String(config.REFRESH_TTL_DAYS), ua?.slice(0, 200) ?? null]);
  return { refresh, sessionId: s.id as string, familyId: s.family_id as string, access: signAccessToken(userId, s.id) };
}

async function userView(userId: string) {
  const u = await q1(pool,
    `SELECT u.id, u.email,
       (SELECT array_agg(r.name) FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id) AS roles,
       (SELECT id FROM staff WHERE user_id=u.id) AS "staffId", (SELECT id FROM patients WHERE user_id=u.id) AS "patientId",
       COALESCE((SELECT first_name || ' ' || last_name FROM staff WHERE user_id=u.id),
                (SELECT first_name || ' ' || last_name FROM patients WHERE user_id=u.id), u.email) AS "displayName"
     FROM users u WHERE u.id=$1`, [userId]);
  const permissions = [...new Set((u.roles as string[]).flatMap((r) => ROLE_PERMISSIONS[r as keyof typeof ROLE_PERMISSIONS] ?? []))];
  return { ...u, permissions };
}

authRouter.post('/login', loginLimiter, ah(async (req, res) => {
  const { email, password } = parse(loginSchema, req.body);
  const user = await q1(pool, `SELECT id, password_hash, status, failed_logins, locked_until FROM users WHERE lower(email)=lower($1)`, [email]);
  const fail = async (reason: string) => {
    await audit(pool, req, { action: 'LOGIN_FAILED', outcome: 'failure', resourceType: 'user', resourceId: user?.id, meta: { reason } }, { id: user?.id, role: undefined });
    throw unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
  };
  if (!user) { await argon2.verify(await getDummy(), password).catch(() => false); return fail('unknown_user'); }
  if (user.locked_until && new Date(user.locked_until) > new Date()) return fail('locked');
  if (user.status !== 'active') return fail('inactive');
  // Deliberately no catch: a verify that cannot run (e.g. out of memory) is a server error, not a wrong password to count towards lockout.
  const ok = await argon2.verify(user.password_hash, password);
  if (!ok) {
    const n = user.failed_logins + 1;
    await pool.query(`UPDATE users SET failed_logins=$2::int, locked_until = CASE WHEN $2::int >= $3::int THEN now() + ($4 || ' minutes')::interval END, updated_at=now() WHERE id=$1`,
      [user.id, n, MAX_FAILS, String(LOCK_MIN)]);
    return fail('bad_password');
  }
  await pool.query(`UPDATE users SET failed_logins=0, locked_until=NULL WHERE id=$1`, [user.id]);
  const s = await issueSession(user.id, undefined, req.header('user-agent'));
  setAuthCookies(res, s.access, s.refresh);
  const view = await userView(user.id);
  await audit(pool, req, { action: 'LOGIN_SUCCESS', resourceType: 'user', resourceId: user.id }, { id: user.id, role: view.roles[0] });
  res.json({ data: { user: view, accessToken: s.access, refreshToken: s.refresh } });
}));

authRouter.post('/refresh', loginLimiter, ah(async (req, res) => {
  const token: string | undefined = req.cookies?.[REFRESH_COOKIE] ?? req.body?.refreshToken;
  if (!token || typeof token !== 'string') throw unauthorized('No refresh token', 'NO_REFRESH_TOKEN');
  const row = await q1(pool, `SELECT id, user_id, family_id, expires_at, revoked_at FROM sessions WHERE token_hash=$1`, [hashToken(token)]);
  if (!row) throw unauthorized('Invalid refresh token', 'INVALID_REFRESH_TOKEN');
  if (row.revoked_at) {
    // A rotated token was presented again: assume theft, kill the whole family.
    await pool.query(`UPDATE sessions SET revoked_at=COALESCE(revoked_at, now()) WHERE family_id=$1`, [row.family_id]);
    await audit(pool, req, { action: 'REFRESH_REUSE_DETECTED', outcome: 'denied', resourceType: 'session', resourceId: row.id }, { id: row.user_id });
    clearAuthCookies(res);
    throw unauthorized('Session revoked', 'REFRESH_REUSE_DETECTED');
  }
  if (new Date(row.expires_at) < new Date()) throw unauthorized('Refresh token expired', 'REFRESH_EXPIRED');
  const next = await withTx(async (c) => {
    // Atomic rotate: only one concurrent caller can revoke this row.
    const r = await c.query(`UPDATE sessions SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL`, [row.id]);
    if (r.rowCount === 0) throw unauthorized('Invalid refresh token', 'INVALID_REFRESH_TOKEN');
    const status = await q1(c, `SELECT status FROM users WHERE id=$1`, [row.user_id]);
    if (status?.status !== 'active') throw unauthorized('Account disabled', 'ACCOUNT_DISABLED');
    const refresh = newOpaqueToken();
    const s = await q1(c, `INSERT INTO sessions (user_id, family_id, token_hash, expires_at, user_agent)
      VALUES ($1,$2,$3, now() + ($4 || ' days')::interval, $5) RETURNING id`,
      [row.user_id, row.family_id, hashToken(refresh), String(config.REFRESH_TTL_DAYS), req.header('user-agent')?.slice(0, 200) ?? null]);
    return { refresh, access: signAccessToken(row.user_id, s.id) };
  });
  setAuthCookies(res, next.access, next.refresh);
  res.json({ data: { accessToken: next.access, refreshToken: next.refresh } });
}));

authRouter.post('/logout', ah(async (req, res) => {
  const token: string | undefined = req.cookies?.[REFRESH_COOKIE] ?? req.body?.refreshToken;
  let userId: string | undefined;
  if (token) {
    const row = await q1(pool, `SELECT user_id, family_id FROM sessions WHERE token_hash=$1`, [hashToken(token)]);
    if (row) { userId = row.user_id; await pool.query(`UPDATE sessions SET revoked_at=COALESCE(revoked_at, now()) WHERE family_id=$1`, [row.family_id]); }
  }
  if (userId) await audit(pool, req, { action: 'LOGOUT', resourceType: 'user', resourceId: userId }, { id: userId });
  clearAuthCookies(res);
  res.json({ data: { ok: true } });
}));

authRouter.get('/me', authenticate, ah(async (req, res) => {
  res.json({ data: await userView(req.user!.id) });
}));

authRouter.post('/register', loginLimiter, ah(async (req: Request, res: Response) => {
  const b = parse(registerPatientAccountSchema, req.body);
  const hash = await argon2.hash(b.password);
  const created = await withTx(async (c) => {
    const exists = await q1(c, `SELECT 1 FROM users WHERE lower(email)=lower($1)`, [b.email]);
    if (exists) throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
    const u = await q1(c, `INSERT INTO users (email, password_hash) VALUES ($1,$2) RETURNING id`, [b.email, hash]);
    await c.query(`INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE name='patient'`, [u.id]);
    const p = await q1(c, `INSERT INTO patients (user_id, mrn, first_name, last_name, date_of_birth, sex, email, created_by)
      VALUES ($1, 'MRN' || lpad(nextval('mrn_seq')::text, 8, '0'), $2,$3,$4,$5,$6,$1) RETURNING id, mrn`,
      [u.id, b.firstName, b.lastName, b.dateOfBirth, b.sex, b.email]);
    await audit(c, req, { action: 'PATIENT_REGISTERED', resourceType: 'patient', resourceId: p.id, patientId: p.id, meta: { self: true } }, { id: u.id, role: 'patient' });
    return { userId: u.id, patientId: p.id, mrn: p.mrn };
  });
  res.status(201).json({ data: created });
}));

// Sandbox password reset: the token is returned in the response ONLY when NODE_ENV !== production (no real email).
authRouter.post('/password-reset/request', loginLimiter, ah(async (req, res) => {
  const { email } = parse(passwordResetRequestSchema, req.body);
  const u = await q1(pool, `SELECT id FROM users WHERE lower(email)=lower($1) AND status <> 'disabled'`, [email]);
  let token: string | undefined;
  if (u) {
    token = newOpaqueToken();
    await pool.query(`INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1,$2, now() + interval '30 minutes')`, [u.id, hashToken(token)]);
    await audit(pool, req, { action: 'PASSWORD_RESET_REQUESTED', resourceType: 'user', resourceId: u.id }, { id: u.id });
  }
  // Same response either way: no account enumeration.
  res.json({ data: { message: 'If the account exists, reset instructions were sent.', ...(config.NODE_ENV !== 'production' && token ? { sandboxToken: token } : {}) } });
}));

authRouter.post('/password-reset/confirm', loginLimiter, ah(async (req, res) => {
  const b = parse(passwordResetConfirmSchema, req.body);
  const hash = await argon2.hash(b.password);
  await withTx(async (c) => {
    const r = await q1(c, `UPDATE password_resets SET used_at=now() WHERE token_hash=$1 AND used_at IS NULL AND expires_at > now() RETURNING user_id`, [hashToken(b.token)]);
    if (!r) throw new AppError(400, 'INVALID_RESET_TOKEN', 'Reset link is invalid or expired');
    await c.query(`UPDATE users SET password_hash=$2, failed_logins=0, locked_until=NULL, updated_at=now() WHERE id=$1`, [r.user_id, hash]);
    await c.query(`UPDATE sessions SET revoked_at=COALESCE(revoked_at, now()) WHERE user_id=$1`, [r.user_id]); // log out everywhere
    await audit(c, req, { action: 'PASSWORD_RESET_COMPLETED', resourceType: 'user', resourceId: r.user_id }, { id: r.user_id });
  });
  res.json({ data: { ok: true } });
}));

