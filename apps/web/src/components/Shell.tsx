'use client';
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import type { Role } from '@medicore/shared-types';
import { hasRole, useAuth } from '@/lib/auth';
import { NAV, ROLE_LABEL, navFor } from '@/lib/nav';
import { get, list } from '@/lib/api';
import { Button, Loading, cx } from './ui';

export function Shell({ children }: { children: ReactNode }) {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');

  useEffect(() => { if (!loading && !user) router.replace('/login'); }, [loading, user, router]);
  useEffect(() => setOpen(false), [path]);

  const staffSearch = hasRole(user, 'receptionist', 'doctor', 'nurse', 'admin');
  const bell = useQuery({
    queryKey: ['bell', user?.id], enabled: !!user && (hasRole(user, 'patient', 'admin')), refetchInterval: 60_000,
    queryFn: async () => hasRole(user, 'admin')
      ? (await get<{ failedJobs: number; failedNotifications: number }>('/admin/overview')).failedJobs
      : (await list<unknown>('/notifications?pageSize=1')).meta.total,
  });

  if (loading || !user) return <Loading label="Checking your session…" />;
  const items = navFor(user.roles);
  const bellHref = hasRole(user, 'admin') ? '/admin/system' : '/my/notifications';

  return (
    <div className="min-h-screen md:flex">
      <aside className={cx('fixed inset-y-0 left-0 z-40 w-64 transform bg-brand-900 text-white transition-transform md:static md:translate-x-0', open ? 'translate-x-0' : '-translate-x-full')} aria-label="Primary">
        <div className="px-5 py-4 text-xl font-bold tracking-tight">MediCore<span className="block text-xs font-normal text-brand-100">Synthetic data only</span></div>
        <nav aria-label="Main navigation" className="px-2 pb-4">
          <ul className="space-y-1">
            {items.map((n) => {
              const active = path === n.href || (n.href !== '/dashboard' && path.startsWith(n.href));
              return <li key={n.href}><Link href={n.href} aria-current={active ? 'page' : undefined} className={cx('block rounded-md px-3 py-2 text-sm', active ? 'bg-white/15 font-semibold' : 'hover:bg-white/10')}>{n.label}</Link></li>;
            })}
          </ul>
        </nav>
      </aside>
      {open && <button aria-label="Close menu" className="fixed inset-0 z-30 bg-black/40 md:hidden" onClick={() => setOpen(false)} />}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-2">
          <Button variant="secondary" className="md:hidden" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(true)}>☰</Button>
          {staffSearch && (
            <form role="search" className="hidden flex-1 sm:block max-w-md" onSubmit={(e) => { e.preventDefault(); router.push(`/patients?q=${encodeURIComponent(term)}`); }}>
              <label htmlFor="global-search" className="sr-only">Search patients</label>
              <input id="global-search" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search patients by name or MRN" className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
            </form>
          )}
          <div className="ml-auto flex items-center gap-3">
            {(hasRole(user, 'patient', 'admin')) && (
              <Link href={bellHref} aria-label={`Notifications: ${bell.data ?? 0}`} className="relative rounded-md p-2 hover:bg-slate-100">
                <span aria-hidden>🔔</span>
                {!!bell.data && <span className="absolute -right-1 -top-1 rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">{bell.data}</span>}
              </Link>
            )}
            <div className="text-right text-sm leading-tight"><div className="font-semibold">{user.displayName}</div><div className="text-xs text-slate-500">{user.roles.map((r) => ROLE_LABEL[r]).join(', ')}</div></div>
            <Button variant="secondary" onClick={async () => { await logout(); router.replace('/login'); }}>Sign out</Button>
          </div>
        </header>
        <main id="main" className="flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}

/** UI guard only. The API still rejects unauthorized calls; this just avoids showing screens a role cannot use. */
export function RoleGate({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { user } = useAuth();
  if (!hasRole(user, ...roles)) {
    return <div role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-4 text-sm">Your role does not have access to this page.</div>;
  }
  return <>{children}</>;
}

export const allowedRoutes = NAV;
