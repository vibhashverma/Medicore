// Captures screenshots for evidence/. Run: npx playwright test -c playwright.evidence.config.ts
import { defineConfig } from '@playwright/test';
import base from './playwright.config';

export default defineConfig({ ...base, testDir: './e2e-evidence', reporter: [['list']], use: { ...base.use, viewport: { width: 1280, height: 800 } } });
