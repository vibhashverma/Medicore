// SYNTHETIC DATA ONLY. Every name, email and number below is fictional.
import { Pool } from 'pg';
import argon2 from 'argon2';
import { PERMISSIONS, ROLES, ROLE_PERMISSIONS } from '@medicore/shared-types';

export interface SeedResult {
  users: Record<string, string>; staff: Record<string, string>; patients: Record<string, string>;
  departments: Record<string, string>; password: string;
}

export async function seedAll(pool: Pool, password: string): Promise<SeedResult> {
  const hash = await argon2.hash(password);
  const out: SeedResult = { users: {}, staff: {}, patients: {}, departments: {}, password };

  for (const p of PERMISSIONS) await pool.query('INSERT INTO permissions(code) VALUES ($1) ON CONFLICT DO NOTHING', [p]);
  for (const r of ROLES) {
    await pool.query('INSERT INTO roles(name) VALUES ($1) ON CONFLICT DO NOTHING', [r]);
    for (const p of ROLE_PERMISSIONS[r]) {
      await pool.query(`INSERT INTO role_permissions(role_id, permission_code) SELECT id, $2 FROM roles WHERE name=$1 ON CONFLICT DO NOTHING`, [r, p]);
    }
  }

  for (const [code, name] of [['CARD', 'Cardiology'], ['GEN', 'General Medicine'], ['LAB', 'Laboratory'], ['ADM', 'Administration']]) {
    const r = await pool.query(`INSERT INTO departments(code, name) VALUES ($1,$2) ON CONFLICT (code) DO UPDATE SET name=EXCLUDED.name RETURNING id`, [code, name]);
    out.departments[code] = r.rows[0].id;
  }

  const mkUser = async (key: string, email: string, role: string) => {
    const u = await pool.query(`INSERT INTO users(email, password_hash) VALUES ($1,$2) ON CONFLICT (lower(email)) DO UPDATE SET password_hash=EXCLUDED.password_hash RETURNING id`, [email, hash]);
    await pool.query(`INSERT INTO user_roles(user_id, role_id) SELECT $1, id FROM roles WHERE name=$2 ON CONFLICT DO NOTHING`, [u.rows[0].id, role]);
    out.users[key] = u.rows[0].id;
    return u.rows[0].id as string;
  };
  const mkStaff = async (key: string, email: string, type: string, first: string, last: string, dept: string, provider?: { specialty: string; tz: string }) => {
    const uid = await mkUser(key, email, type);
    const s = await pool.query(`INSERT INTO staff(user_id, department_id, first_name, last_name, staff_type) VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT (user_id) DO UPDATE SET first_name=EXCLUDED.first_name RETURNING id`, [uid, out.departments[dept], first, last, type]);
    out.staff[key] = s.rows[0].id;
    if (provider) {
      await pool.query(`INSERT INTO providers(staff_id, specialty, timezone) VALUES ($1,$2,$3) ON CONFLICT (staff_id) DO NOTHING`, [s.rows[0].id, provider.specialty, provider.tz]);
      await pool.query(`DELETE FROM provider_schedules WHERE provider_id=$1`, [s.rows[0].id]);
      for (const wd of [1, 2, 3, 4, 5]) await pool.query(`INSERT INTO provider_schedules(provider_id, weekday, start_time, end_time) VALUES ($1,$2,'09:00','17:00')`, [s.rows[0].id, wd]);
    }
  };

  await mkStaff('admin', 'admin@medicore.test', 'admin', 'Ada', 'Admin', 'ADM');
  await mkStaff('reception', 'reception@medicore.test', 'receptionist', 'Riley', 'Front', 'ADM');
  await mkStaff('doctor1', 'doctor1@medicore.test', 'doctor', 'Dana', 'Heartwell', 'CARD', { specialty: 'Cardiology', tz: 'America/New_York' });
  await mkStaff('doctor2', 'doctor2@medicore.test', 'doctor', 'Dev', 'Patel', 'GEN', { specialty: 'General Medicine', tz: 'Asia/Kolkata' });
  await mkStaff('nurse', 'nurse@medicore.test', 'nurse', 'Nia', 'Carter', 'CARD');
  await mkStaff('lab1', 'lab1@medicore.test', 'lab_technician', 'Lee', 'Bench', 'LAB');
  await mkStaff('lab2', 'lab2@medicore.test', 'lab_technician', 'Lou', 'Assay', 'LAB');
  await mkStaff('billing', 'billing@medicore.test', 'billing_officer', 'Bo', 'Ledger', 'ADM');

  const mkPatient = async (key: string, email: string, first: string, last: string, dob: string, sex: string) => {
    const uid = await mkUser(key, email, 'patient');
    const p = await pool.query(`INSERT INTO patients(user_id, mrn, first_name, last_name, date_of_birth, sex, email, phone, created_by)
      VALUES ($1, 'MRN' || lpad(nextval('mrn_seq')::text, 8, '0'), $2,$3,$4,$5,$6,'+1 555 0100', $1)
      ON CONFLICT (user_id) DO UPDATE SET first_name=EXCLUDED.first_name RETURNING id`, [uid, first, last, dob, sex, email]);
    out.patients[key] = p.rows[0].id;
  };
  await mkPatient('alice', 'alice@patient.test', 'Alice', 'Example', '1985-04-12', 'female');
  await mkPatient('bob', 'bob@patient.test', 'Bob', 'Sample', '1972-11-30', 'male');
  await mkPatient('carol', 'carol@patient.test', 'Carol', 'Testcase', '1999-07-01', 'female');
  return out;
}

if (require.main === module) {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { pool } = require('./pool') as typeof import('./pool');
  const { config } = require('../config') as typeof import('../config');
  if (config.NODE_ENV === 'production') { console.error('Refusing to seed demo data in production'); process.exit(1); }
  seedAll(pool, config.SEED_PASSWORD)
    .then((r) => console.log(`Seeded synthetic data: ${Object.keys(r.users).length} users. Password comes from SEED_PASSWORD.`))
    .catch((e) => { console.error(e.message); process.exitCode = 1; })
    .finally(() => pool.end());
}
