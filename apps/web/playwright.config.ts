import { defineConfig } from '@playwright/test';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const E2E_DB = 'postgresql://medicore_admin:dev_only_local@localhost:5440/medicore_e2e';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }], ['json', { outputFile: 'test-results/e2e.json' }]],
  globalSetup: './e2e/global-setup.ts',
  use: { baseURL: 'http://localhost:3101', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: [
    {
      command: 'npm run dev -w apps/api', cwd: root, url: 'http://localhost:4318/health', reuseExistingServer: false, timeout: 60_000,
      env: { DATABASE_URL: process.env.E2E_DATABASE_URL ?? E2E_DB, API_PORT: '4318', LOGIN_RATE_MAX: '1000', WEB_ORIGIN: 'http://localhost:3101' },
    },
    {
      command: 'npx next dev -p 3101', cwd: __dirname, url: 'http://localhost:3101/login', reuseExistingServer: false, timeout: 120_000,
      env: { API_INTERNAL_URL: 'http://localhost:4318' },
    },
  ],
});
