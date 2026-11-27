import { zodToJsonSchema } from 'zod-to-json-schema';
import { z, type ZodTypeAny } from 'zod';
import { ROLE_PERMISSIONS, type Permission, type Role } from '@medicore/shared-types';
import * as v from '@medicore/shared-validation';

/** Single source of truth for API docs. tests/openapi.test.ts fails if a real route is missing here. */
interface Ep {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete'; path: string; tag: string; summary: string;
  perms?: Permission[]; public?: boolean; body?: ZodTypeAny; query?: string[]; ok?: number; errors?: number[]; note?: string; example?: unknown;
}

const PAGE = ['page', 'pageSize'];
const e = (method: Ep['method'], path: string, tag: string, summary: string, o: Partial<Ep> = {}): Ep => ({ method, path, tag, summary, ...o });

export const ENDPOINTS: Ep[] = [
  // ---- Authentication ----
  e('post', '/auth/login', 'Authentication', 'Log in; sets httpOnly cookies and returns tokens', { public: true, body: v.loginSchema, errors: [400, 401, 429], example: { email: 'doctor1@medicore.test', password: '<password>' } }),
  e('post', '/auth/refresh', 'Authentication', 'Rotate the refresh token (reuse revokes the whole session family)', { public: true, errors: [401, 429] }),
  e('post', '/auth/logout', 'Authentication', 'Revoke the current session family', { public: true }),
  e('get', '/auth/me', 'Authentication', 'Current user, roles and permissions', { errors: [401] }),
  e('post', '/auth/register', 'Authentication', 'Patient self-registration', { public: true, body: v.registerPatientAccountSchema, ok: 201, errors: [400, 409, 429] }),
  e('post', '/auth/password-reset/request', 'Authentication', 'Request a reset (sandbox: token returned only outside production)', { public: true, body: v.passwordResetRequestSchema }),
  e('post', '/auth/password-reset/confirm', 'Authentication', 'Set a new password with a single-use token (revokes all sessions)', { public: true, body: v.passwordResetConfirmSchema, errors: [400] }),
  // ---- Patients ----
  e('get', '/patients', 'Patients', 'Search patients (care-team scoped for doctors/nurses)', { perms: ['patient.read', 'patient.read_minimal'], query: [...PAGE, 'q', 'status'] }),
  e('post', '/patients', 'Patients', 'Register a patient (supports Idempotency-Key)', { perms: ['patient.register'], body: v.patientCreateSchema, ok: 201, errors: [400] }),
  e('get', '/patients/{id}', 'Patients', 'Patient demographics; medicalHistory only when relationship + consent allow', { perms: [], errors: [404] }),
  e('patch', '/patients/{id}', 'Patients', 'Update fields allowed for the caller role', { body: v.patientUpdateSchema, errors: [400, 403, 404] }),
  e('post', '/patients/{id}/care-assignments', 'Patients', 'Add a doctor/nurse to the care team', { errors: [403, 404, 422] }),
  e('get', '/patients/{id}/summary', 'Patients', 'Clinical summary (relationship + treatment consent required)', { errors: [403, 404] }),
  e('get', '/patients/{id}/appointments', 'Patients', 'Appointment history', { query: PAGE, errors: [404] }),
  // ---- Departments / staff / providers ----
  e('get', '/departments', 'Staff & Departments', 'List departments', { perms: ['department.read'] }),
  e('post', '/departments', 'Staff & Departments', 'Create department', { perms: ['department.manage'], body: v.departmentSchema, ok: 201, errors: [400, 409] }),
  e('patch', '/departments/{id}', 'Staff & Departments', 'Update department', { perms: ['department.manage'], errors: [404] }),
  e('get', '/staff', 'Staff & Departments', 'List staff', { perms: ['staff.manage'], query: [...PAGE, 'staffType', 'departmentId'] }),
  e('post', '/staff', 'Staff & Departments', 'Create a staff account (doctors also become providers)', { perms: ['staff.manage'], body: v.staffCreateSchema, ok: 201, errors: [400, 409] }),
  e('patch', '/staff/{id}', 'Staff & Departments', 'Assign department / activate / deactivate (revokes sessions)', { perms: ['staff.manage'], errors: [404] }),
  e('get', '/roles', 'Staff & Departments', 'Roles and their permissions', { perms: ['staff.manage'] }),
  e('get', '/providers', 'Providers', 'List active providers', { perms: ['provider.read'], query: ['departmentId'] }),
  e('get', '/providers/{id}/schedules', 'Providers', 'Weekly working windows (provider-local time)', { perms: ['provider.read'] }),
  e('put', '/providers/{id}/schedules', 'Providers', 'Replace weekly schedule', { perms: ['schedule.manage'], errors: [400, 404] }),
  e('post', '/providers/{id}/time-off', 'Providers', 'Block a period', { perms: ['schedule.manage'], ok: 201 }),
  e('get', '/providers/{id}/availability', 'Providers', 'Free slots for a date (provider time zone, returned in UTC)', { perms: ['provider.read'], query: ['date'] }),
  // ---- Appointments ----
  e('get', '/appointments', 'Appointments', 'List appointments (scoped by role)', { perms: ['appointment.read', 'appointment.own'], query: [...PAGE, 'providerId', 'patientId', 'status', 'from', 'to'] }),
  e('post', '/appointments', 'Appointments', 'Book; overlap => 409 APPOINTMENT_CONFLICT. Supports Idempotency-Key', { perms: ['appointment.book', 'appointment.own'], body: v.appointmentCreateSchema, ok: 201, errors: [400, 404, 409, 422] }),
  e('get', '/appointments/{id}', 'Appointments', 'Appointment detail', { perms: ['appointment.read', 'appointment.own'], errors: [404] }),
  e('post', '/appointments/{id}/cancel', 'Appointments', 'Cancel (frees slot; offers it to the waiting list)', { perms: ['appointment.manage', 'appointment.own'], body: v.appointmentCancelSchema, errors: [404, 409] }),
  e('post', '/appointments/{id}/confirm', 'Appointments', 'scheduled -> confirmed', { perms: ['appointment.manage'], errors: [404, 409] }),
  e('post', '/appointments/{id}/check-in', 'Appointments', '-> checked_in (starts wait-time clock)', { perms: ['appointment.manage'], errors: [404, 409] }),
  e('post', '/appointments/{id}/no-show', 'Appointments', '-> no_show', { perms: ['appointment.manage'], errors: [404, 409] }),
  e('post', '/appointments/{id}/reschedule', 'Appointments', 'Atomic move; original kept if the new slot conflicts', { perms: ['appointment.manage', 'appointment.own'], body: v.appointmentRescheduleSchema, ok: 201, errors: [404, 409, 422] }),
  e('get', '/waiting-list', 'Appointments', 'Waiting list', { perms: ['waitlist.manage', 'appointment.own'], query: [...PAGE, 'providerId', 'status'] }),
  e('post', '/waiting-list', 'Appointments', 'Join the waiting list', { perms: ['waitlist.manage', 'appointment.own'], body: v.waitlistSchema, ok: 201 }),
  e('delete', '/waiting-list/{id}', 'Appointments', 'Leave the waiting list', { perms: ['waitlist.manage', 'appointment.own'], errors: [404] }),
  // ---- Encounters / diagnoses ----
  e('get', '/encounters', 'Encounters', 'Encounters for a patient (relationship + consent)', { perms: ['encounter.read'], query: [...PAGE, 'patientId'], errors: [403, 404] }),
  e('get', '/encounters/mine', 'Encounters', "Doctor's open encounters", { perms: ['encounter.manage'] }),
  e('post', '/encounters', 'Encounters', 'Start an encounter (needs checked-in appointment if given, and treatment consent)', { perms: ['encounter.manage'], body: v.encounterCreateSchema, ok: 201, errors: [403, 404, 409, 422] }),
  e('get', '/encounters/{id}', 'Encounters', 'Encounter with notes, observations, diagnoses, prescriptions, labs', { perms: ['encounter.read'], errors: [403, 404] }),
  e('post', '/encounters/{id}/notes', 'Encounters', 'Add a note (in-progress only)', { perms: ['encounter.manage', 'encounter.support'], body: v.noteSchema, ok: 201, errors: [404, 409] }),
  e('post', '/encounters/{id}/observations', 'Encounters', 'Record an observation (vitals)', { perms: ['encounter.manage', 'encounter.support'], body: v.observationSchema, ok: 201, errors: [404, 409] }),
  e('post', '/encounters/{id}/diagnoses', 'Diagnoses', 'Record a diagnosis (doctor of the encounter)', { perms: ['diagnosis.write'], body: v.diagnosisSchema, ok: 201, errors: [403, 404, 409] }),
  e('post', '/encounters/{id}/complete', 'Encounters', 'Complete; encounter becomes immutable', { perms: ['encounter.manage'], errors: [403, 404, 409] }),
  // ---- Prescriptions ----
  e('post', '/encounters/{id}/prescriptions', 'Prescriptions', 'Create a draft medication order (educational; no clinical advice)', { perms: ['prescription.write'], body: v.prescriptionSchema, ok: 201, errors: [400, 403, 404, 409] }),
  e('get', '/prescriptions', 'Prescriptions', 'Prescriptions for a patient', { perms: ['prescription.read'], query: [...PAGE, 'patientId'], errors: [403, 404] }),
  ...(['activate', 'cancel', 'discontinue', 'complete'] as const).map((a) => e('post', `/prescriptions/{id}/${a}`, 'Prescriptions', `Transition prescription: ${a}`, { perms: ['prescription.write'], errors: [403, 404, 409] })),
  // ---- Lab ----
  e('post', '/lab-orders', 'Laboratory', 'Order a test', { perms: ['lab.order'], body: v.labOrderSchema, ok: 201, errors: [403, 404, 409] }),
  e('get', '/lab-orders', 'Laboratory', 'Lab queue / patient results', { perms: ['lab.read'], query: [...PAGE, 'status', 'patientId'] }),
  e('get', '/lab-orders/{id}', 'Laboratory', 'Order with results (patients see validated only)', { perms: ['lab.read'], errors: [403, 404] }),
  ...(['collect', 'receive', 'start', 'reject'] as const).map((a) => e('post', `/lab-orders/{id}/${a}`, 'Laboratory', `Lab workflow step: ${a}`, { perms: ['lab.process'], errors: [404, 409] })),
  e('post', '/lab-orders/{id}/cancel', 'Laboratory', 'Doctor cancels own order', { perms: ['lab.order'], errors: [403, 404, 409] }),
  e('post', '/lab-orders/{id}/results', 'Laboratory', 'Enter results (units checked against reference metadata)', { perms: ['lab.process'], ok: 201, errors: [400, 404, 409, 422] }),
  e('post', '/lab-orders/{id}/validate', 'Laboratory', 'Validate results (must be a different technician)', { perms: ['lab.validate'], errors: [403, 404, 409, 422] }),
  // ---- Billing ----
  e('get', '/invoices', 'Billing', 'List invoices', { perms: ['billing.read'], query: [...PAGE, 'status', 'patientId'] }),
  e('post', '/invoices', 'Billing', 'Create invoice; totals computed server-side', { perms: ['billing.manage'], body: v.invoiceCreateSchema, ok: 201, errors: [400, 404] }),
  e('get', '/invoices/{id}', 'Billing', 'Invoice with items', { perms: ['billing.read'], errors: [404] }),
  e('post', '/invoices/{id}/issue', 'Billing', 'draft -> issued (queues billing notification)', { perms: ['billing.manage'], errors: [404, 409] }),
  e('post', '/invoices/{id}/pay-simulated', 'Billing', 'issued -> paid_simulated (NO real payment processing)', { perms: ['billing.manage'], errors: [404, 409] }),
  e('post', '/invoices/{id}/void', 'Billing', 'Void an invoice', { perms: ['billing.manage'], errors: [404, 409] }),
  // ---- Consent ----
  e('get', '/patients/{id}/consents', 'Consent', 'Consents and history', { perms: ['consent.self', 'consent.record'], errors: [404] }),
  e('post', '/patients/{id}/consents', 'Consent', 'Grant consent for a scope', { perms: ['consent.self', 'consent.record'], body: v.consentSchema, ok: 201, errors: [404, 409] }),
  e('post', '/consents/{id}/revoke', 'Consent', 'Revoke consent (effective immediately)', { perms: ['consent.self', 'consent.record'], errors: [404, 409] }),
  // ---- Audit / notifications / admin ----
  e('get', '/audit-logs', 'Audit', 'Search audit logs', { perms: ['audit.read'], query: [...PAGE, 'action', 'patientId', 'actorId', 'outcome'] }),
  e('get', '/me/access-history', 'Audit', 'Who accessed my record (role/action/time only)', { perms: ['audit.read_own'], query: PAGE }),
  e('get', '/notifications', 'Notifications', 'Notifications (own for patients, all for admins)', { perms: ['notification.read'], query: PAGE }),
  e('get', '/admin/failed-jobs', 'Administration', 'Jobs that exhausted retries', { perms: ['admin.jobs'] }),
  e('post', '/admin/failed-jobs/{id}/retry', 'Administration', 'Re-queue a failed job', { perms: ['admin.jobs'], errors: [404] }),
  e('get', '/admin/overview', 'Administration', 'System counters', { perms: ['admin.jobs'] }),
  // ---- Analytics ----
  e('get', '/analytics/{report}', 'Analytics', 'utilization | wait-times | lab-turnaround | population (proxied to FastAPI)', { perms: ['analytics.read'], query: ['start', 'end'], errors: [400, 403, 404, 503], note: 'population is aggregate; groups under 5 are suppressed' }),
  // ---- FHIR ----
  e('get', '/fhir/{type}/{id}', 'FHIR', 'Export Patient | Appointment | Encounter | Observation as FHIR R4 JSON', { perms: ['fhir.exchange'], errors: [400, 403, 404] }),
  e('post', '/fhir/sync', 'FHIR', 'Queue export to the FHIR server (async, retried)', { perms: ['fhir.exchange'], body: z.object({ resourceType: z.enum(['Patient', 'Appointment', 'Encounter', 'Observation']), id: v.uuid }), ok: 202, errors: [403, 404] }),
  e('get', '/fhir/sync-status/{type}/{id}', 'FHIR', 'Sync records for a resource', { perms: ['fhir.exchange'] }),
  e('post', '/fhir/import', 'FHIR', 'Import a FHIR Patient (admin; idempotent by remote id)', { perms: ['fhir.exchange'], ok: 201, errors: [403, 422] }),
  e('post', '/fhir/import-remote', 'FHIR', 'Fetch a Patient from the FHIR server and import it', { perms: ['fhir.exchange'], ok: 201, errors: [403, 404, 502] }),
];

