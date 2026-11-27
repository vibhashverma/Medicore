'use client';
import { useQuery } from '@tanstack/react-query';
import { CONSENT_SCOPES } from '@medicore/shared-types';
import { RoleGate } from '@/components/Shell';
import { Async, Badge, Button, Card, PageHeader, Table, Td, fmt } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { get, post } from '@/lib/api';
import { useAction } from '@/lib/hooks';

interface Data { consents: { id: string; scope: string; status: string; grantedAt: string; revokedAt?: string }[]; history: { id: number; action: string; at: string; scope: string }[] }
const COPY: Record<string, string> = {
  treatment: 'Allow my treating doctors and nurses to view my clinical record.',
  lab: 'Notify me when lab results are released.',
  billing: 'Notify me about new invoices.',
  fhir_share: 'Allow my record to be shared with external systems (FHIR).',
};

export default function MyConsents() {
  const { user } = useAuth();
  const pid = user?.patientId;
  const q = useQuery({ queryKey: ['consents', pid], enabled: !!pid, queryFn: () => get<Data>(`/patients/${pid}/consents`) });
  const inv = [['consents', pid]];
  const grant = useAction((scope: string) => post(`/patients/${pid}/consents`, { scope }), { ok: 'Consent granted', invalidate: inv });
  const revoke = useAction((id: string) => post(`/consents/${id}/revoke`), { ok: 'Consent revoked — takes effect immediately', invalidate: inv });
  return (
    <RoleGate roles={['patient']}>
      <PageHeader title="Consent" subtitle="You control who may use your information. Revoking consent blocks access straight away." />
      <Async q={q}>{(d) => (
        <div className="space-y-4">
          <Card title="Your choices">
            <ul className="divide-y">
              {CONSENT_SCOPES.map((scope) => {
                const active = d.consents.find((c) => c.scope === scope && c.status === 'active');
                return (
                  <li key={scope} className="flex items-center justify-between gap-3 py-3">
                    <div><div className="font-medium capitalize">{scope.replace('_', ' ')} <Badge value={active ? 'active' : 'revoked'} /></div><p className="text-sm text-slate-600">{COPY[scope]}</p></div>
                    {active ? <Button variant="danger" loading={revoke.isPending && revoke.variables === active.id} onClick={() => revoke.mutate(active.id)}>Revoke</Button> : <Button loading={grant.isPending && grant.variables === scope} onClick={() => grant.mutate(scope)}>Grant</Button>}
                  </li>
                );
              })}
            </ul>
          </Card>
          <Card title="History">{d.history.length ? <Table caption="Consent history" head={['When', 'Scope', 'Action']}>{d.history.map((h) => <tr key={h.id}><Td>{fmt(h.at)}</Td><Td>{h.scope.replace('_', ' ')}</Td><Td><Badge value={h.action} /></Td></tr>)}</Table> : <p className="text-sm text-slate-500">No changes yet.</p>}</Card>
        </div>
      )}</Async>
    </RoleGate>
  );
}
