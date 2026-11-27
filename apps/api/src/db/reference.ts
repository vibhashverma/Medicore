import { Pool } from 'pg';
import { PERMISSIONS, ROLES, ROLE_PERMISSIONS } from '@medicore/shared-types';

/** Roles and permissions are reference data owned by code (shared-types). Idempotent; safe to run on every deploy. */
export async function syncReferenceData(pool: Pool) {
  for (const p of PERMISSIONS) await pool.query('INSERT INTO permissions(code) VALUES ($1) ON CONFLICT DO NOTHING', [p]);
  for (const r of ROLES) {
    await pool.query('INSERT INTO roles(name) VALUES ($1) ON CONFLICT DO NOTHING', [r]);
    await pool.query(`DELETE FROM role_permissions WHERE role_id=(SELECT id FROM roles WHERE name=$1) AND permission_code <> ALL($2::text[])`, [r, ROLE_PERMISSIONS[r]]);
    for (const p of ROLE_PERMISSIONS[r]) {
      await pool.query(`INSERT INTO role_permissions(role_id, permission_code) SELECT id, $2 FROM roles WHERE name=$1 ON CONFLICT DO NOTHING`, [r, p]);
    }
  }
}