const rolesFor = (perms: Permission[] = []): Role[] =>
  (Object.keys(ROLE_PERMISSIONS) as Role[]).filter((r) => perms.some((p) => ROLE_PERMISSIONS[r].includes(p)));

const ERR: Record<number, string> = {
  400: 'Validation error (VALIDATION_ERROR) or bad request', 401: 'Not authenticated / session revoked', 403: 'Forbidden (FORBIDDEN, CONSENT_REQUIRED, CSRF_FAILED)',
  404: 'Not found (also returned when the record belongs to someone else)', 409: 'Conflict (APPOINTMENT_CONFLICT, INVALID_STATE_TRANSITION, DUPLICATE)',
  422: 'Unprocessable (business rule violated)', 429: 'Rate limited', 502: 'Upstream FHIR server unavailable', 503: 'Dependency unavailable',
};

function example(s: any): unknown {
  if (!s) return undefined;
  if (s.enum) return s.enum[0];
  if (s.anyOf) return example(s.anyOf[0]);
  switch (s.type) {
    case 'object': return Object.fromEntries(Object.entries<any>(s.properties ?? {}).map(([k, p]) => [k, example(p)]));
    case 'array': return [example(s.items)];
    case 'integer': case 'number': return s.minimum ?? 1;
    case 'boolean': return true;
    case 'string': return s.format === 'uuid' ? '3f2b8c1e-9a4d-4e0b-8f6a-2d1c7b5e9a10' : s.format === 'date-time' ? '2026-03-02T15:00:00Z' : s.format === 'date' ? '1990-01-31' : s.format === 'email' ? 'user@example.test' : 'string';
    default: return undefined;
  }
}

