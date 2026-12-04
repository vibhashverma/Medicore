'use client';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useForm , type FieldValues } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { diagnosisSchema, labOrderSchema, noteSchema, observationSchema, prescriptionSchema } from '@medicore/shared-validation';
import { RoleGate } from '@/components/Shell';
import { Async, Badge, Button, Card, ErrorBox, Input, PageHeader, Select, Table, Td, Textarea, fmt } from '@/components/ui';
import { hasRole, useAuth } from '@/lib/auth';
import { get, post } from '@/lib/api';
import { applyServerErrors, useAction } from '@/lib/hooks';

interface Enc {
  id: string; patientId: string; status: string; chiefComplaint?: string; startedAt?: string;
  notes: { id: string; body: string; author?: string; createdAt: string }[];
  observations: { id: string; code: string; display: string; value: string; unit: string; recordedAt: string }[];
  diagnoses: { id: string; code: string; description: string }[];
  prescriptions: { id: string; medication: string; doseValue: string; doseUnit: string; frequency: string; durationDays: number; status: string }[];
  labs: { id: string; testCode: string; testName: string; status: string }[];
}

const FREQ = ['once_daily', 'twice_daily', 'three_times_daily', 'four_times_daily', 'weekly', 'as_needed'];

function Form<V extends FieldValues>({ schema, path, id, ok, children, defaults, submit }: { schema: z.ZodType<V, FieldValues>; path: string; id: string; ok: string; defaults?: Partial<V>; submit: string; children: (r: ReturnType<typeof useForm<FieldValues, unknown, V>>) => React.ReactNode }) {
  const f = useForm<FieldValues, unknown, V>({ resolver: zodResolver(schema), defaultValues: defaults as any });
  const m = useAction((v: V) => post(`/encounters/${id}/${path}`, v), { ok, invalidate: [['encounter', id]], onSuccess: () => f.reset(defaults as any) });
  return (
    <form noValidate className="space-y-2" onSubmit={f.handleSubmit((v) => m.mutate(v, { onError: (e) => applyServerErrors(e, f.setError as any) }))}>
      {children(f)}
      <Button type="submit" loading={m.isPending}>{submit}</Button>
    </form>
  );
}

