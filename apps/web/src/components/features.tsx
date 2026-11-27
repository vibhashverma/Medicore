'use client';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { get, list, newKey, post, qs } from '@/lib/api';
import { useAction } from '@/lib/hooks';
import { hasRole, useAuth } from '@/lib/auth';
import { Async, Badge, Button, ErrorBox, Input, Loading, Select, fmt } from './ui';

export interface PatientRow { id: string; mrn: string; firstName: string; lastName: string; dateOfBirth: string; sex: string; phone?: string; email?: string; status: string }
export interface Provider { id: string; firstName: string; lastName: string; specialty: string; timezone: string; departmentName?: string }
export interface Appt { id: string; patientId: string; providerId: string; startAt: string; endAt: string; status: string; reason?: string; providerName: string; patientName: string }

/** Type-ahead patient search (staff roles). */
export function PatientPicker({ onPick, label = 'Find patient' }: { onPick: (p: PatientRow) => void; label?: string }) {
  const [term, setTerm] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => { const t = setTimeout(() => setDebounced(term), 250); return () => clearTimeout(t); }, [term]);
  const q = useQuery({ queryKey: ['patient-search', debounced], enabled: debounced.length >= 2, queryFn: () => list<PatientRow>(`/patients${qs({ q: debounced, pageSize: 8 })}`) });
  return (
    <div>
      <Input label={label} value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Name or MRN (min 2 characters)" autoComplete="off" />
      {debounced.length >= 2 && (
        <ul className="mt-1 divide-y rounded-md border border-slate-200 bg-white" aria-label="Search results">
          {q.isLoading && <li className="p-2 text-sm text-slate-500">Searching…</li>}
          {q.data?.data.map((p) => (
            <li key={p.id}><button type="button" className="flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-brand-50" onClick={() => { onPick(p); setTerm(''); setDebounced(''); }}>
              <span>{p.firstName} {p.lastName}</span><span className="text-slate-500">{p.mrn} · {p.dateOfBirth}</span></button></li>
          ))}
          {q.data && q.data.data.length === 0 && <li className="p-2 text-sm text-slate-500">No matching patients.</li>}
          {q.error && <li className="p-2"><ErrorBox error={q.error} /></li>}
        </ul>
      )}
    </div>
  );
}

/** Booking flow: provider -> date -> free slot. Conflicts are enforced by the API/database; the UI just reports them. */
export function BookAppointment({ patientId, onBooked }: { patientId?: string; onBooked?: () => void }) {
  const { user } = useAuth();
  const isPatient = hasRole(user, 'patient');
  const [patient, setPatient] = useState<PatientRow | null>(null);
  const [providerId, setProviderId] = useState('');
  const [date, setDate] = useState('');
  const [reason, setReason] = useState('');
  const key = useRef(newKey());
  const qc = useQueryClient();
  const targetPatient = isPatient ? user!.patientId! : (patientId ?? patient?.id);

  const providers = useQuery({ queryKey: ['providers'], queryFn: () => get<Provider[]>('/providers') });
  const slots = useQuery({ queryKey: ['slots', providerId, date], enabled: !!providerId && !!date, queryFn: () => get<{ startAt: string; endAt: string }[]>(`/providers/${providerId}/availability${qs({ date })}`) });
  const prov = providers.data?.find((p) => p.id === providerId);

  const book = useAction((startAt: string) => post('/appointments', { patientId: targetPatient, providerId, startAt, reason: reason || undefined }, key.current), {
    ok: 'Appointment booked', invalidate: [['appts'], ['slots'], ['patient-appts']],
    onSuccess: () => { key.current = newKey(); onBooked?.(); },
  });
  useEffect(() => { if (book.error?.status === 409) qc.invalidateQueries({ queryKey: ['slots'] }); }, [book.error, qc]);

  return (
    <div className="space-y-3">
      {!isPatient && !patientId && (patient ? <p className="text-sm">Patient: <strong>{patient.firstName} {patient.lastName}</strong> ({patient.mrn}) <Button variant="ghost" onClick={() => setPatient(null)}>Change</Button></p> : <PatientPicker onPick={setPatient} />)}
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Provider" value={providerId} onChange={(e) => setProviderId(e.target.value)}>
          <option value="">Select a provider…</option>
          {providers.data?.map((p) => <option key={p.id} value={p.id}>Dr. {p.firstName} {p.lastName} — {p.specialty}</option>)}
        </Select>
        <Input label="Date" type="date" value={date} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} hint={prov ? `Times shown in your local time; provider works in ${prov.timezone}` : undefined} />
      </div>
      <Input label="Reason (optional)" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
      {providerId && date && (
        <div>
          <p className="mb-2 text-sm font-medium">Available times</p>
          {slots.isLoading ? <Loading /> : slots.error ? <ErrorBox error={slots.error} retry={() => slots.refetch()} /> : slots.data?.length ? (
            <ul className="flex flex-wrap gap-2" aria-label="Available time slots">
              {slots.data.map((s) => <li key={s.startAt}><Button variant="secondary" disabled={!targetPatient} loading={book.isPending && book.variables === s.startAt} onClick={() => book.mutate(s.startAt)}>{new Date(s.startAt).toLocaleTimeString(undefined, { timeStyle: 'short' })}</Button></li>)}
            </ul>
          ) : <p className="text-sm text-slate-500">No free slots that day. You can join the waiting list instead.</p>}
          {!targetPatient && <p className="mt-2 text-sm text-amber-800">Select a patient first.</p>}
          {book.error?.status === 409 && <p role="alert" className="mt-2 text-sm font-medium text-red-700">That time was just taken by another booking. The list has been refreshed — please pick another slot.</p>}
        </div>
      )}
    </div>
  );
}