export function buildOpenApi(serverUrl = 'http://localhost:4000') {
  const paths: Record<string, any> = {};
  for (const ep of ENDPOINTS) {
    const params: any[] = [...(ep.path.match(/\{(\w+)\}/g) ?? []).map((p) => ({ name: p.slice(1, -1), in: 'path', required: true, schema: { type: 'string' } })),
      ...(ep.query ?? []).map((q) => ({ name: q, in: 'query', required: false, schema: { type: 'string' } }))];
    const schema = ep.body ? (zodToJsonSchema(ep.body as any, { target: 'openApi3', $refStrategy: 'none' }) as any) : undefined;
    if (schema) delete schema.$schema;
    const ex = ep.example ?? example(schema);
    const roles = rolesFor(ep.perms);
    const op: any = {
      tags: [ep.tag], summary: ep.summary,
      description: [ep.note, ep.public ? 'Authentication: none (public).' : 'Authentication: access token (cookie `mc_at` or `Authorization: Bearer`).',
        !ep.public && ep.perms?.length ? `Required role(s): ${roles.join(', ')}.` : !ep.public ? 'Required role: any authenticated user; record-level authorization applies.' : '',
        'Record-level authorization and consent are enforced server-side in addition to the role check.'].filter(Boolean).join('\n\n'),
      'x-roles': ep.public ? ['public'] : ep.perms?.length ? roles : ['any authenticated (record-level rules)'],
      security: ep.public ? [] : [{ cookieAuth: [] }, { bearerAuth: [] }],
      parameters: params,
      responses: {
        [String(ep.ok ?? 200)]: { description: 'Success', content: { 'application/json': { schema: { type: 'object', properties: { data: {} } }, example: { data: ex ?? {} } } } },
        ...Object.fromEntries([...(ep.errors ?? []), 500].map((c) => [String(c), { description: ERR[c] ?? 'Internal error (INTERNAL_ERROR)', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } }])),
      },
    };
    if (schema) op.requestBody = { required: true, content: { 'application/json': { schema, example: ex } } };
    if (ep.method === 'post' && /appointments$|patients$|encounters$|lab-orders$|invoices$/.test(ep.path)) {
      op.parameters.push({ name: 'Idempotency-Key', in: 'header', required: false, schema: { type: 'string' }, description: 'Repeat-safe creates: same key + same body replays the first response.' });
    }
    (paths[ep.path] ??= {})[ep.method] = op;
  }
  return {
    openapi: '3.0.3',
    info: { title: 'MediCore API', version: '1.0.0', description: 'Hospital operations API (synthetic data only). Errors: `{ "error": { "code", "message", "requestId", "details?" } }`. Lists: `{ "data": [], "meta": { "page", "pageSize", "total" } }`. Mutating cookie-authenticated calls need the `X-CSRF-Token` header (value of the `mc_csrf` cookie).' },
    servers: [{ url: `${serverUrl}/api/v1` }],
    tags: [...new Set(ENDPOINTS.map((x) => x.tag))].map((name) => ({ name })),
    paths,
    components: {
      securitySchemes: { cookieAuth: { type: 'apiKey', in: 'cookie', name: 'mc_at' }, bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
      schemas: { Error: { type: 'object', properties: { error: { type: 'object', properties: { code: { type: 'string' }, message: { type: 'string' }, requestId: { type: 'string' }, details: {} } } } } },
    },
  };
}

