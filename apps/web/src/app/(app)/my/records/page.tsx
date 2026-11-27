'use client';
import { useQuery } from '@tanstack/react-query';
import { RoleGate } from '@/components/Shell';
import { Async, Badge, Card, PageHeader, Table, Td, fmt } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { get, list } from '@/lib/api';

interface Summary { diagnoses: { id: string; code: string; description: string; createdAt: string }[]; medications: { id: string; medication: string; doseValue: number; doseUnit: string; frequency: string; durationDays: number; status: string }[]; labs: { id: string; testName: string; status: string; orderedAt: string }[]; encounters: { id: string; status: string; chiefComplaint?: string; startedAt?: string }[] }
interface LabDetail { testName: string; results: { id: string; analyte: string; value: string; unit: string; refLow?: string; refHigh?: string; flag: string }[] }

function LabResult({ id }: { id: string }) {
  const q = useQuery({ queryKey: ['lab', id], queryFn: () => get<LabDetail>(`/lab-orders/${id}`) });
  return <Async q={q}>{(d) => <Table caption={`Results for ${d.testName}`} head={['Test', 'Value', 'Reference', 'Flag']}>{d.results.map((r) => <tr key={r.id}><Td>{r.analyte}</Td><Td>{Number(r.value)} {r.unit}</Td><Td>{r.refLow ?? '–'} – {r.refHigh ?? '–'}</Td><Td><Badge value={r.flag === 'normal' ? 'success' : 'pending'} /> <span className="sr-only">{r.flag}</span> {r.flag}</Td></tr>)}</Table>}</Async>;
}

export default function MyRecords() {
  const { user } = useAuth();
  const s = useQuery({ queryKey: ['summary', user?.patientId], enabled: !!user?.patientId, queryFn: () => get<Summary>(`/patients/${user!.patientId}/summary`) });
  return (
    <RoleGate roles={['patient']}>
      <PageHeader title="My records" subtitle="Lab results appear here after a technician has validated them." />
      <Async q={s}>{(d) => (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Diagnoses">{d.diagnoses.length ? <ul className="space-y-1 text-sm">{d.diagnoses.map((x) => <li key={x.id}>{x.code} — {x.description} <span className="text-slate-500">({fmt(x.createdAt)})</span></li>)}</ul> : <p className="text-sm text-slate-500">None recorded.</p>}</Card>
          <Card title="Medications">{d.medications.length ? <ul className="space-y-1 text-sm">{d.medications.map((m) => <li key={m.id}>{m.medication} {m.doseValue}{m.doseUnit}, {m.frequency.replace(/_/g, ' ')}, {m.durationDays} days <Badge value={m.status} /></li>)}</ul> : <p className="text-sm text-slate-500">None.</p>}</Card>
          <Card title="Lab results" className="lg:col-span-2">{d.labs.length ? d.labs.map((l) => <div key={l.id} className="mb-4"><h3 className="font-semibold">{l.testName} <span className="text-xs font-normal text-slate-500">{fmt(l.orderedAt)}</span></h3><LabResult id={l.id} /></div>) : <p className="text-sm text-slate-500">No released results.</p>}</Card>
          <Card title="Visits" className="lg:col-span-2">{d.encounters.length ? <ul className="space-y-1 text-sm">{d.encounters.map((e) => <li key={e.id}>{e.chiefComplaint ?? 'Visit'} — {fmt(e.startedAt)} <Badge value={e.status} /></li>)}</ul> : <p className="text-sm text-slate-500">No visits yet.</p>}</Card>
        </div>
      )}</Async>
    </RoleGate>
  );
}
