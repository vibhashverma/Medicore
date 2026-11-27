import { createApp } from './app';
import { config } from './config';
import { logger } from './lib/logger';
import { pool } from './db/pool';

const app = createApp();
const server = app.listen(config.API_PORT, () => logger.info({ port: config.API_PORT }, 'api listening'));

// Graceful shutdown: stop accepting (readiness goes 503), finish in-flight requests, close the pool.
function shutdown(signal: string) {
  logger.info({ signal }, 'shutting down');
  (app as any).beginShutdown?.();
  const t = setTimeout(() => process.exit(1), 10_000);
  t.unref();
  server.close(() => { pool.end().finally(() => process.exit(0)); });
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
