import path from 'node:path';
import { test } from '@playwright/test';
import { apiAs, loginUi, seed, slot } from '../e2e/helpers';

const OUT = path.resolve(__dirname, '../../../evidence');
const shot = (page: import('@playwright/test').Page, dir: string, name: string) => page.screenshot({ path: path.join(OUT, dir, `${name}.png`), fullPage: true });

test('role dashboards and key screens', async ({ page, browser }) => {
  const S = seed();
  // some data so screens are not empty
  await apiAs(page, 'alice@patient.test', 'post', `/patients/${S.patients.alice}/consents`, { scope: 'treatment' });
  await apiAs(page, 'alice@patient.test', 'post', `/patients/${S.patients.alice}/consents`, { scope: 'lab' });
  const a = await apiAs(page, 'reception@medicore.test', 'post', '/appointments', { patientId: S.patients.alice, providerId: S.staff.doctor1, startAt: slot(3, 15), reason: 'Annual review' });
  await apiAs(page, 'reception@medicore.test', 'post', `/appointments/${a.body.data.id}/check-in`, {});
  const e = await apiAs(page, 'doctor1@medicore.test', 'post', '/encounters', { patientId: S.patients.alice, appointmentId: a.body.data.id, chiefComplaint: 'Annual review' });
  await apiAs(page, 'doctor1@medicore.test', 'post', `/encounters/${e.body.data.id}/observations`, { code: 'HR', display: 'Heart rate', value: 72, unit: 'bpm' });
  await apiAs(page, 'doctor1@medicore.test', 'post', '/lab-orders', { encounterId: e.body.data.id, testCode: 'GLU', testName: 'Glucose' });
  await apiAs(page, 'billing@medicore.test', 'post', '/invoices', { patientId: S.patients.alice, items: [{ description: 'Consultation', quantity: 1, unitCents: 12000 }] });
  await apiAs(page, 'bob@patient.test', 'get', `/patients/${S.patients.alice}`); // denied -> shows in audit

  const roles: [string, string, string[]][] = [
    ['alice@patient.test', 'patient', ['dashboard', 'my/appointments', 'my/consents', 'my/access-history']],
    ['reception@medicore.test', 'receptionist', ['dashboard', 'patients', 'appointments', 'waiting-list']],
    ['doctor1@medicore.test', 'doctor', ['dashboard', 'encounters', `encounters/${e.body.data.id}`]],
    ['nurse@medicore.test', 'nurse', ['dashboard']],
    ['lab1@medicore.test', 'lab', ['dashboard', 'lab']],
    ['billing@medicore.test', 'billing', ['dashboard', 'billing']],
    ['admin@medicore.test', 'admin', ['dashboard', 'admin/audit', 'admin/staff', 'admin/system']],
  ];
  for (const [email, role, pages] of roles) {
    const ctx = await browser.newContext({ baseURL: 'http://localhost:3101', viewport: { width: 1280, height: 800 } });
    const p = await ctx.newPage();
    await loginUi(p, email);
    for (const pg of pages) {
      await p.goto(`/${pg}`);
      await p.waitForLoadState('networkidle');
      await shot(p, 'assessment-01-frontend', `${role}-${pg.replace(/[\/-]/g, '_').replace(/_[0-9a-f]{8}-.*/, '_detail')}`);
    }
    await ctx.close();
  }
  // responsive: phone-size layout
  const m = await browser.newContext({ baseURL: 'http://localhost:3101', viewport: { width: 390, height: 780 } });
  const mp = await m.newPage();
  await loginUi(mp, 'alice@patient.test');
  await mp.waitForLoadState('networkidle');
  await shot(mp, 'assessment-01-frontend', 'responsive-mobile-patient-dashboard');
  await m.close();
});
