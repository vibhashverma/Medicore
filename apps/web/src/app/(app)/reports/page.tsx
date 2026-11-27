'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { hasRole, useAuth } from '@/lib/auth';
import { RoleGate } from '@/components/Shell';
import { Async, Card, Input, PageHeader, Table, Td } from '@/components/ui';
import { api, qs } from '@/lib/api';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const pct = (n?: number | null) => (n === null || n === undefined ? '—' : `${(n * 100).toFixed(1)}%`);

export default function Reports() {
  const { user } = useAuth();
  const [start, setStart] = useState(iso(new Date(Date.now() - 30 * 86400_000)));
  const [end, setEnd] = useState(iso(new Date(Date.now() + 86400_000)));
  const range = qs({ start, end });
  const run = (name: string) => api<any>(`/analytics/${name}${range}`);
  const ops = hasRole(user, 'admin', 'receptionist', 'doctor');
  const lab = hasRole(user, 'admin', 'lab_technician', 'doctor');
  const popn = hasRole(user, 'admin', 'doctor');
  const util = useQuery({ queryKey: ['rep', 'util', range], enabled: ops, queryFn: () => run('utilization') });
  const wait = useQuery({ queryKey: ['rep', 'wait', range], enabled: ops, queryFn: () => run('wait-times') });
  const tat = useQuery({ queryKey: ['rep', 'tat', range], enabled: lab, queryFn: () => run('lab-turnaround') });
  const pop = useQuery({ queryKey: ['rep', 'pop'], enabled: popn, queryFn: () => api<any>('/analytics/population') });
  return (
    <RoleGate roles={['receptionist', 'doctor', 'lab_technician', 'billing_officer', 'admin']}>
      <PageHeader title="Operational reports" subtitle="De-identified aggregates from the analytics service. No diagnoses or treatment recommendations." />
      <div className="mb-4 grid max-w-md grid-cols-2 gap-3"><Input label="From" type="date" value={start} onChange={(e) => setStart(e.target.value)} /><Input label="To (exclusive)" type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
      <div className="grid gap-4 lg:grid-cols-2">
        {ops && <Card title="Provider utilization"><Async q={util} empty={(d) => d.data.length === 0}>{(d) => <Table caption="Provider utilization" head={['Provider', 'Appointments', 'Booked min', 'Available min', 'Utilization']}>{d.data.map((r: any) => <tr key={r.providerId}><Td className="font-mono text-xs">{r.providerId.slice(0, 8)}</Td><Td>{r.appointments}</Td><Td>{r.bookedMinutes}</Td><Td>{r.availableMinutes}</Td><Td>{pct(r.utilization)}</Td></tr>)}</Table>}</Async></Card>}
        {ops && <Card title="Waiting time (check-in → encounter start)"><Async q={wait}>{(d) => <dl className="grid grid-cols-2 gap-2 text-sm"><dt>Visits measured</dt><dd>{d.data.count}</dd><dt>Mean</dt><dd>{d.data.mean ?? '—'} min</dd><dt>Median</dt><dd>{d.data.median ?? '—'} min</dd><dt>90th percentile</dt><dd>{d.data.p90 ?? '—'} min</dd><dt>Max</dt><dd>{d.data.max ?? '—'} min</dd></dl>}</Async></Card>}
        {lab && <Card title="Lab turnaround (order → validated)"><Async q={tat} empty={(d) => d.data.length === 0}>{(d) => <Table caption="Lab turnaround" head={['Test', 'Count', 'Mean (min)', 'Median', 'P90']}>{d.data.map((r: any) => <tr key={r.testCode}><Td>{r.testCode}</Td><Td>{r.count}</Td><Td>{r.mean}</Td><Td>{r.median}</Td><Td>{r.p90}</Td></tr>)}</Table>}</Async></Card>}
        {popn && <Card title="Synthetic population"><Async q={pop}>{(d) => <div className="space-y-2 text-sm"><p>Total patients: <strong>{d.data.total}</strong></p>{(['bySex', 'byAgeBand', 'byStatus'] as const).map((k) => <div key={k}><h3 className="font-semibold">{k.replace('by', 'By ')}</h3><ul>{Object.entries<number | null>(d.data[k]).map(([g, n]) => <li key={g}>{g}: {n === null ? <span title={`Hidden: fewer than ${d.meta.suppressionThreshold}`}>&lt;{d.meta.suppressionThreshold} (suppressed)</span> : n}</li>)}</ul></div>)}</div>}</Async></Card>}
      </div>
    </RoleGate>
  );
}
