'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RoleGate } from '@/components/Shell';
import { Card, PageHeader } from '@/components/ui';
import { AppointmentsTable, BookAppointment, type Appt } from '@/components/features';
import { RescheduleModal } from '@/components/Reschedule';
import { list, qs } from '@/lib/api';

export default function MyAppointments() {
  const [resched, setResched] = useState<Appt | null>(null);
  const q = useQuery({ queryKey: ['appts', 'mine'], queryFn: () => list<Appt>(`/appointments${qs({ pageSize: 50 })}`) });
  return (
    <RoleGate roles={['patient']}>
      <PageHeader title="My appointments" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Book an appointment"><BookAppointment /></Card>
        <Card title="Your appointments"><AppointmentsTable q={q as any} onReschedule={setResched} /></Card>
      </div>
      <RescheduleModal appt={resched} onClose={() => setResched(null)} />
    </RoleGate>
  );
}
