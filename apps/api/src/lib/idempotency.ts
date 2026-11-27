import crypto from 'node:crypto';
import type { RequestHandler } from 'express';
import { pool } from '../db/pool';
import { AppError } from './errors';

/**
 * Idempotency-Key support for POST creates.
 * - same key + same body  -> replays the stored response (no second side effect)
 * - same key + other body -> 422
 * - same key while first request still running -> 409
 * Failed (non-2xx) attempts release the key so the client can correct and retry.
 */
export const idempotent: RequestHandler = async (req, res, next) => {
  const key = req.header('idempotency-key');
  if (!key || !req.user) return next();
  try {
    if (!/^[\w-]{8,100}$/.test(key)) throw new AppError(400, 'BAD_IDEMPOTENCY_KEY', 'Idempotency-Key must be 8-100 chars [A-Za-z0-9_-]');
    const route = `${req.method} ${req.baseUrl}${req.path}`;
    const hash = crypto.createHash('sha256').update(JSON.stringify(req.body ?? {})).digest('hex');
    const ins = await pool.query(
      `INSERT INTO idempotency_keys (user_id, key, route, request_hash) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
      [req.user.id, key, route, hash]);
    if (ins.rowCount === 0) {
      const { rows } = await pool.query(`SELECT route, request_hash, status_code, response FROM idempotency_keys WHERE user_id=$1 AND key=$2`, [req.user.id, key]);
      const prev = rows[0];
      if (!prev || prev.request_hash !== hash || prev.route !== route) throw new AppError(422, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was used with a different request');
      if (prev.status_code === null) throw new AppError(409, 'REQUEST_IN_PROGRESS', 'The original request is still being processed');
      res.setHeader('Idempotent-Replay', 'true');
      return void res.status(prev.status_code).json(prev.response);
    }
    const json = res.json.bind(res);
    res.json = (body: unknown) => {
      const ok = res.statusCode >= 200 && res.statusCode < 300;
      const p = ok
        ? pool.query(`UPDATE idempotency_keys SET status_code=$3, response=$4 WHERE user_id=$1 AND key=$2`, [req.user!.id, key, res.statusCode, JSON.stringify(body)])
        : pool.query(`DELETE FROM idempotency_keys WHERE user_id=$1 AND key=$2`, [req.user!.id, key]);
      p.catch(() => undefined).finally(() => json(body));
      return res;
    };
    next();
  } catch (e) { next(e); }
};