export default function EncounterPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const doctor = hasRole(user, 'doctor');
  const q = useQuery({ queryKey: ['encounter', id], queryFn: () => get<Enc>(`/encounters/${id}`), retry: false });
  const inv = [['encounter', id]];
  const complete = useAction(() => post(`/encounters/${id}/complete`), { ok: 'Encounter completed', invalidate: inv });
  const rx = useAction((v: { rid: string; act: string }) => post(`/prescriptions/${v.rid}/${v.act}`), { ok: 'Prescription updated', invalidate: inv });

  return (
    <RoleGate roles={['doctor', 'nurse']}>
      <Async q={q}>{(e) => {
        const active = e.status === 'in_progress';
        return (
          <>
            <PageHeader title={e.chiefComplaint ?? 'Encounter'} subtitle={`Started ${fmt(e.startedAt)}`} actions={<span className="flex items-center gap-2"><Badge value={e.status} />{doctor && active && <Button loading={complete.isPending} onClick={() => { if (window.confirm('Complete this encounter? It becomes read-only.')) complete.mutate(undefined); }}>Complete encounter</Button>}</span>} />
            {!active && <p role="status" className="mb-4 rounded-md bg-slate-100 p-3 text-sm">This encounter is {e.status} and can no longer be changed.</p>}
            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="Observations (vitals)">
                {e.observations.length > 0 && <Table caption="Observations" head={['When', 'Observation', 'Value']}>{e.observations.map((o) => <tr key={o.id}><Td>{fmt(o.recordedAt)}</Td><Td>{o.display}</Td><Td>{Number(o.value)} {o.unit}</Td></tr>)}</Table>}
                {active && <div className="mt-3 border-t pt-3"><Form schema={observationSchema} path="observations" id={id} ok="Observation recorded" submit="Add observation" defaults={{ code: '', display: '', unit: '' } as any}>
                  {(f) => <div className="grid grid-cols-2 gap-2"><Input label="Code" placeholder="HR" error={(f.formState.errors as any).code?.message} {...f.register('code' as any)} /><Input label="Name" placeholder="Heart rate" error={(f.formState.errors as any).display?.message} {...f.register('display' as any)} /><Input label="Value" type="number" step="any" error={(f.formState.errors as any).value?.message} {...f.register('value' as any, { valueAsNumber: true })} /><Input label="Unit" placeholder="bpm" error={(f.formState.errors as any).unit?.message} {...f.register('unit' as any)} /></div>}
                </Form></div>}
              </Card>

              <Card title="Notes">
                {e.notes.length > 0 && <ul className="space-y-2 text-sm">{e.notes.map((n) => <li key={n.id} className="rounded bg-slate-50 p-2"><span className="text-xs text-slate-500">{n.author ?? 'Staff'} · {fmt(n.createdAt)}</span><p>{n.body}</p></li>)}</ul>}
                {active && <div className="mt-3 border-t pt-3"><Form schema={noteSchema} path="notes" id={id} ok="Note added" submit="Add note" defaults={{ body: '' } as any}>{(f) => <Textarea label="New note" error={(f.formState.errors as any).body?.message} {...f.register('body' as any)} />}</Form></div>}
              </Card>

              <Card title="Diagnoses">
                {e.diagnoses.length > 0 && <ul className="list-disc pl-5 text-sm">{e.diagnoses.map((d) => <li key={d.id}>{d.code} — {d.description}</li>)}</ul>}
                {doctor && active && <div className="mt-3 border-t pt-3"><Form schema={diagnosisSchema} path="diagnoses" id={id} ok="Diagnosis recorded" submit="Record diagnosis" defaults={{ code: '', description: '' } as any}>
                  {(f) => <div className="grid grid-cols-[8rem_1fr] gap-2"><Input label="Code" placeholder="I10" error={(f.formState.errors as any).code?.message} {...f.register('code' as any)} /><Input label="Description" error={(f.formState.errors as any).description?.message} {...f.register('description' as any)} /></div>}
                </Form></div>}
              </Card>

              <Card title="Prescriptions">
                {e.prescriptions.length > 0 && <Table caption="Prescriptions" head={['Medication', 'Dose', 'Frequency', 'Days', 'Status', '']}>{e.prescriptions.map((p) => <tr key={p.id}><Td>{p.medication}</Td><Td>{Number(p.doseValue)} {p.doseUnit}</Td><Td>{p.frequency.replace(/_/g, ' ')}</Td><Td>{p.durationDays}</Td><Td><Badge value={p.status} /></Td>
                  <Td>{doctor && <span className="flex gap-1">{p.status === 'draft' && <Button variant="secondary" onClick={() => rx.mutate({ rid: p.id, act: 'activate' })}>Activate</Button>}{['draft', 'active'].includes(p.status) && <Button variant="secondary" onClick={() => rx.mutate({ rid: p.id, act: 'cancel' })}>Cancel</Button>}</span>}</Td></tr>)}</Table>}
                {doctor && active && <div className="mt-3 border-t pt-3"><Form schema={prescriptionSchema} path="prescriptions" id={id} ok="Prescription drafted" submit="Create draft" defaults={{ medication: '', doseUnit: 'mg', frequency: 'once_daily' } as any}>
                  {(f) => <div className="grid grid-cols-2 gap-2"><Input label="Medication" error={(f.formState.errors as any).medication?.message} {...f.register('medication' as any)} /><Input label="Dose" type="number" step="any" error={(f.formState.errors as any).doseValue?.message} {...f.register('doseValue' as any, { valueAsNumber: true })} />
                    <Select label="Unit" {...f.register('doseUnit' as any)}>{['mg', 'g', 'mcg', 'ml', 'units', 'tablet'].map((u) => <option key={u}>{u}</option>)}</Select><Select label="Frequency" {...f.register('frequency' as any)}>{FREQ.map((u) => <option key={u} value={u}>{u.replace(/_/g, ' ')}</option>)}</Select>
                    <Input label="Duration (days)" type="number" error={(f.formState.errors as any).durationDays?.message} {...f.register('durationDays' as any, { valueAsNumber: true })} /></div>}
                </Form></div>}
                <p className="mt-2 text-xs text-slate-500">Educational platform: no treatment recommendations are generated.</p>
              </Card>

              <Card title="Laboratory orders" className="lg:col-span-2">
                {e.labs.length > 0 && <Table caption="Lab orders" head={['Test', 'Code', 'Status']}>{e.labs.map((l) => <tr key={l.id}><Td>{l.testName}</Td><Td>{l.testCode}</Td><Td><Badge value={l.status} /></Td></tr>)}</Table>}
                {doctor && active && <LabOrder encounterId={id} />}
              </Card>
            </div>
          </>
        );
      }}</Async>
      {q.error && null}
    </RoleGate>
  );
}

function LabOrder({ encounterId }: { encounterId: string }) {
  const f = useForm<z.infer<typeof labOrderSchema>>({ resolver: zodResolver(labOrderSchema), defaultValues: { encounterId, testCode: 'GLU', testName: 'Glucose' } });
  const m = useAction((v: z.infer<typeof labOrderSchema>) => post('/lab-orders', v), { ok: 'Lab test ordered', invalidate: [['encounter', encounterId]] });
  const TESTS: Record<string, string> = { GLU: 'Glucose', HGB: 'Hemoglobin', WBC: 'White blood cell count', CHOL: 'Cholesterol', K: 'Potassium', NA: 'Sodium', CREAT: 'Creatinine' };
  return (
    <form className="mt-3 flex flex-wrap items-end gap-2 border-t pt-3" onSubmit={f.handleSubmit((v) => m.mutate({ ...v, testName: TESTS[v.testCode] ?? v.testCode }))}>
      <Select label="Test" {...f.register('testCode')}>{Object.entries(TESTS).map(([c, n]) => <option key={c} value={c}>{n} ({c})</option>)}</Select>
      <Button type="submit" loading={m.isPending}>Order test</Button>
      {m.error && <ErrorBox error={m.error} />}
    </form>
  );
}
