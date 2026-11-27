'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { hasRole, useAuth } from '@/lib/auth';
import { get, list, qs } from '@/lib/api';
import { Async, Badge, Card, Empty, PageHeader, Table, Td, fmt, money } from '@/components/ui';

interface Appt { id: string; startAt: string; endAt: string; status: string; providerName: string; patientName: string; reason?: string }

const dayRange = () => {
  const s = new Date(); s.setHours(0, 0, 0, 0);
  const e = new Date(s); e.setDate(e.getDate() + 1);
  return { from: s.toISOString(), to: e.toISOString() };
};

const Stat = ({ label, value, href }: { label: string; value: number | string | undefined; href?: string }) => {
  const body = <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm"><div className="text-3xl font-bold text-brand-900">{value ?? '–'}</div><div className="text-sm text-slate-600">{label}</div></div>;
  return href ? <Link href={href} className="block hover:opacity-90">{body}</Link> : body;
};

function AppointmentTable({ rows, caption, showPatient }: { rows: Appt[]; caption: string; showPatient?: boolean }) {
  return (
    <Table caption={caption} head={['When', showPatient ? 'Patient' : 'Provider', 'Reason', 'Status']}>
      {rows.map((a) => <tr key={a.id}><Td>{fmt(a.startAt)}</Td><Td>{showPatient ? a.patientName : a.providerName}</Td><Td>{a.reason ?? '—'}</Td><Td><Badge value={a.status} /></Td></tr>)}
    </Table>
  );
}

function PatientDash() {
  const up = useQuery({ queryKey: ['appts', 'upcoming'], queryFn: () => list<Appt>(`/appointments${qs({ from: new Date().toISOString(), pageSize: 5 })}`) });
  const notes = useQuery({ queryKey: ['notifications', 'count'], queryFn: () => list<unknown>('/notifications?pageSize=1') });
  return (
    <>
      <div className="mb-4 grid gap-3 sm:grid-cols-3"><Stat label="Upcoming appointments" value={up.data?.meta.total} href="/my/appointments" /><Stat label="Notifications" value={notes.data?.meta.total} href="/my/notifications" /></div>
      <Card title="Upcoming appointments" actions={<Link className="text-sm text-brand-700 underline" href="/my/appointments">Book or manage</Link>}>
        <Async q={up} empty={(d) => d.data.length === 0}>{(d) => <AppointmentTable rows={d.data.filter((a) => !['cancelled', 'completed', 'no_show'].includes(a.status))} caption="Upcoming appointments" />}</Async>
      </Card>
    </>
  );
}

function Schedule({ patientCol }: { patientCol?: boolean }) {
  const r = dayRange();
  const q = useQuery({ queryKey: ['appts', 'today'], queryFn: () => list<Appt>(`/appointments${qs({ ...r, pageSize: 50 })}`) });
  return <Card title="Today's schedule"><Async q={q} empty={(d) => d.data.length === 0}>{(d) => <AppointmentTable rows={d.data} caption="Today's appointments" showPatient={patientCol} />}</Async></Card>;
}

function ReceptionDash() {
  const r = dayRange();
  const today = useQuery({ queryKey: ['appts', 'today-count'], queryFn: () => list<Appt>(`/appointments${qs({ ...r, pageSize: 1 })}`) });
  const wait = useQuery({ queryKey: ['waitlist', 'count'], queryFn: () => list<unknown>('/waiting-list?status=waiting&pageSize=1') });
  return <><div className="mb-4 grid gap-3 sm:grid-cols-3"><Stat label="Appointments today" value={today.data?.meta.total} href="/appointments" /><Stat label="Waiting list" value={wait.data?.meta.total} href="/waiting-list" /></div><Schedule patientCol /></>;
}

function DoctorDash() {
  const enc = useQuery({ queryKey: ['encounters', 'mine'], queryFn: () => get<{ id: string; patientName: string; mrn: string; status: string; chiefComplaint?: string }[]>('/encounters/mine') });
  return (
    <div className="space-y-4">
      <Schedule patientCol />
      <Card title="My open encounters">
        <Async q={enc} empty={(d) => d.length === 0}>{(d) => <Table caption="Open encounters" head={['Patient', 'MRN', 'Complaint', 'Status', '']}>{d.map((e) => <tr key={e.id}><Td>{e.patientName}</Td><Td>{e.mrn}</Td><Td>{e.chiefComplaint ?? '—'}</Td><Td><Badge value={e.status} /></Td><Td><Link className="text-brand-700 underline" href={`/encounters/${e.id}`}>Open</Link></Td></tr>)}</Table>}</Async>
      </Card>
    </div>
  );
}

