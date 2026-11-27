'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RoleGate } from '@/components/Shell';
import { Async, Badge, Button, Card, ErrorBox, Input, PageHeader, Select, Table, Td, fmt } from '@/components/ui';
import { get, list, post } from '@/lib/api';
import { useAction } from '@/lib/hooks';

interface Job { id: string; type: string; attempts: number; last_error?: string; updated_at: string }
interface Notif { id: string; type: string; channel: string; status: string; attempts: number; lastError?: string; createdAt: string }

function FhirTools() {
  const [remote, setRemote] = useState('');
  const [type, setType] = useState('Patient');
  const [localId, setLocalId] = useState('');
  const pull = useAction(() => post<{ id: string; created: boolean }>('/fhir/import-remote', { remoteId: remote }), { ok: 'Imported from FHIR server', invalidate: [['patients']] });
  const push = useAction(() => post<{ queued: boolean }>('/fhir/sync', { resourceType: type, id: localId }), { ok: 'Export queued (worker will send it, with retries)' });
  return (
    <Card title="FHIR exchange (MOCK server in development)">
      <p className="mb-3 text-sm text-slate-600">Exports need the patient&apos;s &quot;fhir share&quot; consent. Administrators can export Patient and Appointment resources only; clinical resources are exported by the treating doctor.</p>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2"><h3 className="font-semibold">Import a patient</h3><Input label="Remote patient id" value={remote} onChange={(e) => setRemote(e.target.value)} placeholder="remote-001" /><Button disabled={!remote} loading={pull.isPending} onClick={() => pull.mutate(undefined)}>Import</Button>{pull.data && <p className="text-sm" role="status">{pull.data.created ? 'Created' : 'Already imported'}: {pull.data.id}</p>}{pull.error && <ErrorBox error={pull.error} />}</div>
        <div className="space-y-2"><h3 className="font-semibold">Export a record</h3><Select label="Resource" value={type} onChange={(e) => setType(e.target.value)}><option>Patient</option><option>Appointment</option></Select><Input label="Local id (UUID)" value={localId} onChange={(e) => setLocalId(e.target.value.trim())} /><Button disabled={!localId} loading={push.isPending} onClick={() => push.mutate(undefined)}>Queue export</Button>{push.error && <ErrorBox error={push.error} />}</div>
      </div>
    </Card>
  );
}

export default function SystemPage() {
  const jobs = useQuery({ queryKey: ['failed-jobs'], queryFn: () => get<Job[]>('/admin/failed-jobs') });
  const notifs = useQuery({ queryKey: ['all-notifs'], queryFn: () => list<Notif>('/notifications?pageSize=15') });
  const retry = useAction((id: string) => post(`/admin/failed-jobs/${id}/retry`), { ok: 'Job re-queued', invalidate: [['failed-jobs']] });
  return (
    <RoleGate roles={['admin']}>
      <PageHeader title="System & integrations" />
      <div className="space-y-4">
        <Card title="Failed background jobs (controlled recovery)">
          <Async q={jobs} empty={(d) => d.length === 0}>{(d) => <Table caption="Failed jobs" head={['Type', 'Attempts', 'Last error', 'Updated', '']}>{d.map((j) => <tr key={j.id}><Td>{j.type}</Td><Td>{j.attempts}</Td><Td className="max-w-xs truncate">{j.last_error}</Td><Td>{fmt(j.updated_at)}</Td><Td><Button variant="secondary" loading={retry.isPending && retry.variables === j.id} onClick={() => retry.mutate(j.id)}>Retry</Button></Td></tr>)}</Table>}</Async>
        </Card>
        <Card title="Recent notifications (sandbox)"><Async q={notifs} empty={(d) => d.data.length === 0}>{(d) => <Table caption="Notifications" head={['When', 'Type', 'Channel', 'Status', 'Attempts', 'Error']}>{d.data.map((n) => <tr key={n.id}><Td>{fmt(n.createdAt)}</Td><Td>{n.type.replace(/_/g, ' ')}</Td><Td>{n.channel}</Td><Td><Badge value={n.status} /></Td><Td>{n.attempts}</Td><Td>{n.lastError ?? ''}</Td></tr>)}</Table>}</Async></Card>
        <FhirTools />
      </div>
    </RoleGate>
  );
}
