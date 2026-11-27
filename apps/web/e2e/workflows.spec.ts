import { expect, test } from '@playwright/test';
import { apiAs, loginUi, seed, slot } from './helpers';

test.describe.configure({ mode: 'serial' });

test('receptionist books an appointment in the UI; the patient sees it; a second booking for the same time is refused', async ({ page, browser }) => {
  const S = seed();
  await loginUi(page, 'reception@medicore.test');
  await page.getByRole('link', { name: 'Appointments', exact: true }).click();
  await page.getByRole('button', { name: 'Book appointment' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Find patient').fill('Alice');
  await dialog.getByRole('button', { name: /Alice Example/ }).click();
  await dialog.getByLabel('Provider').selectOption({ label: 'Dr. Dana Heartwell — Cardiology' });
  const date = new Date(); date.setDate(date.getDate() + 2);
  while ([0, 6].includes(date.getDay())) date.setDate(date.getDate() + 1);
  const ymd = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  await dialog.getByLabel('Date').fill(ymd);
  const first = dialog.getByRole('list', { name: 'Available time slots' }).getByRole('button').first();
  await expect(first).toBeVisible();
  await first.click();
  await expect(page.getByText('Appointment booked')).toBeVisible();

  // patient sees it in their own list
  const ctx = await browser.newContext({ baseURL: 'http://localhost:3101' });
  const p2 = await ctx.newPage();
  await loginUi(p2, 'alice@patient.test');
  await p2.getByRole('link', { name: 'My appointments' }).click();
  await expect(p2.getByRole('table').getByText('scheduled')).toBeVisible();

  // API-level duplicate at the same instant is rejected by the database constraint
  const list = await apiAs(page, 'reception@medicore.test', 'get', '/appointments?status=scheduled');
  const booked = list.body.data[0];
  const dup = await apiAs(page, 'reception@medicore.test', 'post', '/appointments', { patientId: S.patients.bob, providerId: booked.providerId, startAt: booked.startAt });
  expect(dup.status).toBe(409);
  expect(dup.body.error.code).toBe('APPOINTMENT_CONFLICT');
  await ctx.close();
});

test('cross-patient access: Bob cannot open Alice via URL or API', async ({ page }) => {
  const S = seed();
  await loginUi(page, 'bob@patient.test');
  await page.goto(`/patients/${S.patients.alice}`);
  await expect(page.getByText('Your role does not have access to this page.')).toBeVisible();
  const r = await page.request.get(`/api/v1/patients/${S.patients.alice}`);
  expect(r.status()).toBe(404);
});

test('consent: patient grants then revokes; the doctor immediately loses/gains access to the clinical record', async ({ page, browser }) => {
  const S = seed();
  // doctor joins the care team of Carol (audited), but has no consent yet
  await apiAs(page, 'doctor1@medicore.test', 'post', `/patients/${S.patients.carol}/care-assignments`, { staffId: S.staff.doctor1 });
  const doc = await browser.newContext({ baseURL: 'http://localhost:3101' });
  const dp = await doc.newPage();
  await loginUi(dp, 'doctor1@medicore.test');
  await dp.goto(`/patients/${S.patients.carol}`);
  await expect(dp.getByText(/has not granted \(or has revoked\) treatment consent/)).toBeVisible();

  await loginUi(page, 'carol@patient.test');
  await page.getByRole('link', { name: 'Consent' }).click();
  const row = page.getByRole('listitem').filter({ hasText: 'treatment' }).first();
  await row.getByRole('button', { name: 'Grant' }).click();
  await expect(page.getByText('Consent granted')).toBeVisible();

  await dp.reload();
  await expect(dp.getByRole('heading', { name: 'Diagnoses' })).toBeVisible();

  await row.getByRole('button', { name: 'Revoke' }).click();
  await expect(page.getByText(/takes effect immediately/)).toBeVisible();
  await dp.reload();
  await expect(dp.getByText(/has not granted \(or has revoked\) treatment consent/)).toBeVisible();

  // and Carol can see the access trail
  await page.getByRole('link', { name: 'Who viewed my record' }).click();
  await expect(page.getByRole('table')).toContainText('doctor');
  await doc.close();
});

test('doctor starts an encounter from a checked-in appointment, adds a note, completes it; it becomes read-only', async ({ page }) => {
  const S = seed();
  await apiAs(page, 'carol@patient.test', 'post', `/patients/${S.patients.carol}/consents`, { scope: 'treatment' });
  const appt = await apiAs(page, 'reception@medicore.test', 'post', '/appointments', { patientId: S.patients.carol, providerId: S.staff.doctor1, startAt: slot(6, 19), reason: 'Follow-up visit' });
  expect(appt.status).toBe(201);
  await apiAs(page, 'reception@medicore.test', 'post', `/appointments/${appt.body.data.id}/check-in`, {});

  await loginUi(page, 'doctor1@medicore.test');
  await page.getByRole('link', { name: 'Encounters', exact: true }).click();
  await page.getByRole('row', { name: /Carol Testcase/ }).getByRole('button', { name: 'Start encounter' }).click();
  await expect(page.getByRole('heading', { name: 'Follow-up visit' })).toBeVisible();

  await page.getByLabel('New note').fill('Synthetic test note');
  await page.getByRole('button', { name: 'Add note' }).click();
  await expect(page.getByText('Synthetic test note')).toBeVisible();

  // invalid prescription is refused by validation before it is sent
  await page.getByLabel('Medication').fill('Testol');
  await page.getByLabel('Dose', { exact: true }).fill('-5');
  await page.getByLabel('Duration (days)').fill('7');
  await page.getByRole('button', { name: 'Create draft' }).click();
  await expect(page.getByRole('alert').filter({ hasText: /greater than 0|positive/i }).first()).toBeVisible();

  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Complete encounter' }).click();
  await expect(page.getByText(/can no longer be changed/)).toBeVisible();
  await expect(page.getByLabel('New note')).toHaveCount(0);
});

test('admin sees denied-access events produced by the earlier cross-patient attempts', async ({ page }) => {
  await loginUi(page, 'admin@medicore.test');
  await page.getByRole('link', { name: 'Audit logs' }).click();
  await page.getByLabel('Outcome').selectOption('denied');
  await expect(page.getByRole('table')).toContainText('ACCESS_DENIED');
});
