import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import client from 'prom-client';
import { API_PREFIX } from '@medicore/shared-config';
import { config } from './config';
import { logger } from './lib/logger';
import { pool } from './db/pool';
import { authenticate, csrf, errorHandler, notFoundHandler, requestId } from './middleware/core';
import { authRouter } from './modules/auth/routes';
import { patientsRouter } from './modules/patients/routes';
import { orgRouter } from './modules/org/routes';
import { appointmentsRouter, waitlistRouter } from './modules/appointments/routes';
import { encountersRouter, prescriptionsRouter } from './modules/clinical/routes';
import { labRouter } from './modules/lab/routes';
import { billingRouter } from './modules/billing/routes';
import { consentRouter } from './modules/consent/routes';
import { adminRouter } from './modules/admin/routes';
import { analyticsRouter } from './modules/analytics/routes';
import { fhirRouter } from './modules/fhir/routes';
import swaggerUi from 'swagger-ui-express';
import { buildOpenApi } from './docs/spec';
import { getCache } from './lib/cache';

client.collectDefaultMetrics();
const httpDuration = new client.Histogram({ name: 'http_request_duration_seconds', help: 'HTTP latency', labelNames: ['method', 'route', 'status'], buckets: [0.01, 0.05, 0.1, 0.3, 1, 3] });

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(requestId);
  app.use(pinoHttp({ logger, genReqId: (req) => (req as any).id, customProps: (req) => ({ userId: (req as any).user?.id }),
    serializers: { req: (r) => ({ id: r.id, method: r.method, url: r.url?.split('?')[0] }), res: (r) => ({ statusCode: r.statusCode }) } }));
  // API docs are public and static; mounted before helmet because Swagger UI needs inline scripts.
  const openapi = buildOpenApi(config.PUBLIC_API_URL);
  app.get('/api/openapi.json', (_req, res) => res.json(openapi));
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openapi, { customSiteTitle: 'MediCore API' }));
  app.use(helmet());
  app.use(cors({ origin: config.WEB_ORIGIN, credentials: true }));
  app.use(express.json({ limit: '200kb' }));
  app.use(cookieParser());
  app.use((req, res, next) => {
    const end = httpDuration.startTimer();
    res.on('finish', () => end({ method: req.method, route: req.route?.path ?? req.baseUrl ?? 'unknown', status: res.statusCode }));
    next();
  });

  // ---- ops ----
  let shuttingDown = false;
  (app as any).beginShutdown = () => { shuttingDown = true; };
  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  app.get('/ready', async (_req, res) => {
    if (shuttingDown) return void res.status(503).json({ status: 'shutting_down' });
    try { await pool.query('SELECT 1'); const c = process.env.REDIS_URL ? ((await getCache().ping()) ? 'up' : 'degraded') : 'disabled'; res.json({ status: 'ready', db: 'up', cache: c }); } catch { res.status(503).json({ status: 'not_ready', db: 'down' }); }
  });
  app.get('/metrics', async (req, res) => {
    if (req.header('x-service-token') !== config.SERVICE_TOKEN && config.NODE_ENV === 'production') return void res.status(401).end();
    res.type(client.register.contentType).send(await client.register.metrics());
  });

  // ---- public auth ----
  const v1 = express.Router();
  v1.use(csrf);
  v1.use('/auth', authRouter);

  // ---- authenticated ----
  v1.use(authenticate);
  v1.use('/patients', patientsRouter);
  v1.use('/appointments', appointmentsRouter);
  v1.use('/waiting-list', waitlistRouter);
  v1.use('/encounters', encountersRouter);
  v1.use('/prescriptions', prescriptionsRouter);
  v1.use('/lab-orders', labRouter);
  v1.use('/invoices', billingRouter);
  v1.use('/analytics', analyticsRouter);
  v1.use('/fhir', fhirRouter);
  v1.use('/', consentRouter);
  v1.use('/', orgRouter);
  v1.use('/', adminRouter);
  app.use(API_PREFIX, v1);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