export function buildPostman(serverUrl = '{{baseUrl}}') {
  const spec = buildOpenApi();
  const folders = new Map<string, any[]>();
  for (const [path, ops] of Object.entries<any>(spec.paths)) {
    for (const [method, op] of Object.entries<any>(ops)) {
      const url = `${serverUrl}/api/v1${path.replace(/\{(\w+)\}/g, '{{$1}}')}`;
      const item = {
        name: `${method.toUpperCase()} ${path}`,
        request: {
          method: method.toUpperCase(),
          header: [{ key: 'Content-Type', value: 'application/json' }, ...(op.security.length ? [{ key: 'Authorization', value: 'Bearer {{accessToken}}' }] : [])],
          url: { raw: url, host: [serverUrl], path: ['api', 'v1', ...path.split('/').filter(Boolean).map((s: string) => s.replace(/\{(\w+)\}/g, '{{$1}}'))] },
          description: op.description,
          ...(op.requestBody ? { body: { mode: 'raw', raw: JSON.stringify(op.requestBody.content['application/json'].example, null, 2) } } : {}),
        },
        ...(path === '/auth/login' ? { event: [{ listen: 'test', script: { exec: ['const j = pm.response.json(); if (j.data) pm.collectionVariables.set("accessToken", j.data.accessToken);'] } }] } : {}),
      };
      (folders.get(op.tags[0]) ?? folders.set(op.tags[0], []).get(op.tags[0])!).push(item);
    }
  }
  return {
    info: { name: 'MediCore API', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json', description: 'Generated from the OpenAPI registry. Run "POST /auth/login" first; the token is stored in {{accessToken}}. Synthetic data only.' },
    variable: [{ key: 'baseUrl', value: 'http://localhost:4000' }, { key: 'accessToken', value: '' }],
    item: [...folders].map(([name, item]) => ({ name, item })),
  };
}
