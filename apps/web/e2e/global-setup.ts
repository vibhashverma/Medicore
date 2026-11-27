import { execSync } from 'node:child_process';
import path from 'node:path';

export default async function globalSetup() {
  const root = path.resolve(__dirname, '../../..');
  execSync('npx tsx apps/api/scripts/e2e-reset.ts', { cwd: root, stdio: 'inherit', env: { ...process.env } });
}
