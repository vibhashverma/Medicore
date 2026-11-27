/**
 * MOCK FHIR R4 server (in-memory). NOT a real integration: it exists so exports/imports can be demonstrated and tested offline.
 * Supports failure injection to exercise timeouts, retries and outages.
 */
import express from 'express';

export const MOCK_LABEL = 'MediCore MOCK FHIR server (in-memory, synthetic data only)';

export function createFhirMock() {
  const store = new Map<string, any>();
  const state = { failNext: 0, failStatus: 503, delayMs: 0, puts: 0 };
  const app = express();
  app.use(express.json({ type: ['application/json', 'application/fhir+json'], limit: '1mb' }));

  app.use(async (_req, res, next) => {
    if (state.delayMs) await new Promise((r) => setTimeout(r, state.delayMs));
    if (state.failNext > 0) { state.failNext--; return void res.status(state.failStatus).json({ resourceType: 'OperationOutcome', issue: [{ severity: 'error', code: 'transient' }] }); }
    next();
  });

  app.get('/fhir/metadata', (_req, res) => res.json({ resourceType: 'CapabilityStatement', status: 'active', fhirVersion: '4.0.1', software: { name: MOCK_LABEL } }));
  app.put('/fhir/:type/:id', (req, res) => {
    const { type, id } = req.params;
    if (!['Patient', 'Appointment', 'Encounter', 'Observation'].includes(type) || req.body?.resourceType !== type || req.body?.id !== id) {
      return void res.status(400).json({ resourceType: 'OperationOutcome', issue: [{ severity: 'error', code: 'invalid' }] });
    }
    const existed = store.has(`${type}/${id}`);
    store.set(`${type}/${id}`, req.body);
    state.puts++;
    res.status(existed ? 200 : 201).json(req.body);
  });
  app.get('/fhir/:type/:id', (req, res) => {
    const r = store.get(`${req.params.type}/${req.params.id}`);
    if (!r) return void res.status(404).json({ resourceType: 'OperationOutcome', issue: [{ severity: 'error', code: 'not-found' }] });
    res.json(r);
  });
  // test control
  app.post('/__control', (req, res) => { Object.assign(state, req.body); res.json(state); });
  return { app, store, state };
}
