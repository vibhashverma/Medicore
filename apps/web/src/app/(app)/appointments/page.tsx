'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RoleGate } from '@/components/Shell';
import { Button, Card, Modal, PageHeader, Pager, Select } from '@/components/ui';
import { AppointmentsTable, BookAppointment, type Appt } from '@/components/features';
import { RescheduleModal } from '@/components/Reschedule';
import { hasRole, useAuth } from '@/lib/auth';
import { list, qs } from '@/lib/api';

export default function AppointmentsPage() {
  const { user } = useAuth();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [booking, setBooking] = useState(false);
  const [resched, setResched] = useState<Appt | null>(null);
  const q = useQuery({ queryKey: ['appts', 'list', page, status], queryFn: () => list<Appt>(`/appointments${qs({ page, pageSize: 15, status, from: new Date(Date.now() - 86400_000).toISOString() })}`) });
  const canBook = hasRole(user, 'receptionist', 'admin');
  return (
    <RoleGate roles={['receptionist', 'doctor', 'nurse', 'admin']}>
      <PageHeader title="Appointments" subtitle="Scheduling is conflict-checked by the server; overlapping bookings are rejected." actions={canBook && <Button onClick={() => setBooking(true)}>Book appointment</Button>} />
      <Card>
        <div className="mb-3 max-w-xs"><Select label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All</option>{['scheduled', 'confirmed', 'checked_in', 'in_progress', 'completed', 'cancelled', 'no_show'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}</Select></div>
        <AppointmentsTable q={q as any} showPatient onReschedule={canBook ? setResched : undefined} />
        {q.data && <Pager {...q.data.meta} onPage={setPage} />}
      </Card>
      <Modal open={booking} title="Book appointment" onClose={() => setBooking(false)}><BookAppointment onBooked={() => setBooking(false)} /></Modal>
      <RescheduleModal appt={resched} onClose={() => setResched(null)} />
    </RoleGate>
  );
}
