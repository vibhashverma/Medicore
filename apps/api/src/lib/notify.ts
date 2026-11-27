import { Db, q1 } from '../db/pool';
import { enqueue } from './jobs';

export type NotificationType = 'appointment_confirmation' | 'appointment_cancellation' | 'appointment_reminder' | 'lab_result' | 'billing';

/** Creates a pending notification + a job to deliver it. Same key twice => only one notification (idempotent). */
export async function queueNotification(db: Db, n: { patientId: string; type: NotificationType; key: string; payload?: object; channel?: 'email' | 'sms'; runAfter?: Date }) {
  const row = await q1(db,
    `INSERT INTO notifications (patient_id, type, channel, idempotency_key, payload) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`,
    [n.patientId, n.type, n.channel ?? 'email', n.key, JSON.stringify(n.payload ?? {})]);
  if (!row) return null;
  await enqueue(db, 'send_notification', `notif:${n.key}`, { notificationId: row.id }, n.runAfter);
  return row.id as string;
}
