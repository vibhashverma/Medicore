import fs from 'node:fs';
import path from 'node:path';
import { expect, request, type Page } from '@playwright/test';

export const PW = 'E2e-Password-123';
export const seed = () => JSON.parse(fs.readFileSync(path.resolve(__dirname, '.seed.json'), 'utf8')) as {
  users: Record<string, string>; staff: Record<string, string>; patients: Record<string, string>;
};

export async function loginUi(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PW);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

/** Next weekday 14:00-20:00 UTC slot falls inside doctor1 working hours (09-17 New York). */
export function slot(daysAhead: number, hourUtc: number) {
  const d = new Date(); d.setUTCDate(d.getUTCDate() + daysAhead);
  while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
  d.setUTCHours(hourUtc, 0, 0, 0);
  return d.toISOString();
}

/** Direct API call as a user, in an isolated request context (no shared cookies). Used for test set-up only. */
export async function apiAs(_page: Page, email: string, method: 'get' | 'post', url: string, data?: object) {
  const ctx = await request.newContext({ baseURL: 'http://localhost:3101' });
  try {
    const login = await ctx.post('/api/v1/auth/login', { data: { email, password: PW } });
    const token = (await login.json()).data.accessToken;
    const res = await ctx[method](`/api/v1${url}`, { data, headers: { Authorization: `Bearer ${token}` } });
    return { status: res.status(), body: await res.json().catch(() => ({})) };
  } finally { await ctx.dispose(); }
}
