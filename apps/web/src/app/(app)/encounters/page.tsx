'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { RoleGate } from '@/components/Shell';
import { Async, Badge, Button, Card, PageHeader, Table, Td, fmt } from '@/components/ui';
import { hasRole, useAuth } from '@/lib/auth';
import { get, list, newKey, post, qs } from '@/lib/api';
import { useAction } from '@/lib/hooks';
import type { Appt, PatientRow } from '@/components/features';

function Doctor() {
  const router = useRouter();
  const mine = useQuery({ queryKey: ['encounters', 'mine'], queryFn: () => get<{ id: string; patientName: string; mrn: string; status: string; chiefComplaint?: string; startedAt?: string }[]>('/encounters/mine') });
  const ready = useQuery({ queryKey: ['appts', 'checked-in'], queryFn: () => list<Appt>(`/appointments${qs({ status: 'checked_in', pageSize: 20 })}`) });
  const start = useAction((a: Appt) => post<{ id: string }>('/encounters', { patientId: a.patientId, appointmentId: a.id, chiefComplaint: a.reason ?? undefined }, newKey()),
    { ok: 'Encounter started', invalidate: [['encounters'], ['appts']], onSuccess: (r) => router.push(`/encounters/${r.id}`) });
  return (
    <div className="space-y-4">
      <Card title="Patients waiting (checked in)">
        <Async q={ready} empty={(d) => d.data.length === 0}>{(d) => (
          <Table caption="Checked-in appointments" head={['Patient', 'Scheduled', 'Reason', '']}>
            {d.data.map((a) => <tr key={a.id}><Td>{a.patientName}</Td><Td>{fmt(a.startAt)}</Td><Td>{a.reason ?? '—'}</Td><Td><Button loading={start.isPending && start.variables?.id === a.id} onClick={() => start.mutate(a)}>Start encounter</Button></Td></tr>)}
          </Table>
        )}</Async>
        <p className="mt-2 text-xs text-slate-500">Starting an encounter requires the patient&apos;s treatment consent; if it is missing the server refuses and explains why.</p>
      </Card>
      <Card title="My open encounters">
        <Async q={mine} empty={(d) => d.length === 0}>{(d) => (
          <Table caption="Open encounters" head={['Patient', 'MRN', 'Complaint', 'Status', '']}>
            {d.map((e) => <tr key={e.id}><Td>{e.patientName}</Td><Td>{e.mrn}</Td><Td>{e.chiefComplaint ?? '—'}</Td><Td><Badge value={e.status} /></Td><Td><Link className="text-brand-700 underline" href={`/encounters/${e.id}`}>Open</Link></Td></tr>)}
          </Table>
        )}</Async>
      </Card>
    </div>
  );
}

function Nurse() {
  const pts = useQuery({ queryKey: ['patients', 'mine'], queryFn: () => list<PatientRow>('/patients?pageSize=50') });
  return (
    <Card title="My assigned patients">
      <p className="mb-3 text-sm text-slate-600">Open a patient to see their care workflow. Observations and notes are added from an active encounter.</p>
      <Async q={pts} empty={(d) => d.data.length === 0}>{(d) => <Table caption="Assigned patients" head={['Name', 'MRN', '']}>{d.data.map((p) => <tr key={p.id}><Td>{p.firstName} {p.lastName}</Td><Td>{p.mrn}</Td><Td><Link className="text-brand-700 underline" href={`/patients/${p.id}`}>Open</Link></Td></tr>)}</Table>}</Async>
    </Card>
  );
}

export default function EncountersPage() {
  const { user } = useAuth();
  return (
    <RoleGate roles={['doctor', 'nurse']}>
      <PageHeader title="Encounters" />
      {hasRole(user, 'doctor') ? <Doctor /> : <Nurse />}
    </RoleGate>
  );
}
