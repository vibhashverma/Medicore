'use client';
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { patientCreateSchema } from '@medicore/shared-validation';
import { RoleGate } from '@/components/Shell';
import { Async, Badge, Button, Card, Input, Modal, PageHeader, Pager, Select, Table, Td } from '@/components/ui';
import type { PatientRow } from '@/components/features';
import { hasRole, useAuth } from '@/lib/auth';
import { list, newKey, post, qs } from '@/lib/api';
import { applyServerErrors, useAction } from '@/lib/hooks';

type F = z.infer<typeof patientCreateSchema>;

function Register({ onDone }: { onDone: () => void }) {
  const key = useState(() => newKey())[0];
  const { register, handleSubmit, setError, formState: { errors } } = useForm<F>({ resolver: zodResolver(patientCreateSchema), defaultValues: { sex: 'unknown' } });
  const create = useAction((v: F) => post<{ mrn: string }>('/patients', v, key), { ok: 'Patient registered', invalidate: [['patients']], onSuccess: onDone });
  return (
    <form noValidate className="space-y-3" onSubmit={handleSubmit((v) => create.mutate(v, { onError: (e) => applyServerErrors(e, setError) }))}>
      <div className="grid grid-cols-2 gap-3"><Input label="First name" error={errors.firstName?.message} {...register('firstName')} /><Input label="Last name" error={errors.lastName?.message} {...register('lastName')} /></div>
      <div className="grid grid-cols-2 gap-3"><Input label="Date of birth" type="date" error={errors.dateOfBirth?.message} {...register('dateOfBirth')} />
        <Select label="Sex" error={errors.sex?.message} {...register('sex')}><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option><option value="unknown">Unknown</option></Select></div>
      <div className="grid grid-cols-2 gap-3"><Input label="Phone" error={errors.phone?.message} {...register('phone')} /><Input label="Email" type="email" error={errors.email?.message} {...register('email')} /></div>
      <Input label="Address" error={errors.address?.message} {...register('address')} />
      <Button type="submit" loading={create.isPending}>Register patient</Button>
    </form>
  );
}

function PatientsInner() {
  const { user } = useAuth();
  const sp = useSearchParams();
  const [term, setTerm] = useState(sp.get('q') ?? '');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ['patients', term, page], queryFn: () => list<PatientRow>(`/patients${qs({ q: term, page, pageSize: 15 })}`) });
  return (
    <>
      <PageHeader title="Patients" actions={hasRole(user, 'receptionist') && <Button onClick={() => setOpen(true)}>Register patient</Button>} />
      <Card>
        <form role="search" className="mb-3 max-w-sm" onSubmit={(e) => e.preventDefault()}><Input label="Search by name or MRN" value={term} onChange={(e) => { setTerm(e.target.value); setPage(1); }} /></form>
        <Async q={q} empty={(d) => d.data.length === 0}>{(d) => (
          <Table caption="Patients" head={['MRN', 'Name', 'Date of birth', 'Sex', 'Status', '']}>
            {d.data.map((p) => <tr key={p.id}><Td>{p.mrn}</Td><Td>{p.firstName} {p.lastName}</Td><Td>{p.dateOfBirth}</Td><Td>{p.sex}</Td><Td><Badge value={p.status} /></Td><Td><Link className="text-brand-700 underline" href={`/patients/${p.id}`}>Open</Link></Td></tr>)}
          </Table>
        )}</Async>
        {q.data && <Pager {...q.data.meta} onPage={setPage} />}
      </Card>
      <Modal open={open} title="Register patient" onClose={() => setOpen(false)}><Register onDone={() => setOpen(false)} /></Modal>
    </>
  );
}

export default function PatientsPage() {
  return <RoleGate roles={['receptionist', 'doctor', 'nurse', 'admin']}><Suspense><PatientsInner /></Suspense></RoleGate>;
}
