import crypto from 'node:crypto';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { CSRF_COOKIE, CSRF_HEADER, ACCESS_COOKIE } from '@medicore/shared-config';
import { ROLE_PERMISSIONS, type Permission } from '@medicore/shared-types';
import { AppError, forbidden, mapDbError, unauthorized } from '../lib/errors';
import { logger } from '../lib/logger';
import { audit } from '../lib/audit';
import { verifyAccessToken } from '../modules/auth/tokens';
import { q1, pool } from '../db/pool';
import type { AuthUser } from '../types';

export const requestId: RequestHandler = (req, res, next) => {
  const incoming = req.header('x-request-id');
  req.id = incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
  res.setHeader('X-Request-Id', req.id);
  next();
};

/** Double-submit CSRF for cookie-authenticated mutations. Bearer-token clients are not CSRF-prone. */
export const csrf: RequestHandler = (req, _res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.header('authorization')?.startsWith('Bearer ')) return next();
  if (!req.cookies?.[ACCESS_COOKIE] && !req.cookies?.mc_rt) return next(); // nothing to ride on (e.g. login)
  const cookie = req.cookies?.[CSRF_COOKIE];
  const header = req.header(CSRF_HEADER);
  if (!cookie || !header || cookie.length !== header.length || !crypto.timingSafeEqual(Buffer.from(cookie), Buffer.from(header))) {
    return next(new AppError(403, 'CSRF_FAILED', 'Missing or invalid CSRF token'));
  }
  next();
};

export const authenticate: RequestHandler = async (req, _res, next) => {
  try {
    const bearer = req.header('authorization');
    const token = bearer?.startsWith('Bearer ') ? bearer.slice(7) : req.cookies?.[ACCESS_COOKIE];
    if (!token) throw unauthorized();
    let claims;
    try { claims = verifyAccessToken(token); } catch { throw unauthorized('Session expired or invalid', 'INVALID_TOKEN'); }

    // Revocation check: the session row must still be live and the account active.
    const row = await q1(pool,
      `SELECT u.id, u.email, u.status, s.expires_at, s.revoked_at,
              (SELECT array_agg(r.name) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id) AS roles,
              (SELECT id FROM staff WHERE user_id = u.id) AS staff_id,
              (SELECT id FROM patients WHERE user_id = u.id) AS patient_id
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = $1 AND u.id = $2`, [claims.sid, claims.sub]);
    if (!row || row.revoked_at || new Date(row.expires_at) < new Date() || row.status !== 'active') {
      throw unauthorized('Session expired or revoked', 'SESSION_REVOKED');
    }
    const roles = row.roles ?? [];
    const user: AuthUser = { id: row.id, email: row.email, roles, role: roles[0], staffId: row.staff_id ?? undefined,
      patientId: row.patient_id ?? undefined, sessionId: claims.sid };
    req.user = user;
    next();
  } catch (e) { next(e); }
};

export const hasPermission = (user: AuthUser, p: Permission) => user.roles.some((r) => ROLE_PERMISSIONS[r]?.includes(p));

/** Coarse RBAC gate. Record-level checks (policy.ts) are still required inside handlers. */
export const authorize = (...perms: Permission[]): RequestHandler => async (req, _res, next) => {
  try {
    if (!req.user) throw unauthorized();
    if (!perms.some((p) => hasPermission(req.user!, p))) {
      await audit(undefined, req, { action: 'ACCESS_DENIED', outcome: 'denied', meta: { required: perms, path: req.baseUrl + req.path, method: req.method } });
      throw forbidden();
    }
    next();
  } catch (e) { next(e); }
};

export const notFoundHandler: RequestHandler = (_req, _res, next) => next(new AppError(404, 'NOT_FOUND', 'Route not found'));

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  let e: AppError | null = err instanceof AppError ? err : mapDbError(err);
  if (!e && err?.type === 'entity.parse.failed') e = new AppError(400, 'INVALID_JSON', 'Malformed JSON body');
  if (!e && err?.type === 'entity.too.large') e = new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body too large');
  if (!e) {
    logger.error({ err: { message: err?.message, stack: err?.stack }, requestId: req.id }, 'unhandled error');
    e = new AppError(500, 'INTERNAL_ERROR', 'Something went wrong. Quote the request ID to support.');
  } else if (e.status >= 500) {
    logger.error({ code: e.code, requestId: req.id }, 'server error');
  }
  res.status(e.status).json({ error: { code: e.code, message: e.message, requestId: req.id, ...(e.details ? { details: e.details } : {}) } });
};
