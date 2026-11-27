import type { Request } from 'express';
import { Db, pool } from '../db/pool';

export interface AuditEvent {
  action: string;
  resourceType?: string;
  resourceId?: string;
  patientId?: string | null;
  outcome?: 'success' | 'denied' | 'failure';
  /** IDs and field NAMES only — never clinical values, passwords or tokens. */
  meta?: Record<string, unknown>;
}

export async function audit(db: Db | undefined, req: Request, e: AuditEvent, actor?: { id?: string; role?: string }) {
  await (db ?? pool).query(
    `INSERT INTO audit_logs (request_id, actor_id, actor_role, action, resource_type, resource_id, patient_id, outcome, ip, meta)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [req.id, actor?.id ?? req.user?.id ?? null, actor?.role ?? req.user?.role ?? null, e.action, e.resourceType ?? null,
      e.resourceId ?? null, e.patientId ?? null, e.outcome ?? 'success', req.ip ?? null, JSON.stringify(e.meta ?? {})],
  );
}
