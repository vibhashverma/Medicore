'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { invoiceCreateSchema } from '@medicore/shared-validation';
import { RoleGate } from '@/components/Shell';
import { Async, Badge, Button, Card, ErrorBox, Input, Modal, PageHeader, Pager, Select, Table, Td, money } from '@/components/ui';
import { PatientPicker, type PatientRow } from '@/components/features';
import { list, newKey, post, qs } from '@/lib/api';
import { useAction } from '@/lib/hooks';

interface Inv { id: string; number: string; patientName: string; totalCents: number; currency: string; status: string; createdAt: string }
type F = z.infer<typeof invoiceCreateSchema>;

function NewInvoice({ onDone }: { onDone: () => void }) {
  const [patient, setPatient] = useState<PatientRow | null>(null);
  const key = useState(() => newKey())[0];
  const { register, control, handleSubmit, watch, formState: { errors } } = useForm<F>({ resolver: zodResolver(invoiceCreateSchema), defaultValues: { items: [{ description: '', quantity: 1, unitCents: 0 }] } as any });
  const { fields, append, remove } = useFieldArray({ control, name: 'items' });
  const items = watch('items');
  const total = items?.reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.unitCents) || 0), 0) ?? 0;
  const create = useAction((v: F) => post('/invoices', { ...v, patientId: patient!.id }, key), { ok: 'Invoice created (draft)', invalidate: [['inv']], onSuccess: onDone });
  return (
    <form noValidate className="space-y-3" onSubmit={handleSubmit((v) => create.mutate(v))}>
      {patient ? <p className="text-sm">Patient: <strong>{patient.firstName} {patient.lastName}</strong> ({patient.mrn}) <Button variant="ghost" onClick={() => setPatient(null)}>Change</Button></p> : <PatientPicker onPick={setPatient} />}
      {fields.map((f, i) => (
        <div key={f.id} className="grid grid-cols-[1fr_5rem_7rem_auto] items-end gap-2">
          <Input label={i === 0 ? 'Description' : 'Description'} error={errors.items?.[i]?.description?.message} {...register(`items.${i}.description` as const)} />
          <Input label="Qty" type="number" min={1} error={errors.items?.[i]?.quantity?.message} {...register(`items.${i}.quantity` as const, { valueAsNumber: true })} />
          <Input label="Unit (cents)" type="number" min={0} error={errors.items?.[i]?.unitCents?.message} {...register(`items.${i}.unitCents` as const, { valueAsNumber: true })} />
          <Button variant="ghost" aria-label={`Remove item ${i + 1}`} disabled={fields.length === 1} onClick={() => remove(i)}>✕</Button>
        </div>
      ))}
      <Button variant="secondary" onClick={() => append({ description: '', quantity: 1, unitCents: 0 })}>Add item</Button>
      <p className="text-sm">Estimated total: <strong>{money(total)}</strong> <span className="text-slate-500">(the server recalculates the official total)</span></p>
      {create.error && <ErrorBox error={create.error} />}
      <Button type="submit" disabled={!patient} loading={create.isPending}>Create draft invoice</Button>
    </form>
  );
}

export default function BillingPage() {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ['inv', status, page], queryFn: () => list<Inv>(`/invoices${qs({ status, page, pageSize: 15 })}`) });
  const step = useAction((v: { id: string; act: string }) => post(`/invoices/${v.id}/${v.act}`), { ok: 'Invoice updated', invalidate: [['inv']] });
  return (
    <RoleGate roles={['billing_officer']}>
      <PageHeader title="Invoices" subtitle="Payment is SIMULATED. No real payment processing is performed." actions={<Button onClick={() => setOpen(true)}>New invoice</Button>} />
      <Card>
        <div className="mb-3 max-w-xs"><Select label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All</option>{['draft', 'issued', 'paid_simulated', 'void'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}</Select></div>
        <Async q={q} empty={(d) => d.data.length === 0}>{(d) => (
          <Table caption="Invoices" head={['Number', 'Patient', 'Total', 'Status', 'Actions']}>
            {d.data.map((i) => <tr key={i.id}><Td>{i.number}</Td><Td>{i.patientName}</Td><Td>{money(i.totalCents, i.currency)}</Td><Td><Badge value={i.status} /></Td>
              <Td><span className="flex flex-wrap gap-1">
                {i.status === 'draft' && <Button variant="secondary" onClick={() => step.mutate({ id: i.id, act: 'issue' })}>Issue</Button>}
                {i.status === 'issued' && <Button variant="secondary" onClick={() => step.mutate({ id: i.id, act: 'pay-simulated' })}>Mark paid (simulated)</Button>}
                {['draft', 'issued'].includes(i.status) && <Button variant="danger" onClick={() => { if (window.confirm('Void this invoice?')) step.mutate({ id: i.id, act: 'void' }); }}>Void</Button>}
              </span></Td></tr>)}
          </Table>
        )}</Async>
        {q.data && <Pager {...q.data.meta} onPage={setPage} />}
      </Card>
      <Modal open={open} title="New invoice" onClose={() => setOpen(false)}><NewInvoice onDone={() => setOpen(false)} /></Modal>
    </RoleGate>
  );
}
