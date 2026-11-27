'use client';
import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { get, newKey, post, qs } from '@/lib/api';
import { useAction } from '@/lib/hooks';
import { Button, ErrorBox, Input, Loading, Modal, fmt } from './ui';
import type { Appt } from './features';

export function RescheduleModal({ appt, onClose }: { appt: Appt | null; onClose: () => void }) {
  const [date, setDate] = useState('');
  const key = useRef(newKey());
  const slots = useQuery({ queryKey: ['slots', appt?.providerId, date], enabled: !!appt && !!date, queryFn: () => get<{ startAt: string }[]>(`/providers/${appt!.providerId}/availability${qs({ date })}`) });
  const move = useAction((startAt: string) => post(`/appointments/${appt!.id}/reschedule`, { startAt }, key.current), {
    ok: 'Appointment rescheduled', invalidate: [['appts'], ['patient-appts'], ['slots']], onSuccess: () => { key.current = newKey(); onClose(); },
  });
  return (
    <Modal open={!!appt} title="Reschedule appointment" onClose={onClose}>
      {appt && (
        <div className="space-y-3">
          <p className="text-sm">Current time: <strong>{fmt(appt.startAt)}</strong> with {appt.providerName}</p>
          <Input label="New date" type="date" value={date} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} />
          {date && (slots.isLoading ? <Loading /> : slots.error ? <ErrorBox error={slots.error} /> : slots.data?.length ? (
            <ul className="flex flex-wrap gap-2">{slots.data.map((s) => <li key={s.startAt}><Button variant="secondary" loading={move.isPending && move.variables === s.startAt} onClick={() => move.mutate(s.startAt)}>{new Date(s.startAt).toLocaleTimeString(undefined, { timeStyle: 'short' })}</Button></li>)}</ul>
          ) : <p className="text-sm text-slate-500">No free slots that day.</p>)}
          <p className="text-xs text-slate-500">If the new time is taken, your current appointment is kept unchanged.</p>
        </div>
      )}
    </Modal>
  );
}
