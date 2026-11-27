import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    environment: 'node', fileParallelism: false, testTimeout: 30000, hookTimeout: 60000,
    env: { NODE_ENV: 'test', LOGIN_RATE_MAX: '1000', ANALYTICS_URL: 'http://127.0.0.1:8765' },
    coverage: { provider: 'v8', reporter: ['text', 'json-summary'], include: ['src/**'] },
  },
});
