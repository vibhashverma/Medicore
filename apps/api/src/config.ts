import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().default(4000),
  PUBLIC_API_URL: z.string().default('http://localhost:4000'),
  WEB_ORIGIN: z.string().default('http://localhost:3000'),
  DATABASE_URL: z.string().min(1),
  TEST_DATABASE_URL: z.string().optional(),
  JWT_ACCESS_SECRET: z.string().min(32),
  SERVICE_TOKEN: z.string().min(32),
  COOKIE_SECURE: z.enum(['true', 'false']).default('false'),
  ACCESS_TTL_MIN: z.coerce.number().default(15),
  REFRESH_TTL_DAYS: z.coerce.number().default(7),
  ANALYTICS_URL: z.string().default('http://localhost:8000'),
  FHIR_BASE_URL: z.string().default('http://localhost:4010/fhir'),
  NOTIFY_MODE: z.enum(['mock']).default('mock'),
  LOGIN_RATE_MAX: z.coerce.number().default(20),
  LOG_LEVEL: z.string().default('info'),
  SEED_PASSWORD: z.string().default('Demo-Pass-12345'),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(): Config {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    // Print variable names only, never values.
    const names = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Invalid environment configuration: ${names}`);
  }
  const cfg = parsed.data;
  if (cfg.NODE_ENV === 'test' && cfg.TEST_DATABASE_URL) cfg.DATABASE_URL = cfg.TEST_DATABASE_URL;
  return cfg;
}

export const config = loadConfig();
