import { expect, test } from '@playwright/test';
import { loginUi, seed } from './helpers';

// Assessment 01: separate experiences per role; sensitive data only where role + relationship permit.
const MATRIX: [email: string, visible: string[], hidden: string[]][] = [
  ['alice@patient.test', ['My appointments', 'My records', 'Consent', 'Who viewed my record'], ['Patients', 'Audit logs', 'Invoices', 'Lab queue']],
  ['reception@medicore.test', ['Patients', 'Appointments', 'Waiting list'], ['Audit logs', 'Invoices', 'Lab queue', 'My records']],
  ['doctor1@medicore.test', ['Patients', 'Encounters', 'Reports'], ['Audit logs', 'Invoices', 'Lab queue', 'Staff & departments']],
  ['nurse@medicore.test', ['Patients', 'Encounters'], ['Audit logs', 'Invoices', 'Lab queue', 'Reports']],
  ['lab1@medicore.test', ['Lab queue', 'Reports'], ['Patients', 'Invoices', 'Audit logs', 'Encounters']],
  ['billing@medicore.test', ['Invoices', 'Reports'], ['Patients', 'Lab queue', 'Audit logs', 'Encounters']],
  ['admin@medicore.test', ['Staff & departments', 'Audit logs', 'System & FHIR', 'Patients'], ['Invoices', 'Lab queue', 'Encounters', 'My records']],
];

for (const [email, visible, hidden] of MATRIX) {
  test(`navigation for ${email.split('@')[0]} shows only permitted sections`, async ({ page }) => {
    await loginUi(page, email);
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    for (const v of visible) await expect(nav.getByRole('link', { name: v, exact: true })).toBeVisible();
    for (const h of hidden) await expect(nav.getByRole('link', { name: h, exact: true })).toHaveCount(0);
  });
}

test('role gate: a patient opening a staff page sees no data, and the API refuses the same call', async ({ page }) => {
  await loginUi(page, 'alice@patient.test');
  await page.goto('/admin/audit');
  await expect(page.getByText('Your role does not have access to this page.')).toBeVisible();
  const res = await page.request.get('/api/v1/audit-logs');
  expect([401, 403]).toContain(res.status());
});

test('login: wrong password shows a generic error, invalid email is validated before submit', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('not-an-email');
  await page.getByLabel('Password').fill('x');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('main').getByRole('alert').first()).toContainText(/email/i);
  await page.getByLabel('Email').fill('doctor1@medicore.test');
  await page.getByLabel('Password').fill('definitely-wrong');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('Invalid email or password');
  await expect(page).toHaveURL(/\/login/);
});

test('unauthenticated visitors are redirected to login; sign-out ends the session', async ({ page }) => {
  await page.goto('/patients');
  await expect(page).toHaveURL(/\/login/);
  await loginUi(page, seed() && 'reception@medicore.test');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto('/patients');
  await expect(page).toHaveURL(/\/login/);
});