/** Row actions for an appointment, limited to what the caller can do (API enforces the same rules). */
export function AppointmentActions({ a, onReschedule }: { a: Appt; onReschedule?: (a: Appt) => void }) {
  const { user } = useAuth();
  const staff = hasRole(user, 'receptionist', 'admin');
  const inv = [['appts'], ['patient-appts'], ['slots'], ['waitlist']];
  const act = (path: string, ok: string, body?: unknown) => useAction(() => post(`/appointments/${a.id}/${path}`, body ?? {}), { ok, invalidate: inv });
  const confirm = act('confirm', 'Confirmed'); const checkIn = act('check-in', 'Checked in'); const noShow = act('no-show', 'Marked no-show'); const cancel = act('cancel', 'Appointment cancelled');
  const live = ['scheduled', 'confirmed'].includes(a.status);
  return (
    <div className="flex flex-wrap gap-1">
      {staff && a.status === 'scheduled' && <Button variant="secondary" loading={confirm.isPending} onClick={() => confirm.mutate(undefined)}>Confirm</Button>}
      {staff && live && <Button variant="secondary" loading={checkIn.isPending} onClick={() => checkIn.mutate(undefined)}>Check in</Button>}
      {staff && live && <Button variant="secondary" loading={noShow.isPending} onClick={() => noShow.mutate(undefined)}>No-show</Button>}
      {live && onReschedule && <Button variant="secondary" onClick={() => onReschedule(a)}>Reschedule</Button>}
      {(live || a.status === 'checked_in') && <Button variant="danger" loading={cancel.isPending} onClick={() => { if (window.confirm('Cancel this appointment?')) cancel.mutate(undefined); }}>Cancel</Button>}
    </div>
  );
}

export function AppointmentsTable({ q, showPatient, onReschedule }: { q: ReturnType<typeof useQuery<{ data: Appt[] }>>; showPatient?: boolean; onReschedule?: (a: Appt) => void }) {
  return (
    <Async q={q} empty={(d) => d.data.length === 0}>
      {(d) => (
        <div className="overflow-x-auto"><table className="w-full text-left text-sm"><caption className="sr-only">Appointments</caption>
          <thead className="border-b text-xs uppercase text-slate-500"><tr><th scope="col" className="px-3 py-2">When</th><th scope="col" className="px-3 py-2">{showPatient ? 'Patient' : 'Provider'}</th><th scope="col" className="px-3 py-2">Reason</th><th scope="col" className="px-3 py-2">Status</th><th scope="col" className="px-3 py-2"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody className="divide-y">{d.data.map((a) => <tr key={a.id}><td className="px-3 py-2">{fmt(a.startAt)}</td><td className="px-3 py-2">{showPatient ? a.patientName : a.providerName}</td><td className="px-3 py-2">{a.reason ?? '—'}</td><td className="px-3 py-2"><Badge value={a.status} /></td><td className="px-3 py-2"><AppointmentActions a={a} onReschedule={onReschedule} /></td></tr>)}</tbody></table></div>
      )}
    </Async>
  );
}
