'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { RoleGate } from '@/components/Shell';
import { Async, Badge, Button, Card, ErrorBox, Input, Modal, PageHeader, Pager, Select, Table, Td, fmt } from '@/components/ui';
import { list, post, qs } from '@/lib/api';
import { useAction } from '@/lib/hooks';

interface Order { id: string; testCode: string; testName: string; status: string; orderedAt: string; patientName: string; patientMrn: string }
// UI hint only: the server validates analyte and unit against its own reference metadata.
const UNITS: Record<string, string> = { GLU: 'mg/dL', HGB: 'g/dL', WBC: '10^3/uL', CHOL: 'mg/dL', K: 'mmol/L', NA: 'mmol/L', CREAT: 'mg/dL' };
const NEXT: Record<string, { act: string; label: string }> = { ordered: { act: 'collect', label: 'Mark collected' }, collected: { act: 'receive', label: 'Receive specimen' }, received: { act: 'start', label: 'Start analysis' }, resulted: { act: 'validate', label: 'Validate' } };

function ResultModal({ order, onClose }: { order: Order | null; onClose: () => void }) {
  const f = useForm<{ value: number; refLow?: number; refHigh?: number }>();
  const m = useAction((v: { value: number; refLow?: number; refHigh?: number }) => post(`/lab-orders/${order!.id}/results`, { results: [{ analyte: order!.testCode, unit: UNITS[order!.testCode], value: v.value, ...(Number.isFinite(v.refLow) ? { refLow: v.refLow } : {}), ...(Number.isFinite(v.refHigh) ? { refHigh: v.refHigh } : {}) }] }),
    { ok: 'Result entered — awaiting validation by a second technician', invalidate: [['lab']], onSuccess: () => { f.reset(); onClose(); } });
  return (
    <Modal open={!!order} title={`Enter result: ${order?.testName ?? ''}`} onClose={onClose}>
      {order && (
        <form className="space-y-3" onSubmit={f.handleSubmit((v) => m.mutate(v))} noValidate>
          <p className="text-sm text-slate-600">Patient {order.patientName} ({order.patientMrn})</p>
          <Input label={`Value (${UNITS[order.testCode] ?? 'unit'})`} type="number" step="any" required {...f.register('value', { valueAsNumber: true, required: 'Value is required' })} error={f.formState.errors.value?.message} />
          <div className="grid grid-cols-2 gap-3"><Input label="Reference low (optional)" type="number" step="any" {...f.register('refLow', { valueAsNumber: true })} /><Input label="Reference high (optional)" type="number" step="any" {...f.register('refHigh', { valueAsNumber: true })} /></div>
          {m.error && <ErrorBox error={m.error} />}
          <Button type="submit" loading={m.isPending}>Save result</Button>
        </form>
      )}
    </Modal>
  );
}

export default function LabPage() {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [entering, setEntering] = useState<Order | null>(null);
  const q = useQuery({ queryKey: ['lab', status, page], queryFn: () => list<Order>(`/lab-orders${qs({ status, page, pageSize: 15 })}`) });
  const step = useAction((v: { id: string; act: string }) => post(`/lab-orders/${v.id}/${v.act}`), { ok: 'Updated', invalidate: [['lab']] });
  return (
    <RoleGate roles={['lab_technician']}>
      <PageHeader title="Laboratory queue" subtitle="Specimen workflow: ordered → collected → received → in analysis → resulted → validated. Validation must be done by a different technician than the one who entered the result." />
      <Card>
        <div className="mb-3 max-w-xs"><Select label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All</option>{['ordered', 'collected', 'received', 'in_analysis', 'resulted', 'validated', 'rejected'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}</Select></div>
        <Async q={q} empty={(d) => d.data.length === 0}>{(d) => (
          <Table caption="Lab orders" head={['Ordered', 'Patient', 'Test', 'Status', 'Actions']}>
            {d.data.map((o) => (
              <tr key={o.id}><Td>{fmt(o.orderedAt)}</Td><Td>{o.patientName}<div className="text-xs text-slate-500">{o.patientMrn}</div></Td><Td>{o.testName}</Td><Td><Badge value={o.status} /></Td>
                <Td><span className="flex flex-wrap gap-1">
                  {NEXT[o.status] && <Button variant="secondary" loading={step.isPending && step.variables?.id === o.id} onClick={() => step.mutate({ id: o.id, act: NEXT[o.status].act })}>{NEXT[o.status].label}</Button>}
                  {o.status === 'in_analysis' && <Button onClick={() => setEntering(o)}>Enter result</Button>}
                  {['collected', 'received'].includes(o.status) && <Button variant="danger" onClick={() => { if (window.confirm('Reject this specimen?')) step.mutate({ id: o.id, act: 'reject' }); }}>Reject</Button>}
                </span></Td></tr>
            ))}
          </Table>
        )}</Async>
        {q.data && <Pager {...q.data.meta} onPage={setPage} />}
        {step.error && <div className="mt-3"><ErrorBox error={step.error} /></div>}
      </Card>
      <ResultModal order={entering} onClose={() => setEntering(null)} />
    </RoleGate>
  );
}
