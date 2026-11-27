import path from 'node:path';
import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { loginUi } from '../e2e/helpers';

const OUT = path.resolve(__dirname, '../../../evidence/capstone');
const pause = (p: Page, ms = 1800) => p.waitForTimeout(ms);

/** On-screen caption so the recording explains itself. Re-applied after every full navigation. */
async function cap(p: Page, text: string, ms = 2200) {
  await p.evaluate((t) => {
    let d = document.getElementById('demo-cap');
    if (!d) {
      d = document.createElement('div'); d.id = 'demo-cap';
      d.style.cssText = 'position:fixed;left:0;right:360px;bottom:0;z-index:99999;background:rgba(11,47,87,.94);color:#fff;font:600 20px system-ui;padding:14px 24px;text-align:center';
      document.body.appendChild(d);
    }
    d.textContent = t;
  }, text);
  await pause(p, ms);
}

test('demo video: whole platform running end to end', async ({ browser }) => {
  test.setTimeout(420_000);
  const ctx = await browser.newContext({ baseURL: 'http://localhost:3101', viewport: { width: 1280, height: 720 }, recordVideo: { dir: path.join(OUT, '_video'), size: { width: 1280, height: 720 } } });
  const p = await ctx.newPage();
  p.on('response', (r) => { if (r.url().includes('/api/v1') && r.request().method() !== 'GET') console.log('API', r.status(), r.request().method(), r.url().split('/api/v1')[1]); });
  const signOut = async () => { await p.getByRole('button', { name: 'Sign out' }).click(); await expect(p).toHaveURL(/login/); };

  await p.goto('/login'); await cap(p, 'MediCore - hospital operations platform (synthetic data only)', 3000);

  // 1. Receptionist registers and books
  await loginUi(p, 'reception@medicore.test'); await cap(p, '1. Receptionist dashboard - only front-desk features are shown');
  await p.getByRole('link', { name: 'Patients', exact: true }).click(); await cap(p, 'Patient search and registration');
  await p.getByRole('button', { name: 'Register patient' }).click();
  const dlg = p.getByRole('dialog');
  await dlg.getByLabel('First name').fill('Demo'); await dlg.getByLabel('Last name').fill('Visitor');
  await dlg.getByLabel('Date of birth').fill('1992-03-14'); await dlg.getByLabel('Phone').fill('+1 555 0111');
  await cap(p, 'Registering a synthetic patient (validated on the server)', 1500);
  await dlg.getByRole('button', { name: 'Register patient' }).click();
  await expect(p.getByText('Patient registered')).toBeVisible(); await pause(p);

  await p.getByRole('link', { name: 'Appointments', exact: true }).click();
  await p.getByRole('button', { name: 'Book appointment' }).click();
  const b = p.getByRole('dialog');
  await b.getByLabel('Find patient').fill('Alice'); await b.getByRole('button', { name: /Alice Example/ }).click();
  await b.getByLabel('Provider').selectOption({ label: 'Dr. Dana Heartwell — Cardiology' });
  const d = new Date(); d.setDate(d.getDate() + 2); while ([0, 6].includes(d.getDay())) d.setDate(d.getDate() + 1);
  await b.getByLabel('Date').fill(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  await cap(p, '2. Booking: free slots come from the provider schedule and time zone', 2500);
  await b.getByRole('list', { name: 'Available time slots' }).getByRole('button').first().click();
  await expect(p.getByText('Appointment booked')).toBeVisible();
  await cap(p, 'Overlapping bookings are impossible: the database rejects them (409)', 3000);
  await p.getByRole('row', { name: /Alice Example/ }).getByRole('button', { name: 'Check in' }).click();
  await cap(p, 'Patient checked in - the waiting-time clock starts');
  await signOut();

  // 2. Patient consent
  await loginUi(p, 'alice@patient.test'); await cap(p, '3. Patient portal - Alice sees only her own data');
  await p.getByRole('link', { name: 'My appointments' }).click(); await cap(p, 'Her appointments');
  await p.getByRole('link', { name: 'Consent' }).click();
  await p.getByRole('listitem').filter({ hasText: 'treatment' }).first().getByRole('button', { name: 'Grant' }).click();
  await expect(p.getByText('Consent granted')).toBeVisible();
  await cap(p, 'Consent granted: treating clinicians may now view her record', 2800);
  await signOut();

  // 3. Doctor
  await loginUi(p, 'doctor1@medicore.test'); await cap(p, '4. Doctor dashboard - schedule and open encounters');
  await p.getByRole('link', { name: 'Encounters', exact: true }).click();
  await p.getByRole('row', { name: /Alice Example/ }).getByRole('button', { name: 'Start encounter' }).click();
  await expect(p).toHaveURL(/encounters\//);
  await cap(p, 'Encounter started (needs care relationship + patient consent)');
  await p.getByLabel('New note').fill('Synthetic demo note'); await p.getByRole('button', { name: 'Add note' }).click();
  await expect(p.getByText('Synthetic demo note')).toBeVisible();
  const vitals = p.locator('section', { hasText: 'Observations (vitals)' });
  await vitals.getByLabel('Code').fill('HR'); await vitals.getByLabel('Name').fill('Heart rate');
  await vitals.getByLabel('Value').fill('72'); await vitals.getByLabel('Unit').fill('bpm');
  await p.getByRole('button', { name: 'Add observation' }).click(); await cap(p, 'Notes, vitals, diagnoses, prescriptions and lab orders');
  p.once('dialog', (x) => x.accept());
  await p.getByRole('button', { name: 'Complete encounter' }).click();
  await cap(p, 'Completed encounters are read-only (explicit state machine)', 2800);
  await signOut();

  // 4. Cross-patient attempt, then admin audit
  await loginUi(p, 'bob@patient.test'); await cap(p, '5. Bob (another patient) tries to open Alice\'s record by URL...');
  const alice = await (await p.request.get('/api/v1/auth/me')).json();
  await p.goto('/patients/00000000-0000-4000-8000-000000000001'); await cap(p, '...the UI blocks it and the API answers 404; the attempt is audited', 3000);
  await p.goto('/dashboard'); void alice; await signOut();

  await loginUi(p, 'admin@medicore.test'); await cap(p, '6. Administrator dashboard');
  await p.getByRole('link', { name: 'Audit logs' }).click(); await p.getByLabel('Outcome').selectOption('denied');
  await cap(p, 'Append-only audit log: denied access attempts are visible', 3200);
  await p.getByRole('link', { name: 'System & FHIR' }).click(); await cap(p, 'Background jobs, notifications and FHIR (mock) tools');
  await p.getByRole('link', { name: 'Staff & departments' }).click(); await cap(p, 'Staff, departments and role permissions');
  await p.goto('http://localhost:4318/api/docs/'); await cap(p, '7. Live Swagger API documentation', 3500);
  await cap(p, 'End of demo - all data shown is synthetic', 2500);

  const vid = p.video(); await ctx.close();
  fs.copyFileSync(await vid!.path(), path.join(OUT, 'demo-recording.webm'));
});
