'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { departmentSchema, staffCreateSchema } from '@medicore/shared-validation';
import { RoleGate } from '@/components/Shell';
import { Async, Badge, Button, Card, Input, Modal, PageHeader, Pager, Select, Table, Td } from '@/components/ui';
import { api, get, list, post } from '@/lib/api';
import { applyServerErrors, useAction } from '@/lib/hooks';

interface Staff { id: string; firstName: string; lastName: string; staffType: string; active: boolean; departmentName?: string; email: string; accountStatus: string }
interface Dept { id: string; code: string; name: string; active: boolean }
interface RoleRow { name: string; permissions: string[] }

function NewStaff({ depts, onDone }: { depts: Dept[]; onDone: () => void }) {
  type F = z.infer<typeof staffCreateSchema>;
  const { register, handleSubmit, setError, formState: { errors } } = useForm<F>({ resolver: zodResolver(staffCreateSchema), defaultValues: { staffType: 'receptionist' } });
  const create = useAction((v: F) => post('/staff', { ...v, departmentId: v.departmentId || undefined }), { ok: 'Staff account created', invalidate: [['staff']], onSuccess: onDone });
  return (
    <form noValidate className="space-y-3" onSubmit={handleSubmit((v) => create.mutate(v, { onError: (e) => applyServerErrors(e, setError) }))}>
      <div className="grid grid-cols-2 gap-3"><Input label="First name" error={errors.firstName?.message} {...register('firstName')} /><Input label="Last name" error={errors.lastName?.message} {...register('lastName')} /></div>
      <Input label="Email" type="email" error={errors.email?.message} {...register('email')} />
      <Input label="Temporary password" type="password" autoComplete="new-password" error={errors.password?.message} {...register('password')} />
      <div className="grid grid-cols-2 gap-3">
        <Select label="Role" {...register('staffType')}>{['doctor', 'nurse', 'receptionist', 'lab_technician', 'billing_officer', 'admin'].map((r) => <option key={r} value={r}>{r.replace('_', ' ')}</option>)}</Select>
        <Select label="Department" {...register('departmentId')}><option value="">None</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
      </div>
      <Input label="Specialty (doctors)" {...register('specialty')} />
      <Button type="submit" loading={create.isPending}>Create account</Button>
    </form>
  );
}

function Departments() {
  const q = useQuery({ queryKey: ['departments'], queryFn: () => get<Dept[]>('/departments') });
  const { register, handleSubmit, reset, formState: { errors } } = useForm<z.infer<typeof departmentSchema>>({ resolver: zodResolver(departmentSchema) });
  const add = useAction((v: z.infer<typeof departmentSchema>) => post('/departments', v), { ok: 'Department created', invalidate: [['departments']], onSuccess: () => reset() });
  const toggle = useAction((d: Dept) => api(`/departments/${d.id}`, { method: 'PATCH', body: { active: !d.active } }), { ok: 'Department updated', invalidate: [['departments']] });
  return (
    <Card title="Departments">
      <Async q={q} empty={(d) => d.length === 0}>{(d) => <Table caption="Departments" head={['Code', 'Name', 'Status', '']}>{d.map((x) => <tr key={x.id}><Td>{x.code}</Td><Td>{x.name}</Td><Td><Badge value={x.active ? 'active' : 'inactive'} /></Td><Td><Button variant="secondary" onClick={() => toggle.mutate(x)}>{x.active ? 'Deactivate' : 'Activate'}</Button></Td></tr>)}</Table>}</Async>
      <form noValidate className="mt-4 grid grid-cols-[6rem_1fr_auto] items-end gap-2 border-t pt-4" onSubmit={handleSubmit((v) => add.mutate(v))}>
        <Input label="Code" error={errors.code?.message} {...register('code')} /><Input label="Name" error={errors.name?.message} {...register('name')} /><Button type="submit" loading={add.isPending}>Add</Button>
      </form>
    </Card>
  );
}

export default function StaffPage() {
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ['staff', page], queryFn: () => list<Staff>(`/staff?page=${page}&pageSize=15`) });
  const depts = useQuery({ queryKey: ['departments'], queryFn: () => get<Dept[]>('/departments') });
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => get<RoleRow[]>('/roles') });
  const toggle = useAction((s: Staff) => api(`/staff/${s.id}`, { method: 'PATCH', body: { active: !s.active } }), { ok: 'Staff updated', invalidate: [['staff']] });
  return (
    <RoleGate roles={['admin']}>
      <PageHeader title="Staff & departments" actions={<Button onClick={() => setOpen(true)}>New staff account</Button>} />
      <div className="space-y-4">
        <Card title="Staff">
          <Async q={q} empty={(d) => d.data.length === 0}>{(d) => <><Table caption="Staff" head={['Name', 'Role', 'Department', 'Email', 'Status', '']}>{d.data.map((s) => <tr key={s.id}><Td>{s.firstName} {s.lastName}</Td><Td>{s.staffType.replace('_', ' ')}</Td><Td>{s.departmentName ?? '—'}</Td><Td>{s.email}</Td><Td><Badge value={s.active ? 'active' : 'inactive'} /></Td><Td><Button variant="secondary" onClick={() => { if (s.active && !window.confirm(`Deactivate ${s.firstName}? Their sessions end immediately.`)) return; toggle.mutate(s); }}>{s.active ? 'Deactivate' : 'Reactivate'}</Button></Td></tr>)}</Table><Pager {...d.meta} onPage={setPage} /></>}</Async>
        </Card>
        <Departments />
        <Card title="Roles & permissions (read-only)"><Async q={roles}>{(d) => <ul className="space-y-2 text-sm">{d.map((r) => <li key={r.name}><strong>{r.name.replace('_', ' ')}</strong><span className="block text-xs text-slate-500">{r.permissions.join(', ')}</span></li>)}</ul>}</Async></Card>
      </div>
      <Modal open={open} title="New staff account" onClose={() => setOpen(false)}>{depts.data && <NewStaff depts={depts.data} onDone={() => setOpen(false)} />}</Modal>
    </RoleGate>
  );
}
