'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { RoleGate } from '@/components/Shell';
import { Async, Badge, Button, Card, Input, PageHeader, Select, Table, Td, fmt } from '@/components/ui';
import { PatientPicker, type PatientRow, type Provider } from '@/components/features';
import { api, get, list, post } from '@/lib/api';
import { useAction } from '@/lib/hooks';

interface W { id: string; patientName: string; providerName: string; earliestAt: string; latestAt: string; status: string }

export default function WaitingList() {
  const [patient, setPatient] = useState<PatientRow | null>(null);
  const q = useQuery({ queryKey: ['waitlist'], queryFn: () => list<W>('/waiting-list?pageSize=50') });
  const providers = useQuery({ queryKey: ['providers'], queryFn: () => get<Provider[]>('/providers') });
  const { register, handleSubmit, reset } = useForm<{ providerId: string; earliest: string; latest: string }>();
  const add = useAction((v: { providerId: string; earliest: string; latest: string }) => post('/waiting-list', { patientId: patient!.id, providerId: v.providerId, earliestAt: new Date(v.earliest).toISOString(), latestAt: new Date(v.latest).toISOString() }),
    { ok: 'Added to waiting list', invalidate: [['waitlist']], onSuccess: () => { reset(); setPatient(null); } });
  const remove = useAction((id: string) => api(`/waiting-list/${id}`, { method: 'DELETE' }), { ok: 'Removed', invalidate: [['waitlist']] });
  return (
    <RoleGate roles={['receptionist']}>
      <PageHeader title="Waiting list" subtitle="When a matching slot is freed by a cancellation, the first waiting patient is offered it." />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Add patient" className="lg:col-span-1">
          <form className="space-y-3" onSubmit={handleSubmit((v) => add.mutate(v))}>
            {patient ? <p className="text-sm">Patient: <strong>{patient.firstName} {patient.lastName}</strong> <Button variant="ghost" onClick={() => setPatient(null)}>Change</Button></p> : <PatientPicker onPick={setPatient} />}
            <Select label="Provider" required {...register('providerId')}><option value="">Select…</option>{providers.data?.map((p) => <option key={p.id} value={p.id}>Dr. {p.lastName} — {p.specialty}</option>)}</Select>
            <Input label="Earliest acceptable" type="datetime-local" required {...register('earliest')} />
            <Input label="Latest acceptable" type="datetime-local" required {...register('latest')} />
            <Button type="submit" disabled={!patient} loading={add.isPending}>Add to list</Button>
          </form>
        </Card>
        <Card title="Current entries" className="lg:col-span-2">
          <Async q={q} empty={(d) => d.data.length === 0}>{(d) => (
            <Table caption="Waiting list" head={['Patient', 'Provider', 'Window', 'Status', '']}>
              {d.data.map((w) => <tr key={w.id}><Td>{w.patientName}</Td><Td>{w.providerName}</Td><Td>{fmt(w.earliestAt)} – {fmt(w.latestAt)}</Td><Td><Badge value={w.status} /></Td><Td>{['waiting', 'offered'].includes(w.status) && <Button variant="secondary" onClick={() => remove.mutate(w.id)}>Remove</Button>}</Td></tr>)}
            </Table>
          )}</Async>
        </Card>
      </div>
    </RoleGate>
  );
}
