#!/usr/bin/env node
/**
 * Live demo + evidence capture against a RUNNING stack with SYNTHETIC seed data.
 *   node scripts/capture-evidence.mjs [baseUrl] [outFile]
 * Exercises the capstone scenarios (conflict, IDOR, consent, audit) and writes real request/response samples to a markdown file.
 * Tokens/passwords are never written to the output.
 */
import fs from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:4317';
const OUT = process.argv[3] ?? 'evidence/capstone/live-demo-transcript.md';
const PASSWORD = process.env.SEED_PASSWORD ?? 'Demo-Pass-12345';
const analyticsToken = process.env.SERVICE_TOKEN;

const lines = [`# Live demo transcript\n\nGenerated ${new Date().toISOString()} against \`${BASE}\` using synthetic seed data. Secrets redacted.\n`];
const tokens = {};
const redact = (o) => JSON.parse(JSON.stringify(o, (k, v) => (['accessToken', 'refreshToken', 'sandboxToken'].includes(k) ? '<redacted>' : v)));

async function call(title, method, path, { as, body, headers = {}, note } = {}) {
  const h = { 'Content-Type': 'application/json', ...headers };
  if (as) h.Authorization = `Bearer ${tokens[as]}`;
  const res = await fetch(`${BASE}${path}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text.slice(0, 300); }
  const shown = typeof json === 'object' ? JSON.stringify(redact(json), null, 2).slice(0, 1400) : json;
  lines.push(`## ${title}\n${note ? `${note}\n\n` : ''}\`${method} ${path}\`${as ? ` as **${as}**` : ''}${body ? `\n\n\`\`\`json\n${JSON.stringify(body)}\n\`\`\`` : ''}\n\n**→ ${res.status}**\n\n\`\`\`json\n${shown}\n\`\`\`\n`);
  return { status: res.status, json, headers: res.headers };
}

async function login(email, key) {
  const r = await fetch(`${BASE}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD }) });
  const j = await r.json();
  if (!r.ok) throw new Error(`login failed for ${email}: ${r.status}`);
  tokens[key] = j.data.accessToken;
  return j.data.user;
}

const users = {};
for (const [k, e] of Object.entries({ reception: 'reception@medicore.test', doctor1: 'doctor1@medicore.test', doctor2: 'doctor2@medicore.test', nurse: 'nurse@medicore.test', lab1: 'lab1@medicore.test', lab2: 'lab2@medicore.test', billing: 'billing@medicore.test', admin: 'admin@medicore.test', alice: 'alice@patient.test', bob: 'bob@patient.test' })) users[k] = await login(e, k);

const nextWeekday = (n, h) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1); d.setUTCHours(h, 0, 0, 0); return d; };
const iso = (d) => d.toISOString();
const rid = Math.random().toString(36).slice(2, 8);

// --- Registration & scheduling
const reg = await call('1. Receptionist registers a synthetic patient', 'POST', '/api/v1/patients', { as: 'reception', body: { firstName: 'Demo', lastName: `Patient${rid}`, dateOfBirth: '1990-05-17', sex: 'other' }, headers: { 'Idempotency-Key': `demo-${rid}-reg` } });
const patientId = reg.json.data.id;
const provs = await call('2. List providers', 'GET', '/api/v1/providers', { as: 'reception' });
const doctor1 = provs.json.data.find((p) => p.lastName === 'Heartwell').id;
const start = iso(nextWeekday(20 + Math.floor(Math.random() * 20), 15));
const book = await call('3. Book an appointment', 'POST', '/api/v1/appointments', { as: 'reception', body: { patientId, providerId: doctor1, startAt: start, reason: 'Demo visit' }, headers: { 'Idempotency-Key': `demo-${rid}-book` } });
await call('3b. Same Idempotency-Key replays the SAME response (no second booking)', 'POST', '/api/v1/appointments', { as: 'reception', body: { patientId, providerId: doctor1, startAt: start, reason: 'Demo visit' }, headers: { 'Idempotency-Key': `demo-${rid}-book` }, note: 'Response header `Idempotent-Replay: true`.' });
const reg2 = await call('4. A second patient registered', 'POST', '/api/v1/patients', { as: 'reception', body: { firstName: 'Second', lastName: `Patient${rid}`, dateOfBirth: '1988-01-01', sex: 'unknown' } });
await call('5. CAPSTONE A: overlapping booking is rejected', 'POST', '/api/v1/appointments', { as: 'reception', body: { patientId: reg2.json.data.id, providerId: doctor1, startAt: start }, note: 'Enforced by the PostgreSQL exclusion constraint `appt_no_provider_overlap`, so it holds even under concurrent requests.' });

// --- Security
const alice = users.alice.patientId;
await call('6. CAPSTONE B: Bob (patient) tries to read Alice\'s record (IDOR)', 'GET', `/api/v1/patients/${alice}`, { as: 'bob', note: '404 rather than 403 so record IDs cannot be enumerated. The attempt is audited.' });
await call('7. Doctor without a care relationship reads Alice\'s clinical summary', 'GET', `/api/v1/patients/${alice}/summary`, { as: 'doctor2' });
await call('8. Receptionist tries to read audit logs (role boundary)', 'GET', '/api/v1/audit-logs', { as: 'reception' });

// --- Consent-aware workflow
await call('9. CAPSTONE C: doctor tries to start care without treatment consent', 'POST', '/api/v1/encounters', { as: 'doctor1', body: { patientId: alice } , note: 'Doctor first needs a care relationship; join the care team (audited), then consent is still required.' }).catch(() => {});
await call('9a. Doctor joins Alice\'s care team (audited)', 'POST', `/api/v1/patients/${alice}/care-assignments`, { as: 'doctor1', body: { staffId: users.doctor1.staffId } });
await call('9b. Clinical summary is blocked: no active consent', 'GET', `/api/v1/patients/${alice}/summary`, { as: 'doctor1' });
const consents = await call('10. Alice grants treatment consent', 'POST', `/api/v1/patients/${alice}/consents`, { as: 'alice', body: { scope: 'treatment' } });
await call('10b. Doctor can now read the clinical summary', 'GET', `/api/v1/patients/${alice}/summary`, { as: 'doctor1' });
await call('11. Alice revokes consent', 'POST', `/api/v1/consents/${consents.json.data.id}/revoke`, { as: 'alice' });
await call('11b. Access is blocked immediately', 'GET', `/api/v1/patients/${alice}/summary`, { as: 'doctor1' });
await call('12. Alice sees who accessed her record (roles only, no staff identity)', 'GET', '/api/v1/me/access-history?pageSize=5', { as: 'alice' });
await call('13. Admin queries denied access events', 'GET', '/api/v1/audit-logs?outcome=denied&pageSize=5', { as: 'admin' });

// --- Validation / failure paths
await call('14. Validation error format', 'POST', '/api/v1/patients', { as: 'reception', body: { firstName: '', dateOfBirth: 'yesterday' } });
await call('15. Unauthenticated request', 'GET', '/api/v1/patients');

// --- Analytics + FHIR
if (analyticsToken !== undefined || true) {
  const a = await call('16. Analytics report via Express (proxied to FastAPI with service token)', 'GET', `/api/v1/analytics/population`, { as: 'admin', note: 'Groups smaller than 5 are suppressed.' });
  if (a.status === 503) lines.push('> Analytics service was not running during capture.\n');
}
await call('17. FHIR export without patient consent is refused', 'GET', `/api/v1/fhir/Patient/${patientId}`, { as: 'admin' });

fs.mkdirSync(OUT.split('/').slice(0, -1).join('/') || '.', { recursive: true });
fs.writeFileSync(OUT, lines.join('\n'));
console.log(`wrote ${OUT} (${lines.length} sections)`);
