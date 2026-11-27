'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RoleGate } from '@/components/Shell';
import { Async, Badge, Card, Input, PageHeader, Pager, Select, Table, Td, fmt } from '@/components/ui';
import { list, qs } from '@/lib/api';

interface Row { id: number; requestId?: string; actorRole?: string; action: string; resourceType?: string; patientId?: string; outcome: string; ip?: string; meta: Record<string, unknown>; createdAt: string }

export default function AuditPage() {
  const [page, setPage] = useState(1);
  const [outcome, setOutcome] = useState('');
  const [action, setAction] = useState('');
  const q = useQuery({ queryKey: ['audit', page, outcome, action], queryFn: () => list<Row>(`/audit-logs${qs({ page, pageSize: 25, outcome, action })}`) });
  return (
    <RoleGate roles={['admin']}>
      <PageHeader title="Audit logs" subtitle="Append-only. Rows hold identifiers and field names only — never clinical content." />
      <Card>
        <div className="mb-3 grid max-w-xl grid-cols-2 gap-3">
          <Select label="Outcome" value={outcome} onChange={(e) => { setOutcome(e.target.value); setPage(1); }}><option value="">All</option><option value="success">success</option><option value="denied">denied</option><option value="failure">failure</option></Select>
          <Input label="Action (exact)" placeholder="e.g. ACCESS_DENIED" value={action} onChange={(e) => { setAction(e.target.value.trim()); setPage(1); }} />
        </div>
        <Async q={q} empty={(d) => d.data.length === 0}>{(d) => (
          <><Table caption="Audit log entries" head={['Time', 'Role', 'Action', 'Resource', 'Outcome', 'Details', 'Request']}>
            {d.data.map((r) => <tr key={r.id}><Td>{fmt(r.createdAt)}</Td><Td>{r.actorRole?.replace('_', ' ') ?? '—'}</Td><Td className="font-mono text-xs">{r.action}</Td><Td>{r.resourceType ?? '—'}</Td><Td><Badge value={r.outcome} /></Td><Td className="max-w-xs truncate font-mono text-xs" title={JSON.stringify(r.meta)}>{Object.keys(r.meta).length ? JSON.stringify(r.meta) : ''}</Td><Td className="font-mono text-xs">{r.requestId?.slice(0, 8)}</Td></tr>)}
          </Table><Pager {...d.meta} onPage={setPage} /></>
        )}</Async>
      </Card>
    </RoleGate>
  );
}
