'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RoleGate } from '@/components/Shell';
import { Async, Badge, Card, PageHeader, Pager, Table, Td, fmt } from '@/components/ui';
import { list } from '@/lib/api';

interface Row { id: number; actorRole: string; action: string; outcome: string; createdAt: string }

export default function AccessHistory() {
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['access-history', page], queryFn: () => list<Row>(`/me/access-history?page=${page}&pageSize=20`) });
  return (
    <RoleGate roles={['patient']}>
      <PageHeader title="Who viewed my record" subtitle="Every access to your record is logged. Staff names are not shown, only role and action." />
      <Card><Async q={q} empty={(d) => d.data.length === 0}>{(d) => <><Table caption="Access history" head={['When', 'Role', 'Action', 'Result']}>{d.data.map((r) => <tr key={r.id}><Td>{fmt(r.createdAt)}</Td><Td>{r.actorRole?.replace('_', ' ') ?? 'system'}</Td><Td>{r.action.replace(/_/g, ' ').toLowerCase()}</Td><Td><Badge value={r.outcome} /></Td></tr>)}</Table><Pager {...d.meta} onPage={setPage} /></>}</Async></Card>
    </RoleGate>
  );
}
