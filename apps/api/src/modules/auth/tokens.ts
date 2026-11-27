import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../../config';

export interface AccessClaims { sub: string; sid: string }

export const signAccessToken = (userId: string, sessionId: string) =>
  jwt.sign({ sid: sessionId }, config.JWT_ACCESS_SECRET, { subject: userId, expiresIn: `${config.ACCESS_TTL_MIN}m`, algorithm: 'HS256' });

export function verifyAccessToken(token: string): AccessClaims {
  const p = jwt.verify(token, config.JWT_ACCESS_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload;
  if (!p.sub || typeof p.sid !== 'string') throw new Error('bad claims');
  return { sub: p.sub, sid: p.sid };
}

export const newOpaqueToken = () => crypto.randomBytes(32).toString('base64url');
export const hashToken = (t: string) => crypto.createHash('sha256').update(t).digest('hex');
