/**
 * Background worker: drains the PostgreSQL-backed job queue (notifications, reminders, waiting-list offers, FHIR exports).
 * Retry-safe: jobs are claimed with FOR UPDATE SKIP LOCKED, handlers are idempotent, exhausted jobs are parked as 'failed'.
 */
import http from 'node:http';
import { pool } from '../../api/src/db/pool';
import { runOnce } from '../../api/src/jobs/handlers';
import { logger } from '../../api/src/lib/logger';

const POLL_MS = Number(process.env.WORKER_POLL_MS ?? 1000);
const HEALTH_PORT = Number(process.env.WORKER_HEALTH_PORT ?? 4020);
let stopping = false;
let lastTick = Date.now();

async function loop() {
  while (!stopping) {
    try {
      const worked = await runOnce(pool);
      lastTick = Date.now();
      if (!worked) await new Promise((r) => setTimeout(r, POLL_MS));
    } catch (e) {
      logger.error({ err: (e as Error).message }, 'worker loop error (will retry)');
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

// Liveness: fails if the loop has not ticked recently (stuck worker). Used by the Docker HEALTHCHECK.
http.createServer((_req, res) => {
  const ok = !stopping && Date.now() - lastTick < 30_000;
  res.writeHead(ok ? 200 : 503, { 'Content-Type': 'application/json' }).end(JSON.stringify({ status: ok ? 'ok' : 'stale' }));
}).listen(HEALTH_PORT);

const shutdown = (signal: string) => {
  logger.info({ signal }, 'worker stopping after current job');
  stopping = true;
  setTimeout(() => process.exit(0), 5000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

logger.info('worker started');
loop().then(() => pool.end()).then(() => process.exit(0));
