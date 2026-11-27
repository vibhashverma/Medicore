'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { RoleGate } from '@/components/Shell';
import { Async, Badge, Button, Card, ErrorBox, PageHeader, Table, Td, fmt } from '@/components/ui';
import { BookAppointment, type Appt } from '@/components/features';
import { hasRole, useAuth } from '@/lib/auth';
import { get, list, post } from '@/lib/api';
import { useAction } from '@/lib/hooks';

interface Detail { id: string; mrn: string; firstName: string; lastName: string; dateOfBirth: string; sex: string; phone?: string; email?: string; address?: string; status: string; medicalHistory?: string }
interface Summary { encounters: { id: string; status: string; chiefComplaint?: string; startedAt?: string }[]; diagnoses: { id: string; code: string; description: string; createdAt: string }[]; medications: { id: string; medication: string; doseValue: number; doseUnit: string; frequency: string; durationDays: number; status: string }[]; labs: { id: string; testName: string; status: string; orderedAt: string }[] }

function SummaryDenied({ error }: { error: unknown }) {
  const e = error as { code?: string; status?: number };
  if (e.code === 'CONSENT_REQUIRED') return <p role="alert" className="rounded-md bg-amber-50 p-3 text-amber-900">The patient has not granted (or has revoked) treatment consent, so the clinical record is hidden.</p>;
  if (e.status === 404) return <p role="alert" className="rounded-md bg-amber-50 p-3 text-amber-900">You are not on this patient&apos;s care team. Doctors can use &quot;Join care team&quot; (the action is audited).</p>;
  return <ErrorBox error={error} />;
}

export default function PatientDetail() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const clinicalRole = hasRole(user, 'doctor', 'nurse');
  const [booking, setBooking] = useState(false);
  const p = useQuery({ queryKey: ['patient', id], queryFn: () => get<Detail>(`/patients/${id}`) });
  const appts = useQuery({ queryKey: ['patient-appts', id], queryFn: () => list<Appt>(`/patients/${id}/appointments?pageSize=10`) });
  // clinical data: the API answers 403 CONSENT_REQUIRED / 404 when relationship or consent is missing, and we show that honestly
  const summary = useQuery({ queryKey: ['summary', id], enabled: clinicalRole, retry: false, queryFn: () => get<Summary>(`/patients/${id}/summary`) });
  const claim = useAction(() => post(`/patients/${id}/care-assignments`, { staffId: user!.staffId }), { ok: 'You joined the care team', invalidate: [['summary', id], ['patients']] });

  return (
    <RoleGate roles={['receptionist', 'doctor', 'nurse', 'billing_officer', 'lab_technician', 'admin']}>
      <Async q={p}>{(d) => (
        <>
          <PageHeader title={`${d.firstName} ${d.lastName}`} subtitle={`MRN ${d.mrn} · ${d.dateOfBirth} · ${d.sex}`} actions={<Badge value={d.status} />} />
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Demographics"><dl className="grid grid-cols-[8rem_1fr] gap-y-1 text-sm"><dt className="text-slate-500">Phone</dt><dd>{d.phone ?? '—'}</dd><dt className="text-slate-500">Email</dt><dd>{d.email ?? '—'}</dd><dt className="text-slate-500">Address</dt><dd>{d.address ?? '—'}</dd></dl></Card>
            <Card title="Appointments" actions={hasRole(user, 'receptionist', 'admin') && <Button variant="secondary" onClick={() => setBooking((b) => !b)}>{booking ? 'Close' : 'Book'}</Button>}>
              {booking && <div className="mb-4 border-b pb-4"><BookAppointment patientId={id} onBooked={() => setBooking(false)} /></div>}
              <Async q={appts} empty={(a) => a.data.length === 0}>{(a) => <Table caption="Patient appointments" head={['When', 'Provider', 'Status']}>{a.data.map((x) => <tr key={x.id}><Td>{fmt(x.startAt)}</Td><Td>{x.providerName}</Td><Td><Badge value={x.status} /></Td></tr>)}</Table>}</Async>
            </Card>
            {clinicalRole && (
              <Card title="Clinical record" className="lg:col-span-2" actions={hasRole(user, 'doctor') && <Button variant="secondary" loading={claim.isPending} onClick={() => claim.mutate(undefined)}>Join care team</Button>}>
                {summary.isLoading ? <p className="text-sm">Loading…</p> : summary.error ? (
                  <SummaryDenied error={summary.error} />
                ) : summary.data && (
                  <div className="space-y-4 text-sm">
                    {d.medicalHistory && <div><h3 className="font-semibold">History</h3><p>{d.medicalHistory}</p></div>}
                    <div><h3 className="font-semibold">Diagnoses</h3>{summary.data.diagnoses.length ? <ul className="list-disc pl-5">{summary.data.diagnoses.map((x) => <li key={x.id}>{x.code} — {x.description}</li>)}</ul> : <p className="text-slate-500">None recorded.</p>}</div>
                    <div><h3 className="font-semibold">Medication orders</h3>{summary.data.medications.length ? <ul className="list-disc pl-5">{summary.data.medications.map((m) => <li key={m.id}>{m.medication} {m.doseValue}{m.doseUnit} {m.frequency.replace(/_/g, ' ')} × {m.durationDays}d <Badge value={m.status} /></li>)}</ul> : <p className="text-slate-500">None.</p>}</div>
                    <div><h3 className="font-semibold">Encounters</h3>{summary.data.encounters.length ? <ul className="list-disc pl-5">{summary.data.encounters.map((e) => <li key={e.id}><Link className="text-brand-700 underline" href={`/encounters/${e.id}`}>{e.chiefComplaint ?? 'Encounter'}</Link> <Badge value={e.status} /></li>)}</ul> : <p className="text-slate-500">None.</p>}</div>
                  </div>
                )}
              </Card>
            )}
          </div>
        </>
      )}</Async>
    </RoleGate>
  );
}
