/**
 * Creates the FIRST administrator of a fresh environment (production has no demo seed).
 *   BOOTSTRAP_ADMIN_EMAIL=... BOOTSTRAP_ADMIN_PASSWORD=... node api/dist/db/bootstrap-admin.js
 * Refuses to run if an administrator already exists. The password is read from the environment, never logged.
 */
import argon2 from 'argon2';
import { passwordSchema } from '@medicore/shared-validation';
import { pool } from './pool';
import { syncReferenceData } from './reference';

export async function bootstrapAdmin(email: string, password: string): Promise<'created' | 'exists'> {
  const pw = passwordSchema.safeParse(password);
  if (!pw.success) throw new Error(`Password rejected: ${pw.error.issues[0].message}`);
  await syncReferenceData(pool);
  const existing = await pool.query(`SELECT 1 FROM staff WHERE staff_type='admin' LIMIT 1`);
  if (existing.rowCount) return 'exists';
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const dep = await client.query(`INSERT INTO departments(code,name) VALUES ('ADM','Administration') ON CONFLICT (code) DO UPDATE SET name=EXCLUDED.name RETURNING id`);
    const u = await client.query(`INSERT INTO users(email,password_hash) VALUES ($1,$2) RETURNING id`, [email, await argon2.hash(password)]);
    await client.query(`INSERT INTO user_roles(user_id, role_id) SELECT $1, id FROM roles WHERE name='admin'`, [u.rows[0].id]);
    await client.query(`INSERT INTO staff(user_id, department_id, first_name, last_name, staff_type) VALUES ($1,$2,'System','Administrator','admin')`, [u.rows[0].id, dep.rows[0].id]);
    await client.query('COMMIT');
    return 'created';
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}

if (require.main === module) {
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL; const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (!email || !password) { console.error('Set BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD'); process.exit(1); }
  bootstrapAdmin(email, password)
    .then((r) => console.log(r === 'created' ? `Administrator created: ${email}` : 'An administrator already exists; nothing changed.'))
    .catch((e) => { console.error(e.message); process.exitCode = 1; })
    .finally(() => pool.end());
}
