import { Pool } from 'pg';
import { claim, complete, fail, type Job } from '../lib/jobs';
import { q1 } from '../db/pool';
import { queueNotification } from '../lib/notify';
import { hasActiveConsent } from '../lib/policy';
import { logger } from '../lib/logger';
import { exportResource } from '../modules/fhir/service';

// ---- notification adapter (sandbox). NOTHING here talks to a real email/SMS provider. ----
export interface OutboundMessage { channel: 'email' | 'sms'; to: string; subject: string; body: string; idempotencyKey: string }
export interface NotificationAdapter { name: string; send(m: OutboundMessage): Promise<{ providerMessageId: string }> }

export class MockNotificationAdapter implements NotificationAdapter {
  name = 'mock-sandbox';
  sent: OutboundMessage[] = [];
  private seen = new Set<string>();
  async send(m: OutboundMessage) {
    // Providers de-duplicate on an idempotency key; the mock does the same so a retry never double-sends.
    if (!this.seen.has(m.idempotencyKey)) { this.seen.add(m.idempotencyKey); this.sent.push(m); }
    return { providerMessageId: `mock-${m.idempotencyKey}` };
  }
}

let adapter: NotificationAdapter = new MockNotificationAdapter();
export const getAdapter = () => adapter;
export const setAdapter = (a: NotificationAdapter) => { adapter = a; };

const CONSENT_FOR: Record<string, 'lab' | 'billing' | undefined> = { lab_result: 'lab', billing: 'billing' };
const COPY: Record<string, string> = {
  appointment_confirmation: 'Your appointment is booked. Sign in to MediCore for details.',
  appointment_cancellation: 'Your appointment was cancelled. Sign in to MediCore for details.',
  appointment_reminder: 'Reminder: you have an appointment within 24 hours.',
  lab_result: 'A new lab result is available in your MediCore account.',
  billing: 'A new invoice is available in your MediCore account.',
};

type Handler = (db: Pool, job: Job) => Promise<void>;

const handlers: Record<string, Handler> = {
  async send_notification(db, job) {
    const n = await q1(db, `SELECT n.id, n.type, n.channel, n.status, n.patient_id, n.idempotency_key, p.email, p.phone FROM notifications n JOIN patients p ON p.id=n.patient_id WHERE n.id=$1`, [job.payload.notificationId]);
    if (!n || n.status === 'sent') return; // duplicate delivery of the job: safe no-op
    const scope = CONSENT_FOR[n.type];
    if (scope && !(await hasActiveConsent(db, n.patient_id, scope))) {
      await db.query(`UPDATE notifications SET status='failed', last_error='consent_missing_or_revoked' WHERE id=$1`, [n.id]);
      return; // do not retry: consent will not appear by waiting
    }
    const to = n.channel === 'sms' ? n.phone : n.email;
    if (!to) { await db.query(`UPDATE notifications SET status='failed', last_error='no_contact_method' WHERE id=$1`, [n.id]); return; }
    try {
      await db.query(`UPDATE notifications SET attempts = attempts + 1 WHERE id=$1`, [n.id]);
      await adapter.send({ channel: n.channel, to, subject: 'MediCore notification', body: COPY[n.type] ?? 'You have a notification.', idempotencyKey: n.idempotency_key });
      await db.query(`UPDATE notifications SET status='sent', sent_at=now(), last_error=NULL WHERE id=$1`, [n.id]);
    } catch (e) {
      await db.query(`UPDATE notifications SET last_error=$2, status = CASE WHEN $3 >= $4 THEN 'failed' ELSE status END WHERE id=$1`,
        [n.id, (e as Error).message.slice(0, 200), job.attempts, job.max_attempts]);
      throw e; // job layer schedules a retry with backoff
    }
  },

  async appointment_reminder(db, job) {
    const a = await q1(db, `SELECT id, patient_id, status FROM appointments WHERE id=$1`, [job.payload.appointmentId]);
    if (!a || !['scheduled', 'confirmed'].includes(a.status)) return;
    await queueNotification(db, { patientId: a.patient_id, type: 'appointment_reminder', key: `appt:${a.id}:reminder`, payload: { appointmentId: a.id } });
  },

  async fhir_export(db, job) {
    await exportResource(db, job.payload.resourceType, job.payload.localId);
  },

  /** A slot was freed: offer it to the first compatible waiting-list entry (once per freed appointment). */
  async waitlist_offer(db, job) {
    const a = await q1(db, `SELECT provider_id, start_at, end_at FROM appointments WHERE id=$1`, [job.payload.appointmentId]);
    if (!a) return;
    const w = await q1(db, `SELECT id, patient_id FROM waiting_list w WHERE status='waiting' AND provider_id=$1 AND earliest_at <= $2 AND latest_at >= $3
      AND NOT EXISTS (SELECT 1 FROM appointments x WHERE x.patient_id=w.patient_id AND x.status IN ('scheduled','confirmed','checked_in','in_progress') AND tstzrange(x.start_at,x.end_at) && tstzrange($2,$3))
      ORDER BY created_at LIMIT 1`, [a.provider_id, a.start_at, a.end_at]);
    if (!w) return;
    const r = await db.query(`UPDATE waiting_list SET status='offered' WHERE id=$1 AND status='waiting'`, [w.id]);
    if (r.rowCount) await queueNotification(db, { patientId: w.patient_id, type: 'appointment_confirmation', key: `waitlist:${w.id}:offer`, payload: { waitlistOffer: true, startAt: a.start_at } });
  },
};

/** Process one ready job. Returns false when the queue is empty. */
export async function runOnce(db: Pool): Promise<boolean> {
  const job = await claim(db);
  if (!job) return false;
  try {
    const h = handlers[job.type];
    if (!h) throw new Error(`no handler for ${job.type}`);
    await h(db, job);
    await complete(db, job.id);
  } catch (e) {
    logger.warn({ jobId: job.id, type: job.type, attempt: job.attempts, err: (e as Error).message }, 'job failed');
    await fail(db, job, (e as Error).message);
  }
  return true;
}

export async function drain(db: Pool, max = 100) {
  let n = 0;
  while (n < max && (await runOnce(db))) n++;
  return n;
}
