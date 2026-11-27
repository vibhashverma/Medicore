'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RoleGate } from '@/components/Shell';
import { Async, Badge, Card, PageHeader, Pager, Table, Td, fmt } from '@/components/ui';
import { list } from '@/lib/api';

interface N { id: string; type: string; channel: string; status: string; createdAt: string; sentAt?: string }

export default function Notifications() {
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['notifications', page], queryFn: () => list<N>(`/notifications?page=${page}&pageSize=20`) });
  return (
    <RoleGate roles={['patient']}>
      <PageHeader title="Notifications" subtitle="Sandbox mode: messages are recorded, not delivered to a real email/SMS provider." />
      <Card><Async q={q} empty={(d) => d.data.length === 0}>{(d) => <><Table caption="Notifications" head={['When', 'Type', 'Channel', 'Status']}>{d.data.map((n) => <tr key={n.id}><Td>{fmt(n.createdAt)}</Td><Td>{n.type.replace(/_/g, ' ')}</Td><Td>{n.channel}</Td><Td><Badge value={n.status} /></Td></tr>)}</Table><Pager {...d.meta} onPage={setPage} /></>}</Async></Card>
    </RoleGate>
  );
}