function NurseDash() {
  const pts = useQuery({ queryKey: ['patients', 'mine'], queryFn: () => list<{ id: string; mrn: string; firstName: string; lastName: string }>('/patients?pageSize=10') });
  return (
    <div className="space-y-4">
      <Card title="Assigned patients" actions={<Link className="text-sm text-brand-700 underline" href="/patients">All</Link>}>
        <Async q={pts} empty={(d) => d.data.length === 0}>{(d) => <Table caption="Assigned patients" head={['Name', 'MRN', '']}>{d.data.map((p) => <tr key={p.id}><Td>{p.firstName} {p.lastName}</Td><Td>{p.mrn}</Td><Td><Link className="text-brand-700 underline" href={`/patients/${p.id}`}>Open</Link></Td></tr>)}</Table>}</Async>
      </Card>
      <Schedule patientCol />
    </div>
  );
}

function LabDash() {
  const statuses = ['ordered', 'collected', 'received', 'in_analysis', 'resulted'];
  const qsr = useQuery({ queryKey: ['lab', 'counts'], queryFn: async () => Object.fromEntries(await Promise.all(statuses.map(async (s) => [s, (await list<unknown>(`/lab-orders?status=${s}&pageSize=1`)).meta.total]))) as Record<string, number> });
  return <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">{statuses.map((s) => <Stat key={s} label={s.replace('_', ' ')} value={qsr.data?.[s]} href="/lab" />)}</div>;
}

function BillingDash() {
  const statuses = ['draft', 'issued', 'paid_simulated', 'void'];
  const qq = useQuery({ queryKey: ['inv', 'counts'], queryFn: async () => Object.fromEntries(await Promise.all(statuses.map(async (s) => [s, (await list<unknown>(`/invoices?status=${s}&pageSize=1`)).meta.total]))) as Record<string, number> });
  const recent = useQuery({ queryKey: ['inv', 'recent'], queryFn: () => list<{ id: string; number: string; patientName: string; totalCents: number; currency: string; status: string }>('/invoices?pageSize=5') });
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-4">{statuses.map((s) => <Stat key={s} label={s.replace('_', ' ')} value={qq.data?.[s]} href="/billing" />)}</div>
      <Card title="Recent invoices"><Async q={recent} empty={(d) => d.data.length === 0}>{(d) => <Table caption="Recent invoices" head={['Number', 'Patient', 'Total', 'Status']}>{d.data.map((i) => <tr key={i.id}><Td>{i.number}</Td><Td>{i.patientName}</Td><Td>{money(i.totalCents, i.currency)}</Td><Td><Badge value={i.status} /></Td></tr>)}</Table>}</Async></Card>
    </div>
  );
}

function AdminDash() {
  const o = useQuery({ queryKey: ['admin', 'overview'], queryFn: () => get<Record<string, number>>('/admin/overview') });
  return (
    <Async q={o}>{(d) => (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Active users" value={d.activeUsers} href="/admin/staff" /><Stat label="Denied access (24h)" value={d.deniedLast24h} href="/admin/audit" />
        <Stat label="Queued jobs" value={d.queuedJobs} href="/admin/system" /><Stat label="Failed jobs" value={d.failedJobs} href="/admin/system" /><Stat label="Failed notifications" value={d.failedNotifications} href="/admin/system" />
      </div>
    )}</Async>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  if (!user) return null;
  const primary = user.roles[0];
  return (
    <>
      <PageHeader title={`Welcome, ${user.displayName}`} subtitle="Your dashboard shows only what your role is permitted to see." />
      {primary === 'patient' && <PatientDash />}
      {primary === 'receptionist' && <ReceptionDash />}
      {primary === 'doctor' && <DoctorDash />}
      {primary === 'nurse' && <NurseDash />}
      {primary === 'lab_technician' && <LabDash />}
      {primary === 'billing_officer' && <BillingDash />}
      {primary === 'admin' && <AdminDash />}
      {!hasRole(user, primary) && <Empty />}
    </>
  );
}
